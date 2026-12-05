"""
Real-Time Open Geo, Routing, Weather & Places Service
Uses live external APIs:
  - OpenStreetMap Nominatim (geocoding & city search)
  - OSRM (real road driving distance & duration)
  - Open-Meteo (real-time weather & multi-day forecast)
  - OpenStreetMap Overpass API (real hotels, resorts, landmarks)
"""
import math
import time
import logging
from typing import Any, Dict, List, Optional, Tuple
import httpx

logger = logging.getLogger("yash.geo")

NOMINATIM_HEADERS = {
    "User-Agent": "YASH-Travel-Orchestrator/3.0 (https://github.com/kailarysathwik-create/yash)",
    "Accept": "application/json",
}

# TTL cache: {key: (expires_at, data)}
_GEO_CACHE: Dict[str, Tuple[float, Any]] = {}

WMO_WEATHER_MAP = {
    0: "Clear Sky",
    1: "Mainly Clear",
    2: "Partly Cloudy",
    3: "Overcast",
    45: "Foggy",
    48: "Rime Fog",
    51: "Light Drizzle",
    53: "Moderate Drizzle",
    55: "Dense Drizzle",
    56: "Freezing Drizzle",
    57: "Heavy Freezing Drizzle",
    61: "Light Rain",
    63: "Moderate Rain",
    65: "Heavy Rain",
    66: "Freezing Rain",
    67: "Heavy Freezing Rain",
    71: "Light Snow",
    73: "Moderate Snow",
    75: "Heavy Snow",
    77: "Snow Grains",
    80: "Rain Showers",
    81: "Moderate Showers",
    82: "Violent Showers",
    85: "Snow Showers",
    86: "Heavy Snow Showers",
    95: "Thunderstorm",
    96: "Thunderstorm + Hail",
    99: "Severe Thunderstorm",
}


def _cache_get(key: str) -> Optional[Any]:
    entry = _GEO_CACHE.get(key)
    if entry and entry[0] > time.time():
        return entry[1]
    if entry:
        _GEO_CACHE.pop(key, None)
    return None


def _cache_set(key: str, value: Any, ttl_seconds: int = 1800) -> None:
    _GEO_CACHE[key] = (time.time() + ttl_seconds, value)


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 1)


async def geocode_place(query: str) -> Optional[Dict[str, Any]]:
    """Geocode a city/place using live OpenStreetMap Nominatim."""
    if not query or not query.strip():
        return None
    norm = query.strip().lower()
    cached = _cache_get(f"geocode:{norm}")
    if cached:
        return cached

    url = "https://nominatim.openstreetmap.org/search"
    params = {"q": query.strip(), "format": "jsonv2", "limit": 1, "addressdetails": 1}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            res = await client.get(url, params=params, headers=NOMINATIM_HEADERS)
            if res.status_code == 200:
                items = res.json()
                if items:
                    item = items[0]
                    result = {
                        "name": query.strip(),
                        "display_name": item.get("display_name", query.strip()),
                        "lat": float(item["lat"]),
                        "lon": float(item["lon"]),
                        "country": item.get("address", {}).get("country", ""),
                        "state": item.get("address", {}).get("state", ""),
                        "source": "nominatim_live",
                    }
                    _cache_set(f"geocode:{norm}", result, ttl_seconds=3600 * 6)
                    return result
    except Exception as exc:
        logger.warning(f"Nominatim geocode failed for '{query}': {exc}")
    return None


async def search_cities_live(query: str, limit: int = 7) -> List[Dict[str, Any]]:
    """Live city autocomplete via Nominatim."""
    if not query or len(query.strip()) < 2:
        return []
    norm = query.strip().lower()
    cached = _cache_get(f"city_search:{norm}:{limit}")
    if cached is not None:
        return cached

    url = "https://nominatim.openstreetmap.org/search"
    params = {
        "q": query.strip(),
        "format": "jsonv2",
        "limit": limit,
        "addressdetails": 1,
        "featureType": "city",
    }
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            res = await client.get(url, params=params, headers=NOMINATIM_HEADERS)
            if res.status_code != 200:
                return []
            items = res.json()
            results = []
            seen = set()
            for item in items:
                addr = item.get("address", {})
                city = (
                    addr.get("city")
                    or addr.get("town")
                    or addr.get("village")
                    or addr.get("state_district")
                    or item.get("name")
                    or query.strip()
                )
                state = addr.get("state", "")
                country = addr.get("country", "")
                key = f"{city.lower()}|{state.lower()}|{country.lower()}"
                if key in seen:
                    continue
                seen.add(key)
                results.append(
                    {
                        "city": city,
                        "state": state,
                        "country": country,
                        "display_name": item.get("display_name", city),
                        "lat": float(item["lat"]),
                        "lon": float(item["lon"]),
                    }
                )
            _cache_set(f"city_search:{norm}:{limit}", results, ttl_seconds=1800)
            return results
    except Exception as exc:
        logger.warning(f"City search failed for '{query}': {exc}")
        return []


async def get_osrm_route(
    origin_coords: Dict[str, float], dest_coords: Dict[str, float]
) -> Optional[Dict[str, Any]]:
    """Fetch real road driving distance and duration from OSRM public router."""
    if not origin_coords or not dest_coords:
        return None
    cache_key = f"osrm:{origin_coords['lat']:.3f},{origin_coords['lon']:.3f}->{dest_coords['lat']:.3f},{dest_coords['lon']:.3f}"
    cached = _cache_get(cache_key)
    if cached:
        return cached

    url = (
        f"https://router.project-osrm.org/route/v1/driving/"
        f"{origin_coords['lon']},{origin_coords['lat']};"
        f"{dest_coords['lon']},{dest_coords['lat']}"
    )
    params = {"overview": "false", "steps": "false"}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            res = await client.get(url, params=params)
            if res.status_code == 200:
                payload = res.json()
                routes = payload.get("routes", [])
                if routes:
                    route = routes[0]
                    distance_km = round(route.get("distance", 0) / 1000.0, 1)
                    duration_sec = float(route.get("duration", 0))
                    hours = int(duration_sec // 3600)
                    mins = int((duration_sec % 3600) // 60)
                    result = {
                        "distance_km": distance_km,
                        "duration_minutes": round(duration_sec / 60.0),
                        "duration_label": f"{hours}h {mins}m" if hours else f"{mins}m",
                        "air_distance_km": haversine_km(
                            origin_coords["lat"],
                            origin_coords["lon"],
                            dest_coords["lat"],
                            dest_coords["lon"],
                        ),
                        "source": "osrm_live",
                    }
                    _cache_set(cache_key, result, ttl_seconds=3600)
                    return result
    except Exception as exc:
        logger.warning(f"OSRM route failed: {exc}")

    # Still return real geodesic distance if road route unavailable (e.g. island/overseas)
    return {
        "distance_km": None,
        "duration_minutes": None,
        "duration_label": "Cross-sea / Air corridor",
        "air_distance_km": haversine_km(
            origin_coords["lat"],
            origin_coords["lon"],
            dest_coords["lat"],
            dest_coords["lon"],
        ),
        "source": "geodesic_live",
    }


async def get_live_weather(
    lat: float, lon: float, start_date: Optional[str] = None, num_days: int = 5
) -> Optional[Dict[str, Any]]:
    """Fetch real-time current weather and multi-day forecast from Open-Meteo."""
    url = "https://api.open-meteo.com/v1/forecast"
    forecast_days = max(1, min(14, int(num_days or 5)))
    params = {
        "latitude": lat,
        "longitude": lon,
        "current": "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
        "timezone": "auto",
        "forecast_days": forecast_days,
    }
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            res = await client.get(url, params=params)
            if res.status_code != 200:
                return None
            data = res.json()
            curr = data.get("current", {})
            daily = data.get("daily", {})
            w_code = int(curr.get("weather_code", 0) or 0)
            forecast = []
            dates = daily.get("time", [])
            for idx, d_str in enumerate(dates):
                d_code = int((daily.get("weather_code") or [0])[idx] or 0)
                forecast.append(
                    {
                        "date": d_str,
                        "condition": WMO_WEATHER_MAP.get(d_code, "Clear"),
                        "weather_code": d_code,
                        "temp_max_c": (daily.get("temperature_2m_max") or [None])[idx],
                        "temp_min_c": (daily.get("temperature_2m_min") or [None])[idx],
                        "precip_prob": (daily.get("precipitation_probability_max") or [0])[idx],
                    }
                )
            return {
                "temperature_c": curr.get("temperature_2m"),
                "feels_like_c": curr.get("apparent_temperature"),
                "humidity_pct": curr.get("relative_humidity_2m"),
                "wind_kmh": curr.get("wind_speed_10m"),
                "condition": WMO_WEATHER_MAP.get(w_code, "Clear"),
                "weather_code": w_code,
                "timezone": data.get("timezone", "Asia/Kolkata"),
                "forecast": forecast,
                "fetched_at": curr.get("time"),
                "source": "open_meteo_live",
            }
    except Exception as exc:
        logger.warning(f"Open-Meteo fetch failed: {exc}")
        return None


async def get_osm_real_stays(
    lat: float, lon: float, destination: str, num_days: int = 2, limit: int = 12
) -> List[Dict[str, Any]]:
    """Query OpenStreetMap Overpass & Nominatim for real hotels/resorts/guesthouses near destination."""
    cache_key = f"osm_stays:{lat:.2f},{lon:.2f}:{num_days}:{destination.lower()}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    stays: List[Dict[str, Any]] = []
    seen_names = set()

    # 1. Fast Nominatim structured POI lookup (very reliable & fast)
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            for q_prefix in ("hotel in", "resort in"):
                res = await client.get(
                    "https://nominatim.openstreetmap.org/search",
                    params={
                        "q": f"{q_prefix} {destination}",
                        "format": "jsonv2",
                        "limit": limit,
                        "addressdetails": 1,
                        "extratags": 1,
                    },
                    headers=NOMINATIM_HEADERS,
                )
                if res.status_code == 200:
                    for item in res.json():
                        name = (item.get("name") or "").strip()
                        if not name or name.lower() in seen_names:
                            continue
                        seen_names.add(name.lower())
                        extra = item.get("extratags") or {}
                        amenities = ["Hotel" if "hotel" in q_prefix else "Resort"]
                        if extra.get("internet_access") in ("wlan", "yes", "wifi"):
                            amenities.append("WiFi")
                        if extra.get("air_conditioning") == "yes":
                            amenities.append("AC")
                        if extra.get("swimming_pool") == "yes":
                            amenities.append("Pool")
                        if extra.get("restaurant") == "yes":
                            amenities.append("Restaurant")
                        stars_raw = extra.get("stars")
                        try:
                            rating = float(stars_raw) if stars_raw else None
                        except ValueError:
                            rating = None

                        stays.append(
                            {
                                "option_id": f"osm_stay_{item.get('osm_id') or len(stays)+1}",
                                "name": name,
                                "location": item.get("display_name") or destination,
                                "lat": float(item["lat"]) if item.get("lat") else lat,
                                "lon": float(item["lon"]) if item.get("lon") else lon,
                                "contact_phone": extra.get("phone") or extra.get("contact:phone") or None,
                                "contact_email": extra.get("email") or extra.get("contact:email") or None,
                                "website": extra.get("website") or extra.get("contact:website") or None,
                                "check_in_day": 1,
                                "check_out_day": max(2, int(num_days or 2)),
                                "price_per_night": None,
                                "rating": rating,
                                "amenities": amenities,
                                "source": "osm_overpass_live",
                                "price_note": "Live OpenStreetMap property — enter contracted nightly tariff",
                            }
                        )
                        if len(stays) >= limit:
                            break
                if len(stays) >= limit:
                    break
    except Exception as exc:
        logger.warning(f"Nominatim real stays fetch failed: {exc}")

    # 2. Supplement with Overpass nearby node query if needed
    if len(stays) < 4:
        overpass_query = f"""
        [out:json][timeout:8];
        node["tourism"~"^(hotel|resort|guest_house)$"](around:8000,{lat},{lon});
        out {limit};
        """
        try:
            async with httpx.AsyncClient(timeout=9.0) as client:
                res = await client.post(
                    "https://overpass-api.de/api/interpreter",
                    data={"data": overpass_query},
                    headers=NOMINATIM_HEADERS,
                )
                if res.status_code == 200:
                    for el in res.json().get("elements", []):
                        tags = el.get("tags", {})
                        name = (tags.get("name") or "").strip()
                        if not name or name.lower() in seen_names:
                            continue
                        seen_names.add(name.lower())
                        addr_parts = [tags.get("addr:street"), tags.get("addr:city") or destination]
                        address = ", ".join([p for p in addr_parts if p]) or destination
                        stays.append(
                            {
                                "option_id": f"osm_node_{el.get('id')}",
                                "name": name,
                                "location": address,
                                "lat": el.get("lat"),
                                "lon": el.get("lon"),
                                "contact_phone": tags.get("phone") or tags.get("contact:phone") or None,
                                "contact_email": tags.get("email") or tags.get("contact:email") or None,
                                "website": tags.get("website") or tags.get("contact:website") or None,
                                "check_in_day": 1,
                                "check_out_day": max(2, int(num_days or 2)),
                                "price_per_night": None,
                                "rating": None,
                                "amenities": [tags.get("tourism", "hotel").replace("_", " ").title()],
                                "source": "osm_overpass_live",
                            }
                        )
                        if len(stays) >= limit:
                            break
        except Exception as exc:
            logger.warning(f"Overpass stays supplement failed: {exc}")

    if stays:
        _cache_set(cache_key, stays, ttl_seconds=3600)
    return stays


async def get_osm_landmarks(lat: float, lon: float, limit: int = 12, destination: str = "") -> List[Dict[str, Any]]:
    """Query OpenStreetMap Overpass + Nominatim for real tourist attractions near destination."""
    cache_key = f"osm_poi:{lat:.2f},{lon:.2f}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    places: List[Dict[str, Any]] = []
    seen = set()

    overpass_query = f"""
    [out:json][timeout:8];
    (
      node["tourism"~"^(attraction|museum|viewpoint)$"](around:10000,{lat},{lon});
      node["historic"~"^(monument|fort|palace|temple|castle)$"](around:10000,{lat},{lon});
    );
    out {limit * 2};
    """
    try:
        async with httpx.AsyncClient(timeout=9.0) as client:
            res = await client.post(
                "https://overpass-api.de/api/interpreter",
                data={"data": overpass_query},
                headers=NOMINATIM_HEADERS,
            )
            if res.status_code == 200:
                for el in res.json().get("elements", []):
                    tags = el.get("tags", {})
                    name = (tags.get("name") or "").strip()
                    if not name or name.lower() in seen:
                        continue
                    seen.add(name.lower())
                    places.append(
                        {
                            "name": name,
                            "category": (tags.get("tourism") or tags.get("historic") or "landmark").replace("_", " ").title(),
                            "lat": el.get("lat"),
                            "lon": el.get("lon"),
                        }
                    )
                    if len(places) >= limit:
                        break
    except Exception as exc:
        logger.warning(f"Overpass landmarks failed: {exc}")

    if len(places) < 4 and destination:
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                res = await client.get(
                    "https://nominatim.openstreetmap.org/search",
                    params={"q": f"tourist attraction in {destination}", "format": "jsonv2", "limit": limit},
                    headers=NOMINATIM_HEADERS,
                )
                if res.status_code == 200:
                    for item in res.json():
                        name = (item.get("name") or "").strip()
                        if not name or name.lower() in seen:
                            continue
                        seen.add(name.lower())
                        places.append(
                            {
                                "name": name,
                                "category": (item.get("type") or "Attraction").replace("_", " ").title(),
                                "lat": float(item["lat"]) if item.get("lat") else None,
                                "lon": float(item["lon"]) if item.get("lon") else None,
                            }
                        )
                        if len(places) >= limit:
                            break
        except Exception:
            pass

    if places:
        _cache_set(cache_key, places, ttl_seconds=3600)
    return places


async def build_route_context(
    origin: str, destination: str, start_date: Optional[str] = None, num_days: int = 3
) -> Dict[str, Any]:
    """Assemble full real-time geospatial, route distance, weather, and landmark context."""
    origin_geo = await geocode_place(origin)
    dest_geo = await geocode_place(destination)

    route = None
    if origin_geo and dest_geo:
        route = await get_osrm_route(origin_geo, dest_geo)

    weather = None
    landmarks: List[Dict[str, Any]] = []
    if dest_geo:
        weather = await get_live_weather(
            dest_geo["lat"], dest_geo["lon"], start_date=start_date, num_days=num_days
        )
        landmarks = await get_osm_landmarks(dest_geo["lat"], dest_geo["lon"], limit=10, destination=destination)

    return {
        "origin": origin_geo,
        "destination": dest_geo,
        "route": route,
        "weather": weather,
        "landmarks": landmarks,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
