"""
Automated Verification Suite for Y.A.S.H v3 Real-Time APIs, Geo Stack, Payment Crypto, and Health Endpoints.
"""
import asyncio
import base64
import hashlib
import hmac
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import main as app_module
from services import geo_service, payment_service

client = TestClient(app_module.app)


def test_mobile_and_upi_validation():
    in_ok = payment_service.normalize_mobile("+91 98765-43210")
    assert in_ok["valid"] is True
    assert in_ok["digits10"] == "9876543210"
    assert in_ok["e164"] == "+919876543210"

    bad = payment_service.normalize_mobile("12345")
    assert bad["valid"] is False

    assert payment_service.validate_upi_id("9876543210@ybl") is True
    assert payment_service.validate_upi_id("agency@okaxis") is True
    assert payment_service.validate_upi_id("invalid-upi") is False


def test_fernet_encryption_roundtrip_and_masking():
    secret = "cfsk_ma_test_998877665544332211"
    encrypted = payment_service.encrypt_secret(secret)
    assert encrypted is not None and encrypted != secret
    assert payment_service.decrypt_secret(encrypted) == secret
    masked = payment_service.mask_key(secret)
    assert masked.startswith("cfs") and masked.endswith("2211")
    assert secret not in masked


def test_cashfree_webhook_hmac_verification():
    secret = "whsec_test_12345"
    ts = "1735000000"
    body = b'{"data":{"order":{"order_id":"YASH_001"}}}'
    sig = base64.b64encode(
        hmac.new(secret.encode("utf-8"), ts.encode("utf-8") + body, hashlib.sha256).digest()
    ).decode("utf-8")
    assert payment_service.verify_cashfree_webhook_signature(ts, body, sig, secret) is True
    assert payment_service.verify_cashfree_webhook_signature(ts, body, "bad_sig", secret) is False


def test_health_endpoints():
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert "v3" in body["version"]

    det = client.get("/api/health/detailed?probe=false")
    assert det.status_code == 200
    d_json = det.json()
    assert "system" in d_json
    assert "services" in d_json
    assert "payment_gateways" in d_json["services"]


def test_auth_protection_and_pnr_validation():
    res = client.get("/api/trips")
    assert res.status_code in (401, 503)

    bad_pnr = client.post("/api/fetch-pnr-status", json={"pnr": "123"})
    assert bad_pnr.status_code == 400


def test_realtime_geo_weather_osrm_apis():
    """Live external call to Nominatim + OSRM + Open-Meteo + Overpass."""
    ctx_res = client.get("/api/geo/route-context?origin=Delhi&destination=Jaipur&num_days=3")
    assert ctx_res.status_code == 200
    data = ctx_res.json()

    assert data["origin"] is not None
    assert data["destination"] is not None
    assert data["route"] is not None
    assert (data["route"].get("distance_km") or data["route"].get("air_distance_km")) > 100
    assert data["weather"] is not None
    assert data["weather"].get("temperature_c") is not None
    assert data["weather"].get("source") == "open_meteo_live"

    # Also verify live OSM real stays lookup returns real properties (non-empty for Jaipur)
    dest = data["destination"]
    stays = asyncio.run(geo_service.get_osm_real_stays(dest["lat"], dest["lon"], "Jaipur", num_days=3, limit=5))
    assert isinstance(stays, list)
    assert len(stays) > 0
    assert stays[0]["source"] == "osm_overpass_live"
    assert "Luxury Jaipur Regency" not in stays[0]["name"]


def test_deep_external_health_probe():
    res = client.get("/api/health/detailed?probe=true")
    assert res.status_code == 200
    body = res.json()
    assert body["probed_external"] is True
    geo = body["services"]["geo_routing"]
    assert geo["nominatim"]["reachable"] is True
    assert geo["osrm"]["reachable"] is True
    assert geo["open_meteo"]["reachable"] is True
    pg = body["services"]["payment_gateways"]
    assert pg["cashfree"]["network_probe"]["latency_ms"] is not None
    assert pg["phonepe"]["network_probe"]["latency_ms"] is not None
