# Y.A.S.H — Yatra And Stay Hub

> **Real-Time AI Travel Agency Orchestration Platform**  
> Built with **FastAPI**, **React**, **Supabase**, **Groq Llama 3.3**, **OpenStreetMap / OSRM / Open-Meteo**, and **Cashfree / PhonePe Payment Gateways** in a custom **Terra-Aero Glass-Neumorphism** interface.

---

## Project Concept

Travel agencies frequently stitch together fragmented spreadsheets, static PDFs, disconnected hotel/transport tabs, manual fare calculations, and ad-hoc payment links to manage a single customer trip.

**Y.A.S.H (Yatra And Stay Hub)** unifies the entire agency-to-traveler workflow into a single real-time orchestration pipeline:

1. **Agency Identity & Mobile-Linked Payment Onboarding**  
   Agencies authenticate via Google OAuth or Magic Link (Supabase Auth), register their brand identity, verify a 10-digit settlement mobile number, connect a mobile-linked UPI VPA, and configure their payment gateway rail (**Cashfree PG v3**, **PhonePe Standard Checkout v2**, or **Mobile-Linked UPI Intent**). Optional agency-owned gateway API credentials are encrypted at rest with **Fernet** (`cryptography`).

2. **Live Geospatial, Distance & Weather Grounding**  
   Every trip initializes real-time route context before planning begins:
   - **OpenStreetMap Nominatim**: Live global & Indian city geocoding and autocomplete.
   - **OSRM (`router.project-osrm.org`)**: Real driving road distances, travel durations, and distance-based cab fleet estimates.
   - **Open-Meteo (`api.open-meteo.com`)**: Real-time destination temperature, conditions, humidity, wind speed, and multi-day forecasts.
   - **Overpass / Nominatim POI Search**: Real nearby landmarks and verified accommodation directories.

3. **Multi-Modal Transit & Accommodation Synchronization**  
   - **Flights & Trains**: Live searches via RapidAPI (`sky-scrapper`, `irctc1`) paired with real-time **Indian Railways PNR Status** verification and manual confirmed-ticket entry so agencies are never blocked.
   - **Ground Cabs**: Live OSRM road distance tariff tiers, multi-cab fleet counts, and vehicle registration tracking.
   - **Stays**: Live Booking.com lookup with real-time OpenStreetMap property directory fallback and night-by-night stay allocation.

4. **Context-Aware Editable AI Itineraries**  
   Powered by **Groq (`llama-3.3-70b-versatile`)**, the planner synthesizes day-by-day schedules grounded in the trip's actual chosen transit, hotels, verified OSM landmarks, and live weather forecast—with full inline activity editing and one-click AI re-sync.

5. **Server-Verified Payment Gateway Settlement**  
   No client-side timeouts or mock confirmations. Checkout creates real backend orders (`POST /api/payments/create-order`), launches **Cashfree Checkout SDK v3** or **PhonePe Standard Checkout v2** (or signed **UPI Intent QR**), and completes trips **only** after server-to-server order verification (`POST /api/payments/verify`) or HMAC-SHA256 webhook confirmation.

6. **Branded Dual Blueprints & Instant Dispatch**  
   Generates downloadable high-resolution PNG travel manifests in two tailored formats—a **Customer Voyager Pass** and an **Agency Master Record**—plus direct **Email** (Resend / SMTP) and **WhatsApp** (`wa.me`) dispatch.

---

## Architecture Flow

```mermaid
flowchart LR
    A[Login / Google OAuth] --> B[Mobile + Payment Gateway Onboarding]
    B --> C[Agency Dashboard + Live PNR Check]
    C --> D[Create Trip + Live Geo/OSRM/Weather]
    D --> E[Step 1: Transit Selection]
    E --> F[Step 2: Stay Allocation]
    F --> G[Step 3: Weather-Grounded AI Itinerary]
    G --> H[Step 4-5: Traveler Roster & Optional Photo]
    H --> I[Step 6: Cashfree / PhonePe / UPI Verify]
    I --> J[Step 7: Voyager & Agency PNG Blueprints]
```

---

## Design System: Terra-Aero Glass-Neumorphism

Crafted specifically for Y.A.S.H, the UI pairs tactile warm limestone surfaces (`#F7F5F0` / `#EFECE4`) with deep forest charcoal typography (`#1C2B23`), terracotta primary actions (`#D96C4A`), and glacial sage refractive glass overlays (`#7BA4A8`):

- **Tactile Clay & Recessed Wells**: `.neu-clay` extruded cards paired with `.neu-inset` sculpted input wells.
- **Perforated Boarding-Pass Cards**: Custom `.boarding-pass` containers with circular notched `.boarding-divider` seams and rotated `.stamp-seal` authorization badges.
- **Custom Motion & Telemetry**: `RouteArcBanner` animated SVG trajectory arcs, `HorizonStepper` morphing `layoutId` progression pills, and topographic contour ambient canvases (`Particles.js`).

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, React Router v6, Tailwind CSS, Framer Motion, Radix/Shadcn UI, Recharts, `html-to-image`, `qrcode`, Cashfree JS SDK v3 |
| **Backend** | Python 3.12+, FastAPI, Uvicorn, Pydantic v2, `httpx`, `cryptography` (Fernet), `psutil` |
| **Database & Auth** | Supabase (PostgreSQL + Auth / Google OAuth + Magic Link) |
| **AI & Real-Time APIs** | Groq (`llama-3.3-70b-versatile`), OpenStreetMap Nominatim & Overpass, OSRM, Open-Meteo, RapidAPI (Flights, IRCTC Trains, PNR, Booking.com) |
| **Payments** | Cashfree Payment Gateway v3, PhonePe Standard Checkout v2, Mobile-Linked UPI Intent |

---

## Repository Structure

```text
.
├── backend/
│   ├── main.py                     # FastAPI application & REST/SSE routes
│   ├── requirements.txt            # Python dependencies
│   ├── .env.example                # Backend environment template (no secrets)
│   ├── services/
│   │   ├── geo_service.py          # Nominatim, OSRM, Open-Meteo & Overpass live clients
│   │   ├── payment_service.py      # Cashfree v3, PhonePe v2, UPI & Fernet crypto helpers
│   │   └── health_service.py       # Real-time probes & SSE telemetry stream
│   └── tests/
│       └── test_realtime_flows.py  # Automated API, crypto & live geo verification suite
├── frontend/
│   ├── public/index.html           # Fonts & Cashfree v3 Checkout JS SDK
│   ├── .env.example                # Frontend environment template (no secrets)
│   └── src/
│       ├── api/tripAPI.js          # Axios client + resilient Bearer/cookie session store
│       ├── components/             # TerraElements, RealTransportSearch, RealStaySearch, PaymentGateway, Taskbar
│       ├── context/UIContext.js    # Auth & UI state provider
│       └── pages/                  # Login, AuthCallback, Onboarding, Dashboard, TripPlanner, History, Profile, Health
├── supabase_schema.sql             # Clean relational schema for fresh Supabase setup
├── supabase_migration_v3.sql       # Non-destructive column migration for existing databases
└── design_guidelines.json          # Terra-Aero color, typography & layout specification
```

---

## Local Setup & Deployment

### 1. Database Setup (Supabase)
1. Create a Supabase project and open the **SQL Editor**.
2. For a fresh database, execute [`supabase_schema.sql`](supabase_schema.sql).  
   For an existing deployment, execute [`supabase_migration_v3.sql`](supabase_migration_v3.sql).
3. Enable **Google OAuth** and/or **Email OTP** in Supabase Auth and add `http://localhost:3000/auth/callback` (and your production URL) to **Redirect URLs**.

### 2. Backend Setup (FastAPI)
```bash
cd backend
cp .env.example .env
# Populate SUPABASE_URL, SUPABASE_SERVICE_KEY, GROQ_API_KEY, and optional RAPIDAPI / Payment keys

pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

### 3. Frontend Setup (React)
```bash
cd frontend
cp .env.example .env
# Set REACT_APP_BACKEND_URL=http://localhost:8000 and your public Supabase URL + Anon Key

npm install
npm start
```

### 4. Automated Verification
```bash
# Backend real-time API, crypto, and live geo/weather/OSRM tests
pytest backend/tests/test_realtime_flows.py -v

# Frontend production build
cd frontend && npm run build
```

---

## Hidden Diagnostics Endpoint

A standalone, direct-URL diagnostics page (`/health`) streams live backend uptime, process CPU/memory, database RTT, and on-demand external API latency probes via Server-Sent Events (`/api/health/stream`) and `/api/health/detailed`. It is intentionally omitted from all UI navigation menus and accessible strictly via direct URL entry.

---

## Security & Public Repository Hygiene

- **No committed secrets**: All `.env` files are excluded via `.gitignore`. Only sanitized `.env.example` templates are tracked.
- **Credential encryption**: Agency-supplied Cashfree/PhonePe API secrets are encrypted server-side using `cryptography.fernet` and never returned in API responses.
- **Server-side verification**: Payments are confirmed exclusively via backend gateway status queries and HMAC-SHA256 webhook signature checks.
