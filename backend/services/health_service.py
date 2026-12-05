"""
Real-Time Diagnostics & Telemetry Service for Y.A.S.H Hidden /health Page
Every measurement is computed live in real time — zero simulated numbers.
"""
import asyncio
import json
import os
import platform
import time
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import httpx

try:
    import psutil
except ImportError:
    psutil = None

SERVER_START_TIME = time.time()


async def _measure_http(url: str, headers: Optional[Dict[str, str]] = None, timeout: float = 5.0) -> Dict[str, Any]:
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            res = await client.get(url, headers=headers)
            latency_ms = round((time.perf_counter() - t0) * 1000, 1)
            return {
                "reachable": res.status_code < 500,
                "status_code": res.status_code,
                "latency_ms": latency_ms,
                "error": None if res.status_code < 500 else f"HTTP {res.status_code}",
            }
    except Exception as exc:
        latency_ms = round((time.perf_counter() - t0) * 1000, 1)
        return {
            "reachable": False,
            "status_code": None,
            "latency_ms": latency_ms,
            "error": str(exc),
        }


def get_system_metrics() -> Dict[str, Any]:
    uptime_s = max(0, int(time.time() - SERVER_START_TIME))
    hours, rem = divmod(uptime_s, 3600)
    mins, secs = divmod(rem, 60)
    metrics: Dict[str, Any] = {
        "uptime_seconds": uptime_s,
        "uptime_formatted": f"{hours}h {mins}m {secs}s",
        "python_version": platform.python_version(),
        "platform": f"{platform.system()} {platform.release()}",
        "pid": os.getpid(),
    }
    if psutil:
        proc = psutil.Process(os.getpid())
        vm = psutil.virtual_memory()
        metrics.update(
            {
                "cpu_percent": psutil.cpu_percent(interval=None),
                "process_memory_mb": round(proc.memory_info().rss / (1024 * 1024), 1),
                "system_memory_used_pct": vm.percent,
                "system_memory_total_gb": round(vm.total / (1024 ** 3), 2),
                "threads": proc.num_threads(),
            }
        )
    return metrics


async def probe_supabase_db(supabase_client: Any) -> Dict[str, Any]:
    if not supabase_client:
        return {
            "status": "unconfigured",
            "latency_ms": None,
            "message": "SUPABASE_URL or SUPABASE_SERVICE_KEY missing",
            "tables": {},
        }

    t0 = time.perf_counter()
    table_counts: Dict[str, Any] = {}
    errors = []
    for table in ("users", "user_sessions", "trips", "passengers", "payments"):
        try:
            res = supabase_client.table(table).select("id", count="exact").limit(1).execute()
            table_counts[table] = res.count if getattr(res, "count", None) is not None else len(res.data or [])
        except Exception as exc:
            table_counts[table] = None
            errors.append(f"{table}: {str(exc)[:80]}")
    latency_ms = round((time.perf_counter() - t0) * 1000, 1)

    return {
        "status": "operational" if not errors else ("degraded" if len(errors) < 5 else "down"),
        "latency_ms": latency_ms,
        "tables": table_counts,
        "errors": errors,
    }


async def probe_supabase_auth(supabase_url: str, anon_or_service_key: str) -> Dict[str, Any]:
    if not supabase_url:
        return {"status": "unconfigured", "latency_ms": None}
    headers = {"apikey": anon_or_service_key} if anon_or_service_key else None
    probe = await _measure_http(f"{supabase_url.rstrip('/')}/auth/v1/health", headers=headers, timeout=5.0)
    return {
        "status": "operational" if probe["reachable"] else "down",
        **probe,
    }


async def probe_groq_ai(probe_live: bool = False) -> Dict[str, Any]:
    api_key = os.environ.get("GROQ_API_KEY") or os.environ.get("EMERGENT_LLM_KEY") or ""
    if not api_key:
        return {"status": "unconfigured", "configured": False, "latency_ms": None, "model": "llama-3.3-70b-versatile"}
    if not probe_live:
        return {"status": "configured", "configured": True, "latency_ms": None, "model": "llama-3.3-70b-versatile"}

    probe = await _measure_http(
        "https://api.groq.com/openai/v1/models",
        headers={"Authorization": f"Bearer {api_key}"},
        timeout=6.0,
    )
    ok = probe["status_code"] == 200
    return {
        "status": "operational" if ok else ("degraded" if probe["reachable"] else "down"),
        "configured": True,
        "model": "llama-3.3-70b-versatile",
        **probe,
    }


async def probe_geo_stack(probe_live: bool = True) -> Dict[str, Any]:
    if not probe_live:
        return {
            "status": "ready",
            "providers": ["nominatim", "osrm", "open_meteo", "overpass"],
        }

    nominatim, osrm, meteo = await asyncio.gather(
        _measure_http(
            "https://nominatim.openstreetmap.org/status.php?format=json",
            headers={"User-Agent": "YASH-Travel-Orchestrator/2.0"},
            timeout=5.0,
        ),
        _measure_http(
            "https://router.project-osrm.org/route/v1/driving/77.2090,28.6139;77.3910,28.5355?overview=false",
            timeout=5.0,
        ),
        _measure_http(
            "https://api.open-meteo.com/v1/forecast?latitude=28.61&longitude=77.21&current=temperature_2m",
            timeout=5.0,
        ),
    )
    all_up = nominatim["reachable"] and osrm["reachable"] and meteo["reachable"]
    any_up = nominatim["reachable"] or osrm["reachable"] or meteo["reachable"]
    return {
        "status": "operational" if all_up else ("degraded" if any_up else "down"),
        "nominatim": nominatim,
        "osrm": osrm,
        "open_meteo": meteo,
    }


async def probe_payment_gateways(probe_live: bool = False) -> Dict[str, Any]:
    cf_id = os.environ.get("CASHFREE_APP_ID", "").strip()
    cf_sec = os.environ.get("CASHFREE_SECRET_KEY", "").strip()
    cf_env = (os.environ.get("CASHFREE_ENV") or "sandbox").lower()

    pp_id = os.environ.get("PHONEPE_CLIENT_ID", "").strip()
    pp_sec = os.environ.get("PHONEPE_CLIENT_SECRET", "").strip()
    pp_env = (os.environ.get("PHONEPE_ENV") or "sandbox").lower()

    cf_info: Dict[str, Any] = {
        "platform_configured": bool(cf_id and cf_sec),
        "env": cf_env,
        "agency_keys_supported": True,
    }
    pp_info: Dict[str, Any] = {
        "platform_configured": bool(pp_id and pp_sec),
        "env": pp_env,
        "agency_keys_supported": True,
    }

    if probe_live:
        cf_url = "https://api.cashfree.com/pg/orders" if cf_env == "production" else "https://sandbox.cashfree.com/pg/orders"
        pp_url = "https://api.phonepe.com/apis/identity-manager/v1/oauth/token" if pp_env == "production" else "https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token"
        cf_probe, pp_probe = await asyncio.gather(
            _measure_http(cf_url, timeout=5.0),
            _measure_http(pp_url, timeout=5.0),
        )
        cf_info["network_probe"] = cf_probe
        pp_info["network_probe"] = pp_probe

    return {
        "cashfree": cf_info,
        "phonepe": pp_info,
        "upi_intent": {"supported": True, "mode": "mobile_linked_vpa"},
    }


async def probe_travel_feeds(probe_live: bool = False) -> Dict[str, Any]:
    rapid_key = os.environ.get("RAPIDAPI_KEY", "").strip()
    result: Dict[str, Any] = {
        "rapidapi_configured": bool(rapid_key),
        "feeds": {
            "flights": "sky-scrapper.p.rapidapi.com",
            "trains": "irctc1.p.rapidapi.com",
            "pnr": os.environ.get("RAPIDAPI_HOST", "real-time-pnr-status-api-for-indian-railways.p.rapidapi.com"),
            "stays": "booking-com.p.rapidapi.com (primary) + OSM Overpass (live fallback)",
        },
    }
    if probe_live and rapid_key:
        probe = await _measure_http(
            "https://sky-scrapper.p.rapidapi.com/api/v1/flights/searchAirport?query=DEL",
            headers={"x-rapidapi-key": rapid_key, "x-rapidapi-host": "sky-scrapper.p.rapidapi.com"},
            timeout=6.0,
        )
        result["rapidapi_probe"] = probe
    return result


async def collect_detailed_health(supabase_client: Any, probe_external: bool = False) -> Dict[str, Any]:
    supabase_url = os.environ.get("SUPABASE_URL", "")
    supabase_key = os.environ.get("SUPABASE_SERVICE_KEY", "")

    db_res, auth_res, groq_res, geo_res, pg_res, travel_res = await asyncio.gather(
        probe_supabase_db(supabase_client),
        probe_supabase_auth(supabase_url, supabase_key),
        probe_groq_ai(probe_live=probe_external),
        probe_geo_stack(probe_live=probe_external),
        probe_payment_gateways(probe_live=probe_external),
        probe_travel_feeds(probe_live=probe_external),
    )

    mailer_configured = bool(os.environ.get("RESEND_API_KEY") or os.environ.get("SMTP_HOST"))

    overall = "operational"
    if db_res["status"] == "down" or auth_res["status"] == "down":
        overall = "degraded"
    elif db_res["status"] == "unconfigured":
        overall = "partial"

    return {
        "status": overall,
        "version": "v3.0-realtime",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "probed_external": probe_external,
        "system": get_system_metrics(),
        "services": {
            "database": db_res,
            "auth": auth_res,
            "ai_engine": groq_res,
            "geo_routing": geo_res,
            "payment_gateways": pg_res,
            "travel_feeds": travel_res,
            "notifications": {
                "email_configured": mailer_configured,
                "provider": "resend" if os.environ.get("RESEND_API_KEY") else ("smtp" if os.environ.get("SMTP_HOST") else "none"),
                "whatsapp_dispatch": "deeplink_ready",
            },
        },
    }


async def health_sse_generator(supabase_client: Any):
    """Server-Sent Events real-time telemetry stream."""
    while True:
        db_probe = await probe_supabase_db(supabase_client)
        payload = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "system": get_system_metrics(),
            "db_status": db_probe["status"],
            "db_latency_ms": db_probe["latency_ms"],
            "tables": db_probe["tables"],
        }
        yield f"data: {json.dumps(payload)}\n\n"
        await asyncio.sleep(3)
