-- ============ Y.A.S.H RELATIONAL SCHEMA (v3 - REALTIME & PAYMENT GATEWAY READY) ============
-- RUN THIS IN SUPABASE SQL EDITOR FOR A FRESH SETUP
-- OR RUN supabase_migration_v3.sql TO MIGRATE EXISTING TABLES WITHOUT DATA LOSS

DROP TABLE IF EXISTS payments CASCADE;
DROP TABLE IF EXISTS passengers CASCADE;
DROP TABLE IF EXISTS user_sessions CASCADE;
DROP TABLE IF EXISTS trips CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- 1. USERS / AGENCIES TABLE
CREATE TABLE users (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    picture TEXT,
    organization TEXT,
    phone TEXT,
    website TEXT,
    upi_id TEXT,
    payment_gateway TEXT DEFAULT 'cashfree',        -- 'cashfree' | 'phonepe' | 'upi'
    gateway_env TEXT DEFAULT 'sandbox',             -- 'sandbox' | 'production'
    gateway_merchant_id TEXT,                       -- Cashfree App ID or PhonePe Client/Merchant ID
    gateway_secret_encrypted TEXT,                  -- Fernet-encrypted Cashfree Secret / PhonePe Client Secret
    cashfree_vendor_id TEXT,                        -- Cashfree Easy Split vendor ID linked via mobile
    mobile_verified BOOLEAN DEFAULT FALSE,
    agency_charges_percentage DECIMAL DEFAULT 10.0,
    has_payment_setup BOOLEAN DEFAULT FALSE,
    is_master BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. USER SESSIONS TABLE
CREATE TABLE user_sessions (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    session_token TEXT UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- 3. TRIPS TABLE
CREATE TABLE trips (
    id BIGSERIAL PRIMARY KEY,
    trip_id TEXT UNIQUE NOT NULL,
    user_id TEXT NOT NULL,
    from_location TEXT,
    destination TEXT,
    start_date DATE,
    end_date DATE,
    num_days INTEGER,
    num_people INTEGER,
    budget DECIMAL,
    transport_mode TEXT,
    places_to_cover TEXT,
    preferences TEXT,
    status TEXT DEFAULT 'draft',
    itinerary JSONB,
    transport_options JSONB,
    selected_transport_id TEXT,
    selected_transport JSONB,
    stay_options JSONB,
    selected_stay_ids TEXT[],
    selected_stays JSONB,
    geo_context JSONB,                              -- Real-time OSRM route, Open-Meteo forecast & OSM landmarks
    onward_pnr TEXT,
    return_pnr TEXT,
    stay_name TEXT,
    contact_phone TEXT,
    contact_email TEXT,
    secondary_phone TEXT,
    agency_charge DECIMAL DEFAULT 0,
    num_cabs INTEGER DEFAULT 1,
    number_plate TEXT,
    total_amount DECIMAL DEFAULT 0,
    transaction_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- 4. PASSENGERS TABLE
CREATE TABLE passengers (
    id BIGSERIAL PRIMARY KEY,
    trip_id TEXT NOT NULL,
    name TEXT NOT NULL,
    age INTEGER,
    gender TEXT,
    proof TEXT,
    phone TEXT,
    email TEXT,
    is_primary BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (trip_id) REFERENCES trips(trip_id) ON DELETE CASCADE
);

-- 5. PAYMENTS TABLE
CREATE TABLE payments (
    id BIGSERIAL PRIMARY KEY,
    trip_id TEXT NOT NULL,
    order_id TEXT UNIQUE,
    transaction_id TEXT UNIQUE,
    gateway_provider TEXT DEFAULT 'cashfree',       -- 'cashfree' | 'phonepe' | 'upi'
    gateway_payment_id TEXT,
    payment_session_id TEXT,
    primary_phone TEXT,
    secondary_phone TEXT,
    email TEXT,
    total_amount DECIMAL,
    agency_charge DECIMAL,
    currency TEXT DEFAULT 'INR',
    status TEXT DEFAULT 'pending',                  -- pending, completed, failed
    gateway_response JSONB,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (trip_id) REFERENCES trips(trip_id) ON DELETE CASCADE
);

-- 6. PERFORMANCE INDEXES
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_phone ON users(phone);
CREATE INDEX idx_sessions_token ON user_sessions(session_token);
CREATE INDEX idx_trips_trip_id ON trips(trip_id);
CREATE INDEX idx_trips_user_id ON trips(user_id);
CREATE INDEX idx_passengers_trip_id ON passengers(trip_id);
CREATE INDEX idx_payments_trip_id ON payments(trip_id);
CREATE INDEX idx_payments_order_id ON payments(order_id);
