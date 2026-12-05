"""
Payment Gateway Service for Y.A.S.H (Cashfree PG v3 + PhonePe Standard Checkout v2 + Mobile-Linked UPI)
Handles:
  - Mobile number validation & normalization
  - Fernet encryption of agency gateway credentials at rest
  - Cashfree PG v3 Order creation, Easy Split Vendor onboarding via mobile, & server verification
  - PhonePe Standard Checkout v2 OAuth, Order creation, & server verification
  - HMAC-SHA256 Webhook verification
"""
import base64
import hashlib
import hmac
import logging
import os
import re
import time
from typing import Any, Dict, Optional, Tuple
from urllib.parse import quote

import httpx
from cryptography.fernet import Fernet

logger = logging.getLogger("yash.payment")

INDIAN_MOBILE_REGEX = re.compile(r"^(?:\+?91[\s-]?)?([6-9]\d{9})$")
E164_MOBILE_REGEX = re.compile(r"^\+?[1-9]\d{7,14}$")
UPI_REGEX = re.compile(r"^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9]{2,64}$")


def normalize_mobile(raw_phone: str) -> Dict[str, Any]:
    """Validate and normalize a mobile number for gateway & UPI linking."""
    cleaned = re.sub(r"[\s\-()]+", "", (raw_phone or "").strip())
    m_in = INDIAN_MOBILE_REGEX.match(cleaned)
    if m_in:
        ten = m_in.group(1)
        return {
            "valid": True,
            "digits10": ten,
            "e164": f"+91{ten}",
            "country": "IN",
        }
    if E164_MOBILE_REGEX.match(cleaned):
        digits = re.sub(r"^\+", "", cleaned)
        return {
            "valid": True,
            "digits10": digits[-10:],
            "e164": f"+{digits}",
            "country": "INTL",
        }
    return {"valid": False, "digits10": "", "e164": "", "country": ""}


def validate_upi_id(upi_id: str) -> bool:
    return bool(UPI_REGEX.match((upi_id or "").strip()))


def _get_fernet() -> Fernet:
    raw_secret = (
        os.environ.get("ENCRYPTION_SECRET")
        or os.environ.get("SUPABASE_SERVICE_KEY")
        or os.environ.get("GROQ_API_KEY")
        or "yash-local-dev-ephemeral-key-material"
    )
    digest = hashlib.sha256(raw_secret.encode("utf-8")).digest()
    key = base64.urlsafe_b64encode(digest)
    return Fernet(key)


def encrypt_secret(plain_text: Optional[str]) -> Optional[str]:
    if not plain_text or not plain_text.strip():
        return None
    return _get_fernet().encrypt(plain_text.strip().encode("utf-8")).decode("utf-8")


def decrypt_secret(cipher_text: Optional[str]) -> Optional[str]:
    if not cipher_text:
        return None
    try:
        return _get_fernet().decrypt(cipher_text.encode("utf-8")).decode("utf-8")
    except Exception as exc:
        logger.error(f"Failed to decrypt gateway secret: {exc}")
        return None


def mask_key(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    v = value.strip()
    if len(v) <= 6:
        return "*" * len(v)
    return f"{v[:3]}••••{v[-4:]}"


def resolve_gateway_credentials(user_doc: Dict[str, Any], preferred_provider: Optional[str] = None) -> Dict[str, Any]:
    """
    Resolve active payment gateway credentials:
      1. Agency's own encrypted gateway keys stored during onboarding/profile (if provided)
      2. Platform-level env vars (CASHFREE_APP_ID/CASHFREE_SECRET_KEY or PHONEPE_CLIENT_ID/PHONEPE_CLIENT_SECRET)
    """
    provider = (preferred_provider or user_doc.get("payment_gateway") or "cashfree").lower()
    env_mode = (user_doc.get("gateway_env") or os.environ.get("PAYMENT_GATEWAY_ENV") or "sandbox").lower()
    if env_mode not in ("sandbox", "production"):
        env_mode = "sandbox"

    agency_merchant_id = (user_doc.get("gateway_merchant_id") or "").strip()
    agency_secret = decrypt_secret(user_doc.get("gateway_secret_encrypted"))

    if provider == "cashfree":
        app_id = agency_merchant_id or os.environ.get("CASHFREE_APP_ID", "").strip()
        secret = agency_secret or os.environ.get("CASHFREE_SECRET_KEY", "").strip()
        cf_env = (os.environ.get("CASHFREE_ENV") or env_mode).lower()
        if agency_merchant_id and agency_secret:
            cf_env = env_mode
        return {
            "provider": "cashfree",
            "configured": bool(app_id and secret),
            "source": "agency" if (agency_merchant_id and agency_secret) else ("platform" if (app_id and secret) else "none"),
            "env": cf_env,
            "app_id": app_id,
            "secret_key": secret,
        }

    if provider == "phonepe":
        client_id = agency_merchant_id or os.environ.get("PHONEPE_CLIENT_ID", "").strip()
        client_secret = agency_secret or os.environ.get("PHONEPE_CLIENT_SECRET", "").strip()
        client_version = int(os.environ.get("PHONEPE_CLIENT_VERSION", "1") or "1")
        pp_env = (os.environ.get("PHONEPE_ENV") or env_mode).lower()
        if agency_merchant_id and agency_secret:
            pp_env = env_mode
        return {
            "provider": "phonepe",
            "configured": bool(client_id and client_secret),
            "source": "agency" if (agency_merchant_id and agency_secret) else ("platform" if (client_id and client_secret) else "none"),
            "env": pp_env,
            "client_id": client_id,
            "client_secret": client_secret,
            "client_version": client_version,
        }

    # Direct UPI intent mode (requires valid UPI VPA linked to mobile)
    upi_id = (user_doc.get("upi_id") or "").strip()
    return {
        "provider": "upi",
        "configured": validate_upi_id(upi_id),
        "source": "agency_upi",
        "env": "live",
        "upi_id": upi_id,
    }


def _cashfree_base(env_mode: str) -> str:
    return "https://api.cashfree.com/pg" if env_mode == "production" else "https://sandbox.cashfree.com/pg"


async def create_or_link_cashfree_vendor(
    creds: Dict[str, Any],
    user_doc: Dict[str, Any],
    phone_info: Dict[str, Any],
    upi_id: str,
) -> Dict[str, Any]:
    """
    Attempt Cashfree Easy Split Vendor registration using the agency's onboarding mobile + UPI VPA.
    Only invoked if Cashfree credentials are present and Easy Split is enabled.
    """
    if not creds.get("configured") or creds.get("provider") != "cashfree":
        return {"linked": False, "reason": "Cashfree credentials not configured"}

    vendor_id = f"yash_{user_doc['user_id'][:20]}"
    base_url = _cashfree_base(creds["env"])
    headers = {
        "Content-Type": "application/json",
        "x-client-id": creds["app_id"],
        "x-client-secret": creds["secret_key"],
        "x-api-version": "2023-08-01",
    }
    payload = {
        "vendor_id": vendor_id,
        "status": "ACTIVE",
        "name": (user_doc.get("organization") or user_doc.get("name") or "YASH Agency")[:100],
        "email": user_doc.get("email"),
        "phone": phone_info["digits10"],
        "verify_account": False,
        "dashboard_access": False,
        "schedule_option": 1,
        "upi": {
            "vpa": upi_id,
            "account_holder": (user_doc.get("organization") or user_doc.get("name") or "Agency")[:100],
        },
        "kyc_details": {
            "account_type": "Individual",
            "business_type": "Travel and Tourism",
        },
    }
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            res = await client.post(f"{base_url}/easy-split/vendors", json=payload, headers=headers)
            data = res.json() if res.content else {}
            if res.status_code in (200, 201):
                return {"linked": True, "vendor_id": vendor_id, "data": data}
            if res.status_code == 409:
                return {"linked": True, "vendor_id": vendor_id, "already_exists": True}
            return {"linked": False, "status_code": res.status_code, "reason": data.get("message", "Vendor sync skipped")}
    except Exception as exc:
        return {"linked": False, "reason": str(exc)}


async def create_cashfree_order(
    creds: Dict[str, Any],
    order_id: str,
    amount_inr: float,
    customer_id: str,
    customer_phone: str,
    customer_email: str,
    customer_name: str,
    return_url: str,
    note: str = "",
) -> Tuple[bool, Dict[str, Any]]:
    """Create a real Cashfree PG v3 Order and return payment_session_id."""
    phone_norm = normalize_mobile(customer_phone)
    if not phone_norm["valid"]:
        return False, {"detail": "Valid 10-digit customer/agency mobile number is required for Cashfree order"}

    base_url = _cashfree_base(creds["env"])
    headers = {
        "Content-Type": "application/json",
        "x-client-id": creds["app_id"],
        "x-client-secret": creds["secret_key"],
        "x-api-version": "2023-08-01",
    }
    payload = {
        "order_id": order_id,
        "order_amount": round(float(amount_inr), 2),
        "order_currency": "INR",
        "customer_details": {
            "customer_id": re.sub(r"[^a-zA-Z0-9_-]", "_", customer_id)[:45],
            "customer_phone": phone_norm["digits10"],
            "customer_email": customer_email or "voyager@yashhub.in",
            "customer_name": (customer_name or "YASH Voyager")[:80],
        },
        "order_meta": {
            "return_url": return_url,
        },
        "order_note": note[:200] if note else f"YASH Trip Settlement {order_id}",
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.post(f"{base_url}/orders", json=payload, headers=headers)
            data = res.json() if res.content else {}
            if res.status_code in (200, 201) and data.get("payment_session_id"):
                return True, data
            return False, {"detail": data.get("message", "Cashfree order creation failed"), "gateway_error": data, "status_code": res.status_code}
    except Exception as exc:
        return False, {"detail": f"Cashfree gateway unreachable: {exc}"}


async def verify_cashfree_order(creds: Dict[str, Any], order_id: str) -> Tuple[bool, Dict[str, Any]]:
    """Server-side verification against Cashfree PG v3 GET /pg/orders/{order_id}."""
    base_url = _cashfree_base(creds["env"])
    headers = {
        "x-client-id": creds["app_id"],
        "x-client-secret": creds["secret_key"],
        "x-api-version": "2023-08-01",
    }
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            res = await client.get(f"{base_url}/orders/{order_id}", headers=headers)
            data = res.json() if res.content else {}
            if res.status_code != 200:
                return False, {"detail": data.get("message", "Unable to fetch Cashfree order"), "gateway_error": data}

            payments_list = []
            try:
                p_res = await client.get(f"{base_url}/orders/{order_id}/payments", headers=headers)
                if p_res.status_code == 200:
                    payments_list = p_res.json() if isinstance(p_res.json(), list) else []
            except Exception:
                pass

            order_status = data.get("order_status", "")
            paid_tx = next((p for p in payments_list if p.get("payment_status") == "SUCCESS"), payments_list[0] if payments_list else {})
            return order_status == "PAID", {
                "order_status": order_status,
                "cf_order_id": data.get("cf_order_id"),
                "order_amount": data.get("order_amount"),
                "payment_id": str(paid_tx.get("cf_payment_id") or data.get("cf_order_id") or order_id),
                "bank_reference": paid_tx.get("bank_reference"),
                "payment_group": paid_tx.get("payment_group"),
                "raw": data,
            }
    except Exception as exc:
        return False, {"detail": f"Cashfree verification request failed: {exc}"}


def verify_cashfree_webhook_signature(timestamp: str, raw_body: bytes, signature: str, secret_key: str) -> bool:
    if not timestamp or not signature or not secret_key:
        return False
    signed_payload = timestamp.encode("utf-8") + raw_body
    computed = base64.b64encode(hmac.new(secret_key.encode("utf-8"), signed_payload, hashlib.sha256).digest()).decode("utf-8")
    return hmac.compare_digest(computed, signature)


# ============ PhonePe Standard Checkout v2 ============

_PHONEPE_TOKEN_CACHE: Dict[str, Tuple[float, str]] = {}


def _phonepe_urls(env_mode: str) -> Dict[str, str]:
    if env_mode == "production":
        return {
            "auth": "https://api.phonepe.com/apis/identity-manager/v1/oauth/token",
            "pg": "https://api.phonepe.com/apis/pg",
        }
    return {
        "auth": "https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token",
        "pg": "https://api-preprod.phonepe.com/apis/pg-sandbox",
    }


async def _get_phonepe_access_token(creds: Dict[str, Any]) -> Tuple[bool, str]:
    cache_key = f"{creds['env']}:{creds['client_id']}"
    cached = _PHONEPE_TOKEN_CACHE.get(cache_key)
    if cached and cached[0] > time.time() + 30:
        return True, cached[1]

    urls = _phonepe_urls(creds["env"])
    form_data = {
        "client_id": creds["client_id"],
        "client_secret": creds["client_secret"],
        "client_version": str(creds.get("client_version", 1)),
        "grant_type": "client_credentials",
    }
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            res = await client.post(
                urls["auth"],
                data=form_data,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
            data = res.json() if res.content else {}
            token = data.get("access_token")
            if res.status_code == 200 and token:
                expires_at = float(data.get("expires_at") or (time.time() + 900))
                _PHONEPE_TOKEN_CACHE[cache_key] = (expires_at, token)
                return True, token
            return False, data.get("message") or data.get("error_description") or f"PhonePe auth failed ({res.status_code})"
    except Exception as exc:
        return False, f"PhonePe OAuth unreachable: {exc}"


async def create_phonepe_order(
    creds: Dict[str, Any],
    order_id: str,
    amount_inr: float,
    redirect_url: str,
    mobile_number: str = "",
) -> Tuple[bool, Dict[str, Any]]:
    """Create a real PhonePe Standard Checkout v2 order and return checkout redirectUrl."""
    ok, token_or_err = await _get_phonepe_access_token(creds)
    if not ok:
        return False, {"detail": token_or_err}

    urls = _phonepe_urls(creds["env"])
    amount_paisa = max(100, int(round(float(amount_inr) * 100)))
    payload: Dict[str, Any] = {
        "merchantOrderId": order_id[:63],
        "amount": amount_paisa,
        "expireAfter": 1200,
        "paymentFlow": {
            "type": "PG_CHECKOUT",
            "message": f"Y.A.S.H Trip Settlement {order_id}",
            "merchantUrls": {"redirectUrl": redirect_url},
        },
    }
    phone_norm = normalize_mobile(mobile_number)
    if phone_norm["valid"]:
        payload["metaInfo"] = {"udf1": phone_norm["e164"]}

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"O-Bearer {token_or_err}",
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.post(f"{urls['pg']}/checkout/v2/pay", json=payload, headers=headers)
            data = res.json() if res.content else {}
            if res.status_code in (200, 201) and data.get("redirectUrl"):
                return True, data
            return False, {"detail": data.get("message", "PhonePe order creation failed"), "gateway_error": data, "status_code": res.status_code}
    except Exception as exc:
        return False, {"detail": f"PhonePe checkout call failed: {exc}"}


async def verify_phonepe_order(creds: Dict[str, Any], merchant_order_id: str) -> Tuple[bool, Dict[str, Any]]:
    """Verify PhonePe Standard Checkout v2 order status server-side."""
    ok, token_or_err = await _get_phonepe_access_token(creds)
    if not ok:
        return False, {"detail": token_or_err}

    urls = _phonepe_urls(creds["env"])
    headers = {"Authorization": f"O-Bearer {token_or_err}"}
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            res = await client.get(
                f"{urls['pg']}/checkout/v2/order/{merchant_order_id}/status",
                headers=headers,
            )
            data = res.json() if res.content else {}
            if res.status_code != 200:
                return False, {"detail": data.get("message", "PhonePe status check failed"), "gateway_error": data}
            state = data.get("state", "")
            details = data.get("paymentDetails") or []
            tx_id = (details[0].get("transactionId") if details else None) or data.get("orderId") or merchant_order_id
            return state == "COMPLETED", {
                "order_status": state,
                "payment_id": tx_id,
                "order_amount": round((data.get("amount", 0) or 0) / 100.0, 2),
                "raw": data,
            }
    except Exception as exc:
        return False, {"detail": f"PhonePe status error: {exc}"}


def build_upi_intent_uri(upi_id: str, payee_name: str, amount_inr: float, order_id: str, note: str) -> str:
    params = (
        f"pa={quote(upi_id.strip())}"
        f"&pn={quote((payee_name or 'YASH Agency')[:50])}"
        f"&tr={quote(order_id)}"
        f"&tn={quote((note or f'YASH {order_id}')[:80])}"
        f"&am={round(float(amount_inr), 2):.2f}"
        f"&cu=INR"
    )
    return f"upi://pay?{params}"
