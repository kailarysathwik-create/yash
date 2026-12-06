-- ============ Y.A.S.H SAFE SETUP & MIGRATION v3 ============
-- Safe to run in Supabase SQL Editor on BOTH a brand-new database AND an existing v2 database (zero data loss).

-- 0. CREATE TABLES IF THIS IS A BRAND-NEW DATABASE
CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    picture TEXT,
    organization TEXT,
    phone TEXT,
    website TEXT,
    upi_id TEXT,
    payment_gateway TEXT DEFAULT 'cashfree',
    gateway_env TEXT DEFAULT 'sandbox',
    gateway_merchant_id TEXT,
    gateway_secret_encrypted TEXT,
    cashfree_vendor_id TEXT,
    mobile_verified BOOLEAN DEFAULT FALSE,
    agency_charges_percentage DECIMAL DEFAULT 10.0,
    has_payment_setup BOOLEAN DEFAULT FALSE,
    is_master BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_sessions (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    session_token TEXT UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS trips (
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
    geo_context JSONB,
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

CREATE TABLE IF NOT EXISTS passengers (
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

CREATE TABLE IF NOT EXISTS payments (
    id BIGSERIAL PRIMARY KEY,
    trip_id TEXT NOT NULL,
    order_id TEXT UNIQUE,
    transaction_id TEXT UNIQUE,
    gateway_provider TEXT DEFAULT 'cashfree',
    gateway_payment_id TEXT,
    payment_session_id TEXT,
    primary_phone TEXT,
    secondary_phone TEXT,
    email TEXT,
    total_amount DECIMAL,
    agency_charge DECIMAL,
    currency TEXT DEFAULT 'INR',
    status TEXT DEFAULT 'pending',
    gateway_response JSONB,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (trip_id) REFERENCES trips(trip_id) ON DELETE CASCADE
);

-- 1. USERS TABLE EXTENSIONS (if upgrading existing table)
ALTER TABLE users ADD COLUMN IF NOT EXISTS payment_gateway TEXT DEFAULT 'cashfree';
ALTER TABLE users ADD COLUMN IF NOT EXISTS gateway_env TEXT DEFAULT 'sandbox';
ALTER TABLE users ADD COLUMN IF NOT EXISTS gateway_merchant_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS gateway_secret_encrypted TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS cashfree_vendor_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile_verified BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_master BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- 2. TRIPS TABLE EXTENSIONS
ALTER TABLE trips ADD COLUMN IF NOT EXISTS end_date DATE;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS budget DECIMAL;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS places_to_cover TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS preferences TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS selected_transport JSONB;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS selected_stays JSONB;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS geo_context JSONB;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS onward_pnr TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS return_pnr TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS stay_name TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS total_amount DECIMAL DEFAULT 0;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS transaction_id TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- 3. PASSENGERS TABLE EXTENSIONS
ALTER TABLE passengers ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE passengers ADD COLUMN IF NOT EXISTS email TEXT;

-- 4. PAYMENTS TABLE EXTENSIONS
ALTER TABLE payments ADD COLUMN IF NOT EXISTS order_id TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS gateway_provider TEXT DEFAULT 'cashfree';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS gateway_payment_id TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_session_id TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'INR';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS gateway_response JSONB;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

-- 5. INDEXES
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON user_sessions(session_token);
CREATE INDEX IF NOT EXISTS idx_trips_trip_id ON trips(trip_id);
CREATE INDEX IF NOT EXISTS idx_trips_user_id ON trips(user_id);
CREATE INDEX IF NOT EXISTS idx_passengers_trip_id ON passengers(trip_id);
CREATE INDEX IF NOT EXISTS idx_payments_trip_id ON payments(trip_id);
CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments(order_id);
