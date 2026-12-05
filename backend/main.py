import json
import logging
import os
import re
import smtplib
import sys
import traceback
import uuid
from datetime import datetime, timedelta, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import quote, urlparse

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse
from groq import Groq
from pydantic import BaseModel, ConfigDict
from starlette.middleware.cors import CORSMiddleware
from supabase import Client, create_client

ROOT_DIR = Path(__file__).parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

load_dotenv(ROOT_DIR / ".env")

from services.geo_service import (
    build_route_context,
    geocode_place,
    get_osm_real_stays,
    search_cities_live,
)
from services.health_service import (
    collect_detailed_health,
    health_sse_generator,
)
from services.payment_service import (
    build_upi_intent_uri,
    create_cashfree_order,
    create_or_link_cashfree_vendor,
    create_phonepe_order,
    encrypt_secret,
    mask_key,
    normalize_mobile,
    resolve_gateway_credentials,
    validate_upi_id,
    verify_cashfree_order,
    verify_cashfree_webhook_signature,
    verify_phonepe_order,
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("yash.api")

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").strip()
SUPABASE_SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()

if not SUPABASE_URL or not SUPABASE_SERVICE_KEY:
    logger.warning("SUPABASE_URL or SUPABASE_SERVICE_KEY missing from environment variables.")

supabase: Optional[Client] = (
    create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)
    if SUPABASE_URL and SUPABASE_SERVICE_KEY
    else None
)

DEST_ID_CACHE: Dict[str, str] = {}
MASTER_EMAIL = os.environ.get("MASTER_EMAIL", "").strip().lower()

app = FastAPI(title="Y.A.S.H Orchestration API", version="3.0.0")

# Single clean CORS configuration
env_origins = os.environ.get("CORS_ORIGINS", "")
if env_origins:
    ALLOWED_ORIGINS = [o.strip() for o in env_origins.split(",") if o.strip()]
else:
    ALLOWED_ORIGINS = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]

VERCEL_ORIGIN_REGEX = r"^https://[a-zA-Z0-9-]+\.vercel\.app$"

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=VERCEL_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

api_router = APIRouter(prefix="/api")


def _cors_headers(request: Request) -> Dict[str, str]:
    origin = request.headers.get("Origin", "")
    if origin in ALLOWED_ORIGINS or re.match(VERCEL_ORIGIN_REGEX, origin):
        allow_origin = origin
    else:
        allow_origin = ALLOWED_ORIGINS[0]
    return {
        "Access-Control-Allow-Origin": allow_origin,
        "Access-Control-Allow-Credentials": "true",
    }


def _require_supabase() -> Client:
    if not supabase:
        raise HTTPException(
            status_code=503,
            detail="Supabase credentials (SUPABASE_URL / SUPABASE_SERVICE_KEY) are not configured on the backend.",
        )
    return supabase


def _safe_supabase_write(table: str, op: str, payload: Dict[str, Any], match: Optional[Dict[str, Any]] = None) -> Any:
    """
    Execute insert/update on Supabase defensively: if an optional newly added column
    hasn't been migrated in Postgres yet (PGRST204), drop that column and retry once.
    """
    db = _require_supabase()
    working = dict(payload)
    for _ in range(10):
        try:
            q = db.table(table)
            if op == "insert":
                return q.insert(working).execute()
            elif op == "update":
                u = q.update(working)
                for col, val in (match or {}).items():
                    u = u.eq(col, val)
                return u.execute()
            raise ValueError(f"Unsupported op {op}")
        except Exception as exc:
            err_str = str(exc)
            # Extract missing column name from PostgREST error message
            if "Could not find the '" in err_str and "' column" in err_str:
                col_name = err_str.split("Could not find the '")[1].split("' column")[0]
                if col_name in working:
                    logger.warning(f"Column '{col_name}' missing on '{table}' (run supabase_migration_v3.sql). Retrying without it.")
                    working.pop(col_name, None)
                    continue
            raise
    return None


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error(f"UNHANDLED EXCEPTION: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal Server Error", "msg": str(exc)},
        headers=_cors_headers(request),
    )


# ============ Pydantic Models ============

class User(BaseModel):
    model_config = ConfigDict(extra="ignore")
    user_id: str
    email: str
    name: str = "Travel Agent"
    picture: Optional[str] = None
    organization: Optional[str] = None
    phone: Optional[str] = None
    website: Optional[str] = None
    upi_id: Optional[str] = None
    payment_gateway: Optional[str] = "cashfree"
    gateway_env: Optional[str] = "sandbox"
    gateway_merchant_id_masked: Optional[str] = None
    gateway_ready: bool = False
    cashfree_vendor_id: Optional[str] = None
    mobile_verified: bool = False
    agency_charges_percentage: Optional[float] = 10.0
    has_payment_setup: bool = False
    is_master: bool = False
    is_active: bool = True
    created_at: Optional[str] = None


class OnboardingInput(BaseModel):
    organization: str
    phone: str
    website: Optional[str] = None
    upi_id: str
    payment_gateway: Optional[str] = "cashfree"
    gateway_env: Optional[str] = "sandbox"
    gateway_merchant_id: Optional[str] = None
    gateway_secret_key: Optional[str] = None


class PNRStatusRequest(BaseModel):
    pnr: str


class TripDetails(BaseModel):
    from_location: str
    destination: str
    num_people: int
    budget: Optional[float] = None
    num_days: int
    transport_mode: str
    start_date: str
    places_to_cover: Optional[str] = None
    preferences: Optional[str] = None


class DayPlan(BaseModel):
    day: int
    title: str
    activities: List[str]
    places: Optional[List[str]] = []
    summary: Optional[str] = None


class Itinerary(BaseModel):
    days: List[DayPlan]


class TouristDetail(BaseModel):
    name: str
    age: Any
    gender: str
    proof: Optional[str] = ""
    phone: Optional[str] = ""
    email: Optional[str] = ""
    is_primary: Optional[bool] = False


class TouristDetailsInput(BaseModel):
    tourists: List[TouristDetail]
    contact_phone: str
    contact_email: Optional[str] = None
    secondary_phone: Optional[str] = None
    agency_charge: Optional[float] = 0.0
    num_cabs: Optional[int] = 1
    number_plate: Optional[str] = None


class PaymentOrderCreateInput(BaseModel):
    trip_id: str
    provider: Optional[str] = None  # 'cashfree' | 'phonepe' | 'upi'
    agency_charge: Optional[float] = 0.0
    customer_phone: Optional[str] = None
    customer_email: Optional[str] = None
    customer_name: Optional[str] = None
    return_url: Optional[str] = None


class PaymentVerifyInput(BaseModel):
    trip_id: str
    order_id: str
    provider: Optional[str] = None
    utr_reference: Optional[str] = None


class PaymentConfirmInput(BaseModel):
    transaction_id: Optional[str] = None
    primary_phone: Optional[str] = None
    email: Optional[str] = None
    secondary_phone: Optional[str] = None
    total_amount: float
    agency_charge: float


def _build_safe_user(user_doc: Dict[str, Any]) -> User:
    creds = resolve_gateway_credentials(user_doc)
    payload = dict(user_doc)
    payload["gateway_merchant_id_masked"] = mask_key(user_doc.get("gateway_merchant_id"))
    payload["gateway_ready"] = bool(creds.get("configured"))
    payload["is_master"] = bool(MASTER_EMAIL and user_doc.get("email", "").lower() == MASTER_EMAIL)
    payload.setdefault("is_active", True)
    payload.setdefault("payment_gateway", "cashfree")
    payload.setdefault("gateway_env", "sandbox")
    return User(**payload)


def _compute_trip_totals(trip_doc: Dict[str, Any], override_agency_charge: Optional[float] = None) -> Dict[str, float]:
    num_people = int(trip_doc.get("num_people") or 1)
    sel_t = trip_doc.get("selected_transport") or {}
    if isinstance(sel_t, str):
        sel_t = {}

    onward_t = sel_t.get("onward") or {}
    return_t = sel_t.get("return") or {}

    def _t_price(leg: Dict[str, Any]) -> float:
        if not leg:
            return 0.0
        if leg.get("total_price") is not None:
            return float(leg.get("total_price") or 0)
        if leg.get("type") == "car":
            return float(leg.get("price") or 0)
        return float(leg.get("price") or 0) * num_people

    transport_total = _t_price(onward_t) + _t_price(return_t) + float(sel_t.get("agency_charge") or 0)

    sel_stays = trip_doc.get("selected_stays") or []
    if not isinstance(sel_stays, list):
        sel_stays = []
    stays_total = sum(float(s.get("price") or 0) for s in sel_stays)

    agency_charge = float(
        override_agency_charge
        if override_agency_charge is not None
        else (trip_doc.get("agency_charge") or 0)
    )
    grand_total = round(transport_total + stays_total + agency_charge, 2)
    return {
        "transport_total": round(transport_total, 2),
        "stays_total": round(stays_total, 2),
        "agency_charge": round(agency_charge, 2),
        "grand_total": grand_total,
    }


def _get_trip_details(trip_doc: Dict[str, Any]) -> Dict[str, Any]:
    start_date = trip_doc.get("start_date") or datetime.now().strftime("%Y-%m-%d")
    end_date = trip_doc.get("end_date")
    num_days = int(trip_doc.get("num_days") or 1)
    if start_date and end_date and not trip_doc.get("num_days"):
        try:
            d1 = datetime.fromisoformat(str(start_date).replace("Z", "+00:00"))
            d2 = datetime.fromisoformat(str(end_date).replace("Z", "+00:00"))
            num_days = max(1, (d2 - d1).days + 1)
        except Exception:
            pass
    if not end_date:
        try:
            d1 = datetime.strptime(str(start_date)[:10], "%Y-%m-%d")
            end_date = (d1 + timedelta(days=max(0, num_days - 1))).strftime("%Y-%m-%d")
        except Exception:
            end_date = start_date

    return {
        "from_location": trip_doc.get("from_location") or "Unknown",
        "destination": trip_doc.get("destination") or "Unknown",
        "start_date": str(start_date)[:10],
        "end_date": str(end_date)[:10],
        "num_people": int(trip_doc.get("num_people") or 1),
        "transport_mode": (trip_doc.get("transport_mode") or "flight").lower(),
        "num_days": max(1, num_days),
        "places_to_cover": trip_doc.get("places_to_cover") or "",
        "preferences": trip_doc.get("preferences") or "",
    }


# ============ Auth Helper ============

async def get_current_user_raw(request: Request) -> Dict[str, Any]:
    db = _require_supabase()
    session_token = request.cookies.get("session_token")
    if not session_token:
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            session_token = auth_header.replace("Bearer ", "", 1).strip()

    if not session_token:
        raise HTTPException(status_code=401, detail="Not authenticated")

    session_res = db.table("user_sessions").select("*").eq("session_token", session_token).execute()
    if not session_res.data:
        raise HTTPException(status_code=401, detail="Invalid session")

    session_doc = session_res.data[0]
    raw_exp = session_doc.get("expires_at", "")
    if raw_exp:
        try:
            expires_at = datetime.fromisoformat(str(raw_exp).replace("Z", "+00:00"))
            if datetime.now(timezone.utc) > expires_at:
                raise HTTPException(status_code=401, detail="Session expired")
        except HTTPException:
            raise
        except Exception:
            pass

    user_res = db.table("users").select("*").eq("user_id", session_doc["user_id"]).execute()
    if not user_res.data:
        raise HTTPException(status_code=404, detail="Agency account record missing")

    user_data = user_res.data[0]
    is_master = bool(MASTER_EMAIL and user_data.get("email", "").lower() == MASTER_EMAIL)
    if not is_master and not user_data.get("is_active", True):
        raise HTTPException(status_code=403, detail="Agency Access REVOKED by Master Command")
    return user_data


async def get_current_user(request: Request) -> User:
    raw = await get_current_user_raw(request)
    return _build_safe_user(raw)


# ============ Real-Time Geo, Weather & PNR Routes ============

@api_router.get("/geo/search-cities")
async def geo_search_cities(q: str):
    results = await search_cities_live(q, limit=8)
    return {"cities": results, "source": "nominatim_live"}


@api_router.get("/geo/route-context")
async def geo_route_context(origin: str, destination: str, start_date: Optional[str] = None, num_days: int = 3):
    ctx = await build_route_context(origin, destination, start_date=start_date, num_days=num_days)
    return ctx


@api_router.post("/fetch-pnr-status")
async def fetch_pnr_status(request: PNRStatusRequest):
    pnr = "".join(ch for ch in request.pnr.strip() if ch.isalnum())
    if len(pnr) != 10:
        raise HTTPException(status_code=400, detail="Indian Railways PNR must be exactly 10 digits.")

    api_key = os.getenv("RAPIDAPI_KEY", "").strip()
    api_host = os.getenv("RAPIDAPI_HOST", "real-time-pnr-status-api-for-indian-railways.p.rapidapi.com").strip()

    if not api_key:
        return {
            "status": "Unconfigured",
            "pnr": pnr,
            "message": "RAPIDAPI_KEY is not configured on backend server for live IRCTC PNR checks.",
        }

    url = f"https://{api_host}/name/{pnr}"
    headers = {
        "x-rapidapi-key": api_key,
        "x-rapidapi-host": api_host,
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(url, headers=headers)
            data = response.json() if response.content else {}
            p_data = data.get("data", {}) if isinstance(data, dict) else {}
            p_status = p_data.get("PassengerStatus", [])
            if not p_status:
                return {
                    "status": "Unverified",
                    "pnr": pnr,
                    "raw_status": response.status_code,
                    "message": data.get("message") or "No passenger PNR records returned by upstream feed.",
                }
            return {
                "status": "Verified",
                "pnr": pnr,
                "train_name": p_data.get("TrainName"),
                "train_no": p_data.get("TrainNo"),
                "doj": p_data.get("Doj"),
                "boarding": p_data.get("BoardingStationName") or p_data.get("From"),
                "destination": p_data.get("ReservationUptoName") or p_data.get("To"),
                "chart_prepared": p_data.get("ChartPrepared"),
                "passengers": p_status,
                "message": "Live IRCTC PNR Synchronized",
            }
    except Exception as exc:
        return {"status": "Error", "pnr": pnr, "message": f"PNR feed request failed: {exc}"}


# ============ Master Command Endpoints ============

@api_router.get("/master/agencies")
async def get_master_dashboard(request: Request):
    user = await get_current_user(request)
    if not user.is_master:
        raise HTTPException(status_code=403, detail="Master Access Denied")

    db = _require_supabase()
    agencies_res = db.table("users").select("*").execute()
    trips_res = db.table("trips").select("user_id", "status", "total_amount").execute()

    stats: Dict[str, Dict[str, Any]] = {}
    for t in trips_res.data or []:
        uid = t["user_id"]
        if uid not in stats:
            stats[uid] = {"total": 0, "completed": 0, "revenue": 0.0}
        stats[uid]["total"] += 1
        if t.get("status") == "completed":
            stats[uid]["completed"] += 1
            stats[uid]["revenue"] += float(t.get("total_amount") or 0)

    safe_agencies = [_build_safe_user(a).model_dump() for a in (agencies_res.data or [])]
    return {"agencies": safe_agencies, "stats": stats}


@api_router.post("/master/agency/{target_user_id}/toggle")
async def toggle_agency_access(request: Request, target_user_id: str):
    user = await get_current_user(request)
    if not user.is_master:
        raise HTTPException(status_code=403, detail="Master Access Denied")

    db = _require_supabase()
    res = db.table("users").select("*").eq("user_id", target_user_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Agency not found")

    new_status = not res.data[0].get("is_active", True)
    _safe_supabase_write("users", "update", {"is_active": new_status}, {"user_id": target_user_id})
    return {"status": "ok", "is_active": new_status}


# ============ Auth Routes ============

def _resolve_redirect_to(request: Request) -> str:
    referer = request.headers.get("referer") or request.headers.get("origin") or "http://localhost:3000/"
    parsed = urlparse(referer)
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}/auth/callback"
    return "http://localhost:3000/auth/callback"


@api_router.post("/auth/login")
async def login(request: Request):
    db = _require_supabase()
    body = await request.json()
    email = (body.get("email") or "").strip()
    if not email:
        raise HTTPException(status_code=400, detail="Email is required")

    redirect_to = _resolve_redirect_to(request)
    try:
        db.auth.sign_in_with_otp({
            "email": email,
            "options": {"email_redirect_to": redirect_to},
        })
        return {"success": True, "message": "Magic access link dispatched to your inbox."}
    except Exception as exc:
        logger.error(f"OTP login failed: {exc}")
        raise HTTPException(status_code=500, detail=f"Failed to send login link: {exc}")


@api_router.post("/auth/google")
async def google_login(request: Request):
    db = _require_supabase()
    redirect_to = _resolve_redirect_to(request)
    try:
        res = db.auth.sign_in_with_oauth({
            "provider": "google",
            "options": {"redirect_to": redirect_to},
        })
        url = getattr(res, "url", None) or (res.get("url") if isinstance(res, dict) else None)
        return {"url": url}
    except Exception as exc:
        logger.error(f"OAuth redirect failed: {exc}")
        raise HTTPException(status_code=500, detail=f"Failed to initialize Google login: {exc}")


@api_router.post("/auth/session")
async def create_session(request: Request, response: Response):
    db = _require_supabase()
    body = await request.json()
    access_token = body.get("access_token")
    if not access_token:
        raise HTTPException(status_code=400, detail="Missing access_token")

    try:
        auth_response = db.auth.get_user(access_token)
        supabase_user = auth_response.user
        if not supabase_user:
            raise HTTPException(status_code=401, detail="Invalid Supabase token session")
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"Supabase token verification failed: {exc}")
        return JSONResponse(
            status_code=401,
            content={"detail": f"Identity Verification Failed: {exc}"},
            headers=_cors_headers(request),
        )

    meta = supabase_user.user_metadata or {}
    email = supabase_user.email
    name = meta.get("full_name") or meta.get("name") or email
    picture = meta.get("avatar_url")

    session_token = f"session_{uuid.uuid4().hex}"
    user_id = f"user_{uuid.uuid4().hex[:12]}"

    existing = db.table("users").select("*").eq("email", email).execute()
    if existing.data:
        user_id = existing.data[0]["user_id"]
        _safe_supabase_write("users", "update", {"name": name, "picture": picture}, {"user_id": user_id})
    else:
        _safe_supabase_write(
            "users",
            "insert",
            {
                "user_id": user_id,
                "email": email,
                "name": name,
                "picture": picture,
                "phone": None,
                "organization": None,
                "upi_id": None,
                "payment_gateway": "cashfree",
                "gateway_env": "sandbox",
                "agency_charges_percentage": 10.0,
                "created_at": datetime.now(timezone.utc).isoformat(),
                "has_payment_setup": False,
                "is_active": True,
                "is_master": bool(MASTER_EMAIL and email.lower() == MASTER_EMAIL),
            },
        )

    _safe_supabase_write(
        "user_sessions",
        "insert",
        {
            "user_id": user_id,
            "session_token": session_token,
            "expires_at": (datetime.now(timezone.utc) + timedelta(days=7)).isoformat(),
            "created_at": datetime.now(timezone.utc).isoformat(),
        },
    )

    is_https = (
        request.url.scheme == "https"
        or request.headers.get("x-forwarded-proto") == "https"
        or "https://" in request.headers.get("origin", "")
    )
    response.set_cookie(
        key="session_token",
        value=session_token,
        httponly=True,
        secure=is_https,
        samesite="none" if is_https else "lax",
        max_age=7 * 24 * 60 * 60,
        path="/",
    )

    user_res = db.table("users").select("*").eq("user_id", user_id).execute()
    user_doc = user_res.data[0]
    safe_user = _build_safe_user(user_doc)

    return {
        "user": safe_user.model_dump(),
        "session_token": session_token,
        "needs_onboarding": not bool(user_doc.get("has_payment_setup", False)),
    }


@api_router.get("/auth/me")
async def get_me(request: Request):
    user = await get_current_user(request)
    return {
        "user": user.model_dump(),
        "needs_onboarding": not user.has_payment_setup,
    }


@api_router.post("/auth/logout")
async def logout(request: Request, response: Response):
    db = _require_supabase()
    session_token = request.cookies.get("session_token")
    if not session_token:
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            session_token = auth_header.replace("Bearer ", "", 1).strip()

    if session_token:
        try:
            db.table("user_sessions").delete().eq("session_token", session_token).execute()
        except Exception:
            pass

    response.delete_cookie(key="session_token", path="/")
    return {"message": "Logged out"}


# ============ Onboarding & Payment Gateway Profile Routes ============

@api_router.post("/onboarding")
async def onboarding(request: Request, input: OnboardingInput):
    raw_user = await get_current_user_raw(request)
    phone_info = normalize_mobile(input.phone)
    if not phone_info["valid"]:
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid 10-digit mobile number (e.g., 9876543210 or +919876543210).",
        )

    if not validate_upi_id(input.upi_id):
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid UPI VPA handle (e.g., 9876543210@ybl or agency@okaxis).",
        )

    provider = (input.payment_gateway or "cashfree").lower()
    if provider not in ("cashfree", "phonepe", "upi"):
        provider = "cashfree"

    env_mode = (input.gateway_env or "sandbox").lower()
    if env_mode not in ("sandbox", "production"):
        env_mode = "sandbox"

    update_payload: Dict[str, Any] = {
        "organization": input.organization.strip(),
        "phone": phone_info["e164"],
        "website": (input.website or "").strip() or None,
        "upi_id": input.upi_id.strip().lower(),
        "payment_gateway": provider,
        "gateway_env": env_mode,
        "mobile_verified": True,
        "has_payment_setup": True,
    }

    if input.gateway_merchant_id and input.gateway_merchant_id.strip():
        update_payload["gateway_merchant_id"] = input.gateway_merchant_id.strip()
    if input.gateway_secret_key and input.gateway_secret_key.strip():
        update_payload["gateway_secret_encrypted"] = encrypt_secret(input.gateway_secret_key)

    # Attempt Cashfree Easy Split Vendor linking via mobile number + UPI VPA if Cashfree creds available
    merged_user = {**raw_user, **update_payload}
    creds = resolve_gateway_credentials(merged_user, preferred_provider=provider)
    vendor_sync = {"linked": False}
    if provider == "cashfree" and creds.get("configured"):
        vendor_sync = await create_or_link_cashfree_vendor(
            creds, merged_user, phone_info, update_payload["upi_id"]
        )
        if vendor_sync.get("vendor_id"):
            update_payload["cashfree_vendor_id"] = vendor_sync["vendor_id"]

    _safe_supabase_write("users", "update", update_payload, {"user_id": raw_user["user_id"]})

    db = _require_supabase()
    refreshed = db.table("users").select("*").eq("user_id", raw_user["user_id"]).execute()
    safe_user = _build_safe_user(refreshed.data[0])
    return {
        "success": True,
        "user": safe_user.model_dump(),
        "gateway_ready": creds.get("configured", False),
        "vendor_sync": vendor_sync,
    }


@api_router.put("/user/profile")
async def update_user_profile(request: Request):
    raw_user = await get_current_user_raw(request)
    body = await request.json()

    update_data: Dict[str, Any] = {}
    if "organization" in body and body["organization"]:
        update_data["organization"] = str(body["organization"]).strip()
    if "phone" in body and body["phone"]:
        phone_info = normalize_mobile(str(body["phone"]))
        if not phone_info["valid"]:
            raise HTTPException(status_code=400, detail="Invalid mobile number format.")
        update_data["phone"] = phone_info["e164"]
        update_data["mobile_verified"] = True
    if "website" in body:
        update_data["website"] = (body["website"] or "").strip() or None
    if "upi_id" in body and body["upi_id"]:
        if not validate_upi_id(str(body["upi_id"])):
            raise HTTPException(status_code=400, detail="Invalid UPI VPA format.")
        update_data["upi_id"] = str(body["upi_id"]).strip().lower()
    if "payment_gateway" in body and body["payment_gateway"] in ("cashfree", "phonepe", "upi"):
        update_data["payment_gateway"] = body["payment_gateway"]
    if "gateway_env" in body and body["gateway_env"] in ("sandbox", "production"):
        update_data["gateway_env"] = body["gateway_env"]
    if "gateway_merchant_id" in body and str(body["gateway_merchant_id"]).strip():
        update_data["gateway_merchant_id"] = str(body["gateway_merchant_id"]).strip()
    if "gateway_secret_key" in body and str(body["gateway_secret_key"]).strip():
        update_data["gateway_secret_encrypted"] = encrypt_secret(str(body["gateway_secret_key"]))

    if not update_data:
        return {"message": "No changes requested"}

    _safe_supabase_write("users", "update", update_data, {"user_id": raw_user["user_id"]})
    db = _require_supabase()
    refreshed = db.table("users").select("*").eq("user_id", raw_user["user_id"]).execute()
    return {
        "message": "Agency profile synchronized",
        "user": _build_safe_user(refreshed.data[0]).model_dump(),
    }


@api_router.get("/payment-gateway/status")
async def get_payment_gateway_status(request: Request):
    raw_user = await get_current_user_raw(request)
    creds = resolve_gateway_credentials(raw_user)
    return {
        "provider": creds["provider"],
        "configured": creds["configured"],
        "source": creds["source"],
        "env": creds["env"],
        "mobile": raw_user.get("phone"),
        "mobile_verified": bool(raw_user.get("mobile_verified", False)),
        "upi_id": raw_user.get("upi_id"),
        "cashfree_vendor_id": raw_user.get("cashfree_vendor_id"),
        "merchant_id_masked": mask_key(raw_user.get("gateway_merchant_id")),
    }


# ============ Trip Creation & Real-Time Orchestration Routes ============

@api_router.post("/trips/create")
async def create_trip(request: Request, details: TripDetails):
    user = await get_current_user(request)
    trip_id = f"trip_{uuid.uuid4().hex[:12]}"

    try:
        if "T" in details.start_date:
            start_dt = datetime.fromisoformat(details.start_date.replace("Z", "+00:00"))
        else:
            start_dt = datetime.strptime(details.start_date[:10], "%Y-%m-%d")
        end_dt = start_dt + timedelta(days=max(0, details.num_days - 1))
        end_date_iso = end_dt.strftime("%Y-%m-%d")
    except Exception:
        end_date_iso = details.start_date[:10]

    # Fetch real-time geospatial route, distance, weather & landmarks
    geo_context = await build_route_context(
        details.from_location,
        details.destination,
        start_date=details.start_date[:10],
        num_days=details.num_days,
    )

    trip_doc = {
        "trip_id": trip_id,
        "user_id": user.user_id,
        "from_location": details.from_location.strip(),
        "destination": details.destination.strip(),
        "start_date": details.start_date[:10],
        "end_date": end_date_iso,
        "num_days": max(1, int(details.num_days)),
        "num_people": max(1, int(details.num_people)),
        "budget": details.budget,
        "transport_mode": details.transport_mode.lower(),
        "places_to_cover": (details.places_to_cover or "").strip() or None,
        "preferences": (details.preferences or "").strip() or None,
        "geo_context": geo_context,
        "status": "draft",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }

    _safe_supabase_write("trips", "insert", trip_doc)
    return {"trip_id": trip_id, "geo_context": geo_context}


@api_router.post("/trips/{trip_id}/generate-transport")
async def generate_transport(request: Request, trip_id: str):
    user = await get_current_user(request)
    db = _require_supabase()

    trip_res = db.table("trips").select("*").eq("trip_id", trip_id).eq("user_id", user.user_id).execute()
    if not trip_res.data:
        raise HTTPException(status_code=404, detail="Trip not found")

    trip_doc = trip_res.data[0]
    details = _get_trip_details(trip_doc)
    mode = details["transport_mode"]
    geo_ctx = trip_doc.get("geo_context") or await build_route_context(
        details["from_location"], details["destination"], details["start_date"], details["num_days"]
    )
    route_info = geo_ctx.get("route") or {}

    RAPIDAPI_KEY = os.environ.get("RAPIDAPI_KEY", "").strip()
    GROQ_KEY = (os.environ.get("GROQ_API_KEY") or os.environ.get("EMERGENT_LLM_KEY") or "").strip()

    transport_data: Dict[str, Any] = {"onward": [], "return": []}
    feed_meta: Dict[str, Any] = {
        "mode": mode,
        "status": "live",
        "source": None,
        "message": "",
        "route_metrics": route_info,
    }

    try:
        return_date = (
            datetime.strptime(details["start_date"], "%Y-%m-%d") + timedelta(days=details["num_days"])
        ).strftime("%Y-%m-%d")
    except Exception:
        return_date = details["end_date"]

    if mode == "car":
        dist_km = route_info.get("distance_km")
        dur_label = route_info.get("duration_label") or "Route Computed"
        if dist_km:
            feed_meta["source"] = "osrm_live_routing"
            feed_meta["message"] = f"Live OSRM road route: {dist_km} km ({dur_label} one-way)"
            round_trip_km = round(dist_km * 2, 1)
            for idx, (label, rate_per_km, seats) in enumerate(
                [
                    ("Sedan Fleet (Dzire / Etios)", 13, 4),
                    ("SUV Executive (Innova Crysta)", 19, 6),
                    ("Tempo Traveller (Group Coach)", 26, 12),
                ]
            ):
                est_price = int(round(max(2500, round_trip_km * rate_per_km + details["num_days"] * 400)))
                transport_data["onward"].append(
                    {
                        "option_id": f"osrm_cab_{idx+1}",
                        "type": "car",
                        "provider": label,
                        "vehicle_id": f"{seats}-Seater • ₹{rate_per_km}/km",
                        "from_location": details["from_location"],
                        "to_location": details["destination"],
                        "departure_time": f"{details['start_date']} 07:00",
                        "arrival_time": f"+{dur_label}",
                        "duration": dur_label,
                        "distance_km": dist_km,
                        "price": est_price,
                        "seats_hint": f"OSRM {round_trip_km} km round-trip est.",
                        "source": "osrm_live",
                    }
                )
        else:
            feed_meta["status"] = "no_road_route"
            feed_meta["source"] = "geodesic_live"
            feed_meta["message"] = "Direct road route unavailable between these coordinates (choose Agency/Self custom tariff)."

    elif mode == "train":
        if not RAPIDAPI_KEY:
            feed_meta["status"] = "unconfigured"
            feed_meta["message"] = "RAPIDAPI_KEY not configured for live IRCTC train search. Enter confirmed ticket details manually or add key."
        else:
            try:
                from_code, to_code = None, None
                if GROQ_KEY:
                    client = Groq(api_key=GROQ_KEY)
                    prompt = (
                        f"Convert these Indian cities into primary IRCTC railway station codes. "
                        f"From: '{details['from_location']}', To: '{details['destination']}'. "
                        f"Return ONLY JSON: {{\"from_code\": \"NDLS\", \"to_code\": \"MAS\"}}"
                    )
                    comp = client.chat.completions.create(
                        model="llama-3.3-70b-versatile",
                        messages=[{"role": "user", "content": prompt}],
                        response_format={"type": "json_object"},
                    )
                    codes = json.loads(comp.choices[0].message.content)
                    from_code = codes.get("from_code")
                    to_code = codes.get("to_code")

                headers = {"x-rapidapi-host": "irctc1.p.rapidapi.com", "x-rapidapi-key": RAPIDAPI_KEY}
                async with httpx.AsyncClient(timeout=20.0) as http_client:
                    async def _resolve_station(city_name: str) -> Optional[str]:
                        try:
                            sr = await http_client.get(
                                f"https://irctc1.p.rapidapi.com/api/v1/searchStation?query={quote(city_name)}",
                                headers=headers,
                            )
                            if sr.status_code == 200:
                                st_data = sr.json().get("data") or []
                                if st_data:
                                    return st_data[0].get("code")
                        except Exception:
                            pass
                        return None

                    if not from_code:
                        from_code = await _resolve_station(details["from_location"])
                    if not to_code:
                        to_code = await _resolve_station(details["destination"])

                    if from_code and to_code:
                        for r_date, r_key, fc, tc, fl, tl in [
                            (details["start_date"], "onward", from_code, to_code, details["from_location"], details["destination"]),
                            (return_date, "return", to_code, from_code, details["destination"], details["from_location"]),
                        ]:
                            url = f"https://irctc1.p.rapidapi.com/api/v3/trainBetweenStations?fromStationCode={fc}&toStationCode={tc}&dateOfJourney={r_date}"
                            res = await http_client.get(url, headers=headers)
                            if res.status_code == 200:
                                trains = res.json().get("data") or []
                                for idx, t in enumerate(trains[:8]):
                                    for c in t.get("class_type", ["3A"])[:3]:
                                        fare_map = {"SL": 650, "3E": 1450, "3A": 1800, "2A": 2550, "1A": 4200, "CC": 950, "EC": 1950}
                                        transport_data[r_key].append(
                                            {
                                                "option_id": f"irctc_{r_key}_{t.get('train_number')}_{c}",
                                                "type": "train",
                                                "provider": f"{t.get('train_name')}",
                                                "vehicle_id": f"#{t.get('train_number')}",
                                                "class": c,
                                                "from_location": t.get("from_station_name", fl),
                                                "to_location": t.get("to_station_name", tl),
                                                "departure_time": f"{t.get('train_date', r_date)} {t.get('from_std', '00:00')}",
                                                "arrival_time": f"Day {t.get('to_day', 0) + 1} {t.get('to_sta', '00:00')}",
                                                "duration": str(t.get("duration", "N/A")),
                                                "price": fare_map.get(c, 1500),
                                                "seats_hint": "IRCTC Live",
                                                "source": "rapidapi_irctc",
                                            }
                                        )
                            else:
                                feed_meta["status"] = "upstream_error"
                                feed_meta["message"] = f"IRCTC feed returned HTTP {res.status_code}."
                if transport_data["onward"]:
                    feed_meta["source"] = "rapidapi_irctc"
                    feed_meta["message"] = f"Live IRCTC trains ({from_code} ↔ {to_code})"
                elif feed_meta["status"] == "live":
                    feed_meta["status"] = "empty"
                    feed_meta["message"] = f"No direct trains found between {from_code} and {to_code} for {details['start_date']}. You can add a confirmed ticket manually."
            except Exception as exc:
                logger.error(f"IRCTC train search error: {exc}")
                feed_meta["status"] = "upstream_error"
                feed_meta["message"] = f"IRCTC API error: {exc}"

    elif mode == "flight":
        if not RAPIDAPI_KEY:
            feed_meta["status"] = "unconfigured"
            feed_meta["message"] = "RAPIDAPI_KEY not configured for live Sky-Scrapper flight search. Enter confirmed PNR/flight ticket manually or add key."
        else:
            try:
                headers = {"x-rapidapi-host": "sky-scrapper.p.rapidapi.com", "x-rapidapi-key": RAPIDAPI_KEY}
                async with httpx.AsyncClient(timeout=25.0) as http_client:
                    async def _get_airport(city: str):
                        r = await http_client.get(
                            f"https://sky-scrapper.p.rapidapi.com/api/v1/flights/searchAirport?query={quote(city)}",
                            headers=headers,
                        )
                        if r.status_code == 200 and r.json().get("data"):
                            first = r.json()["data"][0]
                            return first.get("skyId"), first.get("entityId")
                        return None, None

                    f_sky, f_ent = await _get_airport(details["from_location"])
                    t_sky, t_ent = await _get_airport(details["destination"])

                    if f_sky and t_sky:
                        for r_date, r_key, os_id, ds_id, oe_id, de_id, fl, tl in [
                            (details["start_date"], "onward", f_sky, t_sky, f_ent, t_ent, details["from_location"], details["destination"]),
                            (return_date, "return", t_sky, f_sky, t_ent, f_ent, details["destination"], details["from_location"]),
                        ]:
                            url = (
                                f"https://sky-scrapper.p.rapidapi.com/api/v2/flights/searchFlightsComplete"
                                f"?originSkyId={os_id}&destinationSkyId={ds_id}&originEntityId={oe_id}&destinationEntityId={de_id}"
                                f"&date={r_date}&cabinClass=economy&adults=1&sortBy=best&currency=INR&market=en-IN&countryCode=IN"
                            )
                            res = await http_client.get(url, headers=headers)
                            if res.status_code == 200:
                                itineraries = res.json().get("data", {}).get("itineraries", [])
                                for i, f in enumerate(itineraries[:10]):
                                    leg = (f.get("legs") or [{}])[0]
                                    carrier = (leg.get("carriers", {}).get("marketing") or [{}])[0].get("name", "Carrier")
                                    seg = (leg.get("segments") or [{}])[0]
                                    flight_num = seg.get("flightNumber") or f"{carrier[:2].upper()}-{100 + i}"
                                    dur_m = int(leg.get("durationInMinutes") or 120)
                                    transport_data[r_key].append(
                                        {
                                            "option_id": f"sky_{r_key}_{i+1}",
                                            "type": "flight",
                                            "provider": carrier,
                                            "vehicle_id": flight_num,
                                            "class": "Economy",
                                            "from_location": leg.get("origin", {}).get("displayCode") or leg.get("origin", {}).get("name", fl),
                                            "to_location": leg.get("destination", {}).get("displayCode") or leg.get("destination", {}).get("name", tl),
                                            "departure_time": f"{r_date} {str(leg.get('departure', ''))[11:16] or '08:00'}",
                                            "arrival_time": f"{r_date} {str(leg.get('arrival', ''))[11:16] or '10:30'}",
                                            "duration": f"{dur_m // 60}h {dur_m % 60}m",
                                            "price": float(f.get("price", {}).get("raw") or 0),
                                            "seats_hint": "Live Fare",
                                            "source": "rapidapi_skyscrapper",
                                        }
                                    )
                            else:
                                feed_meta["status"] = "upstream_error"
                                feed_meta["message"] = f"Flight feed returned HTTP {res.status_code}."

                        if transport_data["onward"]:
                            feed_meta["source"] = "rapidapi_skyscrapper"
                            feed_meta["message"] = f"Live Sky-Scrapper fares ({f_sky} ↔ {t_sky})"
                        elif feed_meta["status"] == "live":
                            feed_meta["status"] = "empty"
                            feed_meta["message"] = f"No live flights returned for {f_sky} → {t_sky} on {details['start_date']}. Enter confirmed ticket details manually."
                    else:
                        feed_meta["status"] = "empty"
                        feed_meta["message"] = f"No commercial airport matched for {details['from_location']} or {details['destination']}. You can add confirmed transit manually."
            except Exception as exc:
                logger.error(f"Flight search error: {exc}")
                feed_meta["status"] = "upstream_error"
                feed_meta["message"] = f"Flight API error: {exc}"

    transport_payload = {**transport_data, "meta": feed_meta}
    _safe_supabase_write("trips", "update", {"transport_options": transport_payload}, {"trip_id": trip_id})
    return {"transport_options": transport_data, "meta": feed_meta}


@api_router.post("/trips/{trip_id}/select-transport")
async def select_transport(request: Request, trip_id: str):
    user = await get_current_user(request)
    body = await request.json()

    # Accept either full structured object or legacy transport_id
    selected_obj = body.get("selected_transport") or body
    transport_id = body.get("transport_id") or (selected_obj.get("onward") or {}).get("option_id") or "custom"

    update_fields: Dict[str, Any] = {
        "selected_transport_id": str(transport_id),
        "selected_transport": selected_obj,
    }
    if body.get("onward_pnr"):
        update_fields["onward_pnr"] = str(body["onward_pnr"])
    if body.get("return_pnr"):
        update_fields["return_pnr"] = str(body["return_pnr"])
    if body.get("num_cabs") is not None:
        update_fields["num_cabs"] = int(body["num_cabs"] or 1)
    if body.get("number_plate"):
        update_fields["number_plate"] = str(body["number_plate"])

    _safe_supabase_write("trips", "update", update_fields, {"trip_id": trip_id, "user_id": user.user_id})
    return {"message": "Transport synchronized", "selected_transport": selected_obj}


@api_router.post("/trips/{trip_id}/generate-stays")
async def generate_stays(request: Request, trip_id: str):
    user = await get_current_user(request)
    db = _require_supabase()

    trip_res = db.table("trips").select("*").eq("trip_id", trip_id).eq("user_id", user.user_id).execute()
    if not trip_res.data:
        raise HTTPException(status_code=404, detail="Trip not found")

    trip_doc = trip_res.data[0]
    details = _get_trip_details(trip_doc)
    num_days = details["num_days"]

    RAPIDAPI_KEY = os.environ.get("RAPIDAPI_KEY", "").strip()
    stays_data: List[Dict[str, Any]] = []
    stay_meta: Dict[str, Any] = {"status": "live", "source": None, "message": ""}

    # 1. Primary: RapidAPI Booking.com live stays
    if RAPIDAPI_KEY:
        try:
            async with httpx.AsyncClient(timeout=12.0) as http_client:
                headers = {"x-rapidapi-host": "booking-com.p.rapidapi.com", "x-rapidapi-key": RAPIDAPI_KEY}
                city_key = details["destination"].strip().upper()
                dest_id = DEST_ID_CACHE.get(city_key)

                if not dest_id:
                    loc_res = await http_client.get(
                        f"https://booking-com.p.rapidapi.com/v1/hotels/locations?name={quote(details['destination'])}&locale=en-gb",
                        headers=headers,
                    )
                    if loc_res.status_code == 200:
                        for loc in loc_res.json():
                            if loc.get("dest_type") == "city":
                                dest_id = loc.get("dest_id")
                                DEST_ID_CACHE[city_key] = dest_id
                                break

                if dest_id:
                    end_date = (datetime.strptime(details["start_date"], "%Y-%m-%d") + timedelta(days=num_days)).strftime("%Y-%m-%d")
                    search_url = (
                        f"https://booking-com.p.rapidapi.com/v1/hotels/search"
                        f"?dest_id={dest_id}&dest_type=city&adults_number={details['num_people']}"
                        f"&checkin_date={details['start_date']}&checkout_date={end_date}"
                        f"&order_by=price&room_number=1&filter_by_currency=INR&locale=en-gb"
                    )
                    hotel_res = await http_client.get(search_url, headers=headers)
                    if hotel_res.status_code == 200:
                        raw = hotel_res.json()
                        hotels = raw.get("result", []) if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
                        for i, h in enumerate(hotels[:15]):
                            gross = h.get("gross_amount_per_night")
                            price_night = int(gross.get("value", 0)) if isinstance(gross, dict) and gross.get("value") else None
                            stays_data.append(
                                {
                                    "option_id": f"stay_{h.get('hotel_id') or i+1}",
                                    "name": h.get("hotel_name"),
                                    "location": h.get("address") or details["destination"],
                                    "contact_phone": None,
                                    "contact_email": None,
                                    "check_in_day": 1,
                                    "check_out_day": max(2, num_days),
                                    "price_per_night": price_night,
                                    "rating": h.get("review_score"),
                                    "amenities": ["Hotel"] + (["Breakfast"] if h.get("hotel_include_breakfast") else []) + (["Parking"] if h.get("has_free_parking") else []),
                                    "source": "rapidapi_booking_live",
                                }
                            )
                        if stays_data:
                            stay_meta["source"] = "rapidapi_booking_live"
                            stay_meta["message"] = f"Loaded {len(stays_data)} live Booking.com properties"
        except Exception as exc:
            logger.warning(f"Booking.com RapidAPI failed: {exc}")

    # 2. Secondary Real-Time Source: OpenStreetMap Overpass API real properties (ZERO fake hotels!)
    if not stays_data:
        geo_ctx = trip_doc.get("geo_context") or {}
        dest_geo = geo_ctx.get("destination") or await geocode_place(details["destination"])
        if dest_geo:
            osm_stays = await get_osm_real_stays(
                dest_geo["lat"], dest_geo["lon"], details["destination"], num_days=num_days, limit=14
            )
            if osm_stays:
                stays_data = osm_stays
                stay_meta["source"] = "osm_overpass_live"
                stay_meta["message"] = f"Loaded {len(stays_data)} verified OpenStreetMap properties around {details['destination']}"
            else:
                stay_meta["status"] = "empty"
                stay_meta["message"] = f"No OSM/Booking stays found for {details['destination']}. Use 'Add Contracted Stay' to enter hotel tariff."
        else:
            stay_meta["status"] = "empty"
            stay_meta["message"] = f"Could not geocode {details['destination']} for stay lookup."

    _safe_supabase_write("trips", "update", {"stay_options": stays_data}, {"trip_id": trip_id})
    return {"stay_options": stays_data, "meta": stay_meta}


@api_router.post("/trips/{trip_id}/select-stays")
async def select_stays(request: Request, trip_id: str):
    user = await get_current_user(request)
    body = await request.json()
    stays_list = body.get("stays") or []
    stay_ids = body.get("stay_ids") or [s.get("option_id") for s in stays_list if s.get("option_id")]

    primary_stay_name = ", ".join([s.get("name", "") for s in stays_list if s.get("name")]) or None
    update_fields: Dict[str, Any] = {
        "selected_stay_ids": stay_ids,
        "selected_stays": stays_list,
    }
    if primary_stay_name:
        update_fields["stay_name"] = primary_stay_name

    _safe_supabase_write("trips", "update", update_fields, {"trip_id": trip_id, "user_id": user.user_id})
    return {"message": "Stays synchronized", "selected_stays": stays_list}


async def _run_ai_itinerary_generation(trip_doc: Dict[str, Any], extra_body: Dict[str, Any]) -> List[Dict[str, Any]]:
    details = _get_trip_details(trip_doc)
    api_key = (os.environ.get("GROQ_API_KEY") or os.environ.get("EMERGENT_LLM_KEY") or "").strip()
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="GROQ_API_KEY is not configured on backend server for AI itinerary generation.",
        )

    geo_ctx = trip_doc.get("geo_context") or await build_route_context(
        details["from_location"], details["destination"], details["start_date"], details["num_days"]
    )
    weather = geo_ctx.get("weather") or {}
    landmarks = geo_ctx.get("landmarks") or []
    route = geo_ctx.get("route") or {}

    sel_transport = extra_body.get("selected_transport") or trip_doc.get("selected_transport") or {}
    sel_stays = extra_body.get("stays") or trip_doc.get("selected_stays") or []

    onward = sel_transport.get("onward") if isinstance(sel_transport, dict) else {}
    ret = sel_transport.get("return") if isinstance(sel_transport, dict) else {}

    onward_label = (
        f"{onward.get('provider', '')} {onward.get('vehicle_id', '')} ({onward.get('departure_time', '')} -> {onward.get('arrival_time', '')})"
        if isinstance(onward, dict) and onward
        else (extra_body.get("onward_pnr") or trip_doc.get("onward_pnr") or "Confirmed Transit")
    )
    return_label = (
        f"{ret.get('provider', '')} {ret.get('vehicle_id', '')} ({ret.get('departure_time', '')} -> {ret.get('arrival_time', '')})"
        if isinstance(ret, dict) and ret
        else (extra_body.get("return_pnr") or trip_doc.get("return_pnr") or "Return Schedule")
    )
    stays_label = (
        ", ".join([f"{s.get('name')} ({s.get('nights', 1)} nights)" for s in sel_stays if isinstance(s, dict)])
        if sel_stays
        else (extra_body.get("stay_name") or trip_doc.get("stay_name") or "Booked Accommodation")
    )

    weather_summary = (
        f"Live Weather at {details['destination']}: {weather.get('temperature_c')}°C, {weather.get('condition')}, "
        f"Humidity {weather.get('humidity_pct')}%. Forecast: {json.dumps(weather.get('forecast', [])[:details['num_days']])}"
        if weather
        else "Live weather unavailable"
    )
    landmarks_summary = (
        "Real verified OSM attractions nearby: " + ", ".join([f"{l['name']} ({l['category']})" for l in landmarks[:10]])
        if landmarks
        else ""
    )
    distance_summary = (
        f"Real OSRM distance: {route.get('distance_km')} km ({route.get('duration_label')})"
        if route.get("distance_km")
        else (f"Air corridor: {route.get('air_distance_km')} km" if route.get("air_distance_km") else "")
    )
    places_ctx = f"MUST INCLUDE these user-requested places: {details['places_to_cover']}." if details["places_to_cover"] else ""
    pref_ctx = f"Traveler Preferences: {details['preferences']}." if details["preferences"] else ""

    mode = details["transport_mode"]
    mode_rule = (
        "GROUND CAB mission: focus on road travel timings and scenic stops, never invent flights."
        if mode == "car"
        else ("RAIL mission: reference station arrival/departure timings." if mode == "train" else "FLIGHT mission: include airport reporting/transfer buffers.")
    )

    prompt = f"""Create a real-time {details['num_days']}-day agency itinerary from {details['from_location']} to {details['destination']} starting {details['start_date']} for {details['num_people']} travelers.
{mode_rule}
{distance_summary}
{weather_summary}
{landmarks_summary}
{places_ctx}
{pref_ctx}

LIVE BOOKING TELEMETRY:
- Onward Transit: {onward_label}
- Return Transit: {return_label}
- Stay HQ: {stays_label}

RULES:
1. Return EXACTLY {details['num_days']} day objects in JSON under key "itinerary".
2. Day 1 starts with arrival at {details['destination']} and check-in to {stays_label}.
3. Every activity string must start with a clear time (e.g., "09:30 AM - ...").
4. Ground sightseeing in the real verified landmarks above & adapt pacing to the live weather forecast.
5. Output ONLY valid JSON:
{{
  "itinerary": [
    {{
      "day": 1,
      "title": "Arrival & Check-in",
      "places": ["Place A", "Place B"],
      "activities": ["09:00 AM - Arrival ...", "11:30 AM - Visit ..."],
      "summary": "Brief day summary"
    }}
  ]
}}"""

    client = Groq(api_key=api_key)
    completion = client.chat.completions.create(
        model="llama-3.3-70b-versatile",
        messages=[
            {
                "role": "system",
                "content": "You are Y.A.S.H's senior travel operations architect. Return strictly valid JSON with an 'itinerary' array. Never wrap in markdown.",
            },
            {"role": "user", "content": prompt},
        ],
        response_format={"type": "json_object"},
    )
    raw_text = completion.choices[0].message.content
    parsed = json.loads(raw_text)

    days_list = None
    if isinstance(parsed, dict):
        for k in ("itinerary", "days", "plan", "data"):
            if isinstance(parsed.get(k), list):
                days_list = parsed[k]
                break
        if days_list is None:
            for v in parsed.values():
                if isinstance(v, list):
                    days_list = v
                    break
    elif isinstance(parsed, list):
        days_list = parsed

    if not isinstance(days_list, list):
        days_list = []

    normalized: List[Dict[str, Any]] = []
    for idx, item in enumerate(days_list):
        if not isinstance(item, dict):
            continue
        acts = item.get("activities") or []
        clean_acts = [a if isinstance(a, str) else json.dumps(a) for a in acts]
        places = item.get("places") or []
        clean_places = [p if isinstance(p, str) else str(p) for p in places]
        normalized.append(
            {
                "day": int(item.get("day") or (idx + 1)),
                "title": str(item.get("title") or f"Day {idx + 1}"),
                "places": clean_places,
                "activities": clean_acts,
                "summary": item.get("summary") or "",
            }
        )
    return normalized


@api_router.post("/trips/{trip_id}/generate-itinerary")
async def generate_itinerary(request: Request, trip_id: str):
    user = await get_current_user(request)
    db = _require_supabase()
    try:
        body = await request.json()
    except Exception:
        body = {}

    trip_res = db.table("trips").select("*").eq("trip_id", trip_id).eq("user_id", user.user_id).execute()
    if not trip_res.data:
        raise HTTPException(status_code=404, detail="Trip not found")

    days_list = await _run_ai_itinerary_generation(trip_res.data[0], body)
    _safe_supabase_write("trips", "update", {"itinerary": {"days": days_list}}, {"trip_id": trip_id})
    return {"itinerary": {"days": days_list}}


@api_router.post("/trips/{trip_id}/resync-itinerary")
async def resync_itinerary(request: Request, trip_id: str):
    """Regenerate AI itinerary using the already-selected transport & stay manifests."""
    return await generate_itinerary(request, trip_id)


@api_router.put("/trips/{trip_id}/itinerary")
async def update_itinerary(request: Request, trip_id: str, itinerary: Itinerary):
    user = await get_current_user(request)
    db = _require_supabase()
    check = db.table("trips").select("trip_id").eq("trip_id", trip_id).eq("user_id", user.user_id).execute()
    if not check.data:
        raise HTTPException(status_code=404, detail="Trip not found")

    _safe_supabase_write("trips", "update", {"itinerary": itinerary.model_dump()}, {"trip_id": trip_id, "user_id": user.user_id})
    return {"message": "Itinerary updated", "itinerary": itinerary.model_dump()}


@api_router.post("/trips/{trip_id}/orchestrate")
async def orchestrate_trip_alias(request: Request, trip_id: str, input: TouristDetailsInput):
    return await save_tourist_details(request, trip_id, input)


@api_router.post("/trips/{trip_id}/tourist-details")
async def save_tourist_details(request: Request, trip_id: str, input: TouristDetailsInput):
    user = await get_current_user(request)
    db = _require_supabase()

    trip_res = db.table("trips").select("*").eq("trip_id", trip_id).eq("user_id", user.user_id).execute()
    if not trip_res.data:
        raise HTTPException(status_code=404, detail="Trip not found")

    db.table("passengers").delete().eq("trip_id", trip_id).execute()
    pax_records = []
    for t in input.tourists:
        age_val = None
        try:
            age_val = int(t.age) if str(t.age).strip() else None
        except Exception:
            age_val = None
        pax_records.append(
            {
                "trip_id": trip_id,
                "name": t.name,
                "age": age_val,
                "gender": t.gender,
                "proof": t.proof or "",
                "phone": t.phone or "",
                "email": t.email or "",
                "is_primary": bool(t.is_primary),
            }
        )
    if pax_records:
        if len(pax_records) == 1:
            _safe_supabase_write("passengers", "insert", pax_records[0])
        else:
            try:
                db.table("passengers").insert(pax_records).execute()
            except Exception:
                trimmed = [{k: v for k, v in r.items() if k not in ("phone", "email")} for r in pax_records]
                db.table("passengers").insert(trimmed).execute()

    update_trip: Dict[str, Any] = {
        "contact_phone": input.contact_phone,
        "contact_email": input.contact_email,
        "secondary_phone": input.secondary_phone,
        "agency_charge": float(input.agency_charge or 0),
        "num_cabs": int(input.num_cabs or 1),
        "number_plate": input.number_plate,
        "status": "orchestrated",
    }
    _safe_supabase_write("trips", "update", update_trip, {"trip_id": trip_id})
    return {"status": "ok", "message": "Tourist details saved and trip orchestrated"}


# ============ Real-Time Payment Gateway Routes (Cashfree + PhonePe + UPI) ============

@api_router.get("/trips/{trip_id}/payment-info")
async def get_payment_info(request: Request, trip_id: str):
    raw_user = await get_current_user_raw(request)
    db = _require_supabase()

    trip_res = db.table("trips").select("*").eq("trip_id", trip_id).eq("user_id", raw_user["user_id"]).execute()
    if not trip_res.data:
        raise HTTPException(status_code=404, detail="Trip not found")

    trip_doc = trip_res.data[0]
    totals = _compute_trip_totals(trip_doc)
    creds = resolve_gateway_credentials(raw_user)

    return {
        "trip_id": trip_id,
        "upi_id": raw_user.get("upi_id"),
        "agency_name": raw_user.get("organization") or raw_user.get("name"),
        "agency_phone": raw_user.get("phone"),
        "payment_gateway": creds["provider"],
        "gateway_env": creds["env"],
        "gateway_ready": creds["configured"],
        "gateway_source": creds["source"],
        **totals,
        "total_amount": totals["grand_total"],
    }


@api_router.post("/payments/create-order")
async def create_payment_order(request: Request, payload: PaymentOrderCreateInput):
    raw_user = await get_current_user_raw(request)
    db = _require_supabase()

    trip_res = db.table("trips").select("*").eq("trip_id", payload.trip_id).eq("user_id", raw_user["user_id"]).execute()
    if not trip_res.data:
        raise HTTPException(status_code=404, detail="Trip not found")

    trip_doc = trip_res.data[0]
    totals = _compute_trip_totals(trip_doc, override_agency_charge=payload.agency_charge)
    amount = max(1.0, totals["grand_total"])

    provider = (payload.provider or raw_user.get("payment_gateway") or "cashfree").lower()
    creds = resolve_gateway_credentials(raw_user, preferred_provider=provider)
    if not creds.get("configured"):
        raise HTTPException(
            status_code=424,
            detail=f"{provider.upper()} gateway credentials are not configured yet. Add them in Onboarding / Agency Settings or server environment.",
        )

    order_id = f"YASH_{payload.trip_id[-6:].upper()}_{int(datetime.now().timestamp())}"
    customer_phone = payload.customer_phone or trip_doc.get("contact_phone") or raw_user.get("phone") or ""
    customer_email = payload.customer_email or trip_doc.get("contact_email") or raw_user.get("email") or "voyager@yashhub.in"
    customer_name = payload.customer_name or raw_user.get("organization") or raw_user.get("name") or "Voyager"

    origin_header = request.headers.get("Origin") or "http://localhost:3000"
    return_url = payload.return_url or f"{origin_header}/trip/{payload.trip_id}?order_id={order_id}&provider={provider}"

    payment_session_id = None
    redirect_url = None
    upi_uri = None
    gw_raw: Dict[str, Any] = {}

    if provider == "cashfree":
        ok, res_data = await create_cashfree_order(
            creds=creds,
            order_id=order_id,
            amount_inr=amount,
            customer_id=raw_user["user_id"],
            customer_phone=customer_phone,
            customer_email=customer_email,
            customer_name=customer_name,
            return_url=return_url,
            note=f"Trip {trip_doc.get('from_location')} to {trip_doc.get('destination')}",
        )
        if not ok:
            raise HTTPException(status_code=502, detail=res_data.get("detail", "Cashfree order failed"))
        payment_session_id = res_data.get("payment_session_id")
        gw_raw = res_data

    elif provider == "phonepe":
        ok, res_data = await create_phonepe_order(
            creds=creds,
            order_id=order_id,
            amount_inr=amount,
            redirect_url=return_url,
            mobile_number=customer_phone,
        )
        if not ok:
            raise HTTPException(status_code=502, detail=res_data.get("detail", "PhonePe order failed"))
        redirect_url = res_data.get("redirectUrl")
        gw_raw = res_data

    else:
        upi_id = creds.get("upi_id") or ""
        upi_uri = build_upi_intent_uri(
            upi_id=upi_id,
            payee_name=raw_user.get("organization") or "YASH Agency",
            amount_inr=amount,
            order_id=order_id,
            note=f"YASH {trip_doc.get('destination')}",
        )

    _safe_supabase_write(
        "payments",
        "insert",
        {
            "trip_id": payload.trip_id,
            "order_id": order_id,
            "transaction_id": order_id,
            "gateway_provider": provider,
            "payment_session_id": payment_session_id,
            "primary_phone": customer_phone,
            "email": customer_email,
            "total_amount": amount,
            "agency_charge": totals["agency_charge"],
            "currency": "INR",
            "status": "pending",
            "gateway_response": gw_raw,
        },
    )

    return {
        "order_id": order_id,
        "provider": provider,
        "env": creds["env"],
        "amount": amount,
        "currency": "INR",
        "payment_session_id": payment_session_id,
        "redirect_url": redirect_url,
        "upi_uri": upi_uri,
        "upi_id": raw_user.get("upi_id"),
        "agency_phone": raw_user.get("phone"),
    }


@api_router.post("/payments/verify")
async def verify_payment_order(request: Request, payload: PaymentVerifyInput):
    raw_user = await get_current_user_raw(request)
    db = _require_supabase()

    trip_res = db.table("trips").select("*").eq("trip_id", payload.trip_id).eq("user_id", raw_user["user_id"]).execute()
    if not trip_res.data:
        raise HTTPException(status_code=404, detail="Trip not found")

    pay_res = db.table("payments").select("*").eq("trip_id", payload.trip_id).eq("order_id", payload.order_id).execute()
    pay_doc = pay_res.data[0] if pay_res.data else {}
    provider = (payload.provider or pay_doc.get("gateway_provider") or raw_user.get("payment_gateway") or "cashfree").lower()
    creds = resolve_gateway_credentials(raw_user, preferred_provider=provider)

    verified = False
    tx_ref = payload.order_id
    gateway_details: Dict[str, Any] = {}

    if provider == "cashfree":
        if not creds.get("configured"):
            raise HTTPException(status_code=424, detail="Cashfree credentials missing for verification")
        verified, gateway_details = await verify_cashfree_order(creds, payload.order_id)
        tx_ref = gateway_details.get("payment_id") or payload.order_id
    elif provider == "phonepe":
        if not creds.get("configured"):
            raise HTTPException(status_code=424, detail="PhonePe credentials missing for verification")
        verified, gateway_details = await verify_phonepe_order(creds, payload.order_id)
        tx_ref = gateway_details.get("payment_id") or payload.order_id
    else:
        utr = (payload.utr_reference or "").strip()
        if len(utr) < 8 or not utr.isalnum():
            raise HTTPException(
                status_code=400,
                detail="Please enter a valid 12-digit (min 8-character alphanumeric) UPI UTR reference number from your banking app.",
            )
        verified = True
        tx_ref = utr
        gateway_details = {"order_status": "PAID", "utr": utr, "method": "upi_intent"}

    if not verified:
        return JSONResponse(
            status_code=402,
            content={
                "verified": False,
                "status": gateway_details.get("order_status", "PENDING"),
                "detail": gateway_details.get("detail") or "Gateway reports payment is not yet completed.",
            },
            headers=_cors_headers(request),
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    amount = float(gateway_details.get("order_amount") or pay_doc.get("total_amount") or _compute_trip_totals(trip_res.data[0])["grand_total"])

    if pay_doc:
        _safe_supabase_write(
            "payments",
            "update",
            {
                "status": "completed",
                "transaction_id": tx_ref,
                "gateway_payment_id": tx_ref,
                "gateway_response": gateway_details,
                "verified_at": now_iso,
            },
            {"order_id": payload.order_id},
        )
    else:
        _safe_supabase_write(
            "payments",
            "insert",
            {
                "trip_id": payload.trip_id,
                "order_id": payload.order_id,
                "transaction_id": tx_ref,
                "gateway_provider": provider,
                "gateway_payment_id": tx_ref,
                "total_amount": amount,
                "status": "completed",
                "gateway_response": gateway_details,
                "verified_at": now_iso,
            },
        )

    _safe_supabase_write(
        "trips",
        "update",
        {"status": "completed", "total_amount": amount, "transaction_id": tx_ref},
        {"trip_id": payload.trip_id},
    )

    return {
        "verified": True,
        "status": "completed",
        "order_id": payload.order_id,
        "transaction_id": tx_ref,
        "amount": amount,
        "provider": provider,
    }


@api_router.post("/payments/webhook/{provider}")
async def payment_webhook(request: Request, provider: str):
    raw_body = await request.body()
    provider_l = provider.lower()
    if provider_l == "cashfree":
        sig = request.headers.get("x-webhook-signature", "")
        ts = request.headers.get("x-webhook-timestamp", "")
        secret = os.environ.get("CASHFREE_SECRET_KEY", "").strip()
        if secret and not verify_cashfree_webhook_signature(ts, raw_body, sig, secret):
            raise HTTPException(status_code=401, detail="Invalid Cashfree webhook signature")
        try:
            body = json.loads(raw_body.decode("utf-8"))
            order_id = body.get("data", {}).get("order", {}).get("order_id")
            order_status = body.get("data", {}).get("payment", {}).get("payment_status")
            if order_id and order_status == "SUCCESS" and supabase:
                _safe_supabase_write(
                    "payments",
                    "update",
                    {"status": "completed", "verified_at": datetime.now(timezone.utc).isoformat()},
                    {"order_id": order_id},
                )
        except Exception as exc:
            logger.error(f"Webhook parse error: {exc}")
    return {"received": True}


@api_router.post("/trips/{trip_id}/confirm-payment")
async def confirm_trip_payment(request: Request, trip_id: str, payload: PaymentConfirmInput):
    raw_user = await get_current_user_raw(request)
    db = _require_supabase()

    trip_check = db.table("trips").select("*").eq("trip_id", trip_id).eq("user_id", raw_user["user_id"]).execute()
    if not trip_check.data:
        raise HTTPException(status_code=404, detail="Trip not found")

    tx_id = (payload.transaction_id or "").strip()
    if not tx_id:
        raise HTTPException(status_code=400, detail="Valid UTR / Gateway Transaction ID is required to finalize payment.")

    total_amt = round(float(payload.total_amount or 0), 2)
    agency_amt = round(float(payload.agency_charge or 0), 2)
    order_id = f"YASH_{trip_id[-6:].upper()}_{int(datetime.now().timestamp())}"

    _safe_supabase_write(
        "trips",
        "update",
        {"status": "completed", "total_amount": total_amt, "transaction_id": tx_id, "agency_charge": agency_amt},
        {"trip_id": trip_id, "user_id": raw_user["user_id"]},
    )

    _safe_supabase_write(
        "payments",
        "insert",
        {
            "trip_id": trip_id,
            "order_id": order_id,
            "transaction_id": tx_id,
            "gateway_provider": raw_user.get("payment_gateway") or "upi",
            "primary_phone": payload.primary_phone or "",
            "email": payload.email or "",
            "secondary_phone": payload.secondary_phone or "",
            "total_amount": total_amt,
            "agency_charge": agency_amt,
            "status": "completed",
            "verified_at": datetime.now(timezone.utc).isoformat(),
        },
    )

    return {"message": "Settlement Authorized", "trip_id": trip_id, "status": "completed", "reference": tx_id}


@api_router.post("/trips/{trip_id}/finalize")
async def finalize_trip(request: Request, trip_id: str):
    user = await get_current_user(request)
    db = _require_supabase()
    res = db.table("trips").select("trip_id").eq("trip_id", trip_id).eq("user_id", user.user_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Trip not found")
    _safe_supabase_write("trips", "update", {"status": "completed"}, {"trip_id": trip_id})
    return {"message": "Trip finalized successfully", "trip_id": trip_id}


# ============ Trip Read & Real-Time Dispatch ============

@api_router.get("/trips/{trip_id}")
async def get_trip(request: Request, trip_id: str):
    user = await get_current_user(request)
    db = _require_supabase()

    trip_res = db.table("trips").select("*").eq("trip_id", trip_id).eq("user_id", user.user_id).execute()
    if not trip_res.data:
        raise HTTPException(status_code=404, detail="Trip not found")

    trip = trip_res.data[0]
    pax_res = db.table("passengers").select("*").eq("trip_id", trip_id).execute()
    trip["tourists"] = pax_res.data or []

    if not trip.get("total_amount"):
        pay_res = db.table("payments").select("*").eq("trip_id", trip_id).execute()
        completed = [p for p in (pay_res.data or []) if p.get("status") == "completed"]
        latest = completed[-1] if completed else (pay_res.data[-1] if pay_res.data else None)
        if latest:
            trip["total_amount"] = latest.get("total_amount", 0)
            trip["transaction_id"] = latest.get("transaction_id", "")
        else:
            trip["total_amount"] = 0

    return trip


@api_router.get("/trips")
async def get_trips(request: Request):
    user = await get_current_user(request)
    db = _require_supabase()

    trips_res = db.table("trips").select("*").eq("user_id", user.user_id).order("created_at", desc=True).execute()
    trips = trips_res.data or []
    if not trips:
        return []

    trip_ids = [t["trip_id"] for t in trips]
    all_pax = db.table("passengers").select("*").in_("trip_id", trip_ids).execute()
    pax_map: Dict[str, List[Dict[str, Any]]] = {}
    for p in all_pax.data or []:
        pax_map.setdefault(p["trip_id"], []).append(p)

    all_pay = db.table("payments").select("*").in_("trip_id", trip_ids).execute()
    pay_map: Dict[str, Dict[str, Any]] = {}
    for p in all_pay.data or []:
        if p.get("status") == "completed" or p["trip_id"] not in pay_map:
            pay_map[p["trip_id"]] = p

    for t in trips:
        tid = t["trip_id"]
        t["tourists"] = pax_map.get(tid, [])
        if not t.get("total_amount"):
            t["total_amount"] = pay_map.get(tid, {}).get("total_amount", 0)
            t["transaction_id"] = pay_map.get(tid, {}).get("transaction_id", "")
    return trips


@api_router.post("/trip/send-manifest")
async def send_trip_manifest(request: Request, payload: Dict[str, Any]):
    user = await get_current_user(request)
    emails = [e for e in (payload.get("emails") or []) if e]
    phones = [p for p in (payload.get("phones") or []) if p]
    subject = payload.get("subject") or f"Y.A.S.H Travel Blueprint — {user.organization or 'Agency'}"
    manifest_text = str(payload.get("manifest") or "")

    email_sent = False
    email_provider = "none"
    email_error = None

    resend_key = os.environ.get("RESEND_API_KEY", "").strip()
    smtp_host = os.environ.get("SMTP_HOST", "").strip()

    if emails and resend_key:
        email_provider = "resend"
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                res = await client.post(
                    "https://api.resend.com/emails",
                    headers={"Authorization": f"Bearer {resend_key}", "Content-Type": "application/json"},
                    json={
                        "from": os.environ.get("RESEND_FROM", "YASH Travel Hub <onboarding@resend.dev>"),
                        "to": emails,
                        "subject": subject,
                        "text": manifest_text,
                    },
                )
                email_sent = res.status_code in (200, 201)
                if not email_sent:
                    email_error = res.text
        except Exception as exc:
            email_error = str(exc)
    elif emails and smtp_host:
        email_provider = "smtp"
        try:
            smtp_port = int(os.environ.get("SMTP_PORT", "587"))
            smtp_user = os.environ.get("SMTP_USER", "")
            smtp_pass = os.environ.get("SMTP_PASSWORD", "")
            msg = MIMEMultipart()
            msg["From"] = smtp_user
            msg["To"] = ", ".join(emails)
            msg["Subject"] = subject
            msg.attach(MIMEText(manifest_text, "plain"))
            with smtplib.SMTP(smtp_host, smtp_port, timeout=10) as server:
                server.starttls()
                if smtp_user and smtp_pass:
                    server.login(smtp_user, smtp_pass)
                server.sendmail(smtp_user, emails, msg.as_string())
            email_sent = True
        except Exception as exc:
            email_error = str(exc)

    whatsapp_links = []
    for ph in phones:
        norm = normalize_mobile(ph)
        if norm["valid"]:
            digits = norm["e164"].lstrip("+")
            whatsapp_links.append(f"https://wa.me/{digits}?text={quote(manifest_text[:1500])}")

    return {
        "email_sent": email_sent,
        "email_provider": email_provider,
        "email_error": email_error,
        "whatsapp_links": whatsapp_links,
        "message": "Manifest emailed and WhatsApp dispatch links prepared" if email_sent else "WhatsApp dispatch links ready (configure RESEND_API_KEY or SMTP_HOST for direct email)",
    }


# ============ Real-Time Health Endpoints (Hidden UI route /health consumes these) ============

@api_router.get("/health")
async def health():
    return {
        "status": "ok",
        "version": "v3.0-realtime",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@api_router.get("/health/detailed")
async def health_detailed(probe: bool = False):
    return await collect_detailed_health(supabase, probe_external=probe)


@api_router.get("/health/stream")
async def health_stream():
    return StreamingResponse(
        health_sse_generator(supabase),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


app.include_router(api_router)
