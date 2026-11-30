-- Phase 3/4/5 foundation: driver vehicles, favourites, charging sessions,
-- reviews and reports. Additive only; no existing table is dropped or altered
-- destructively.

CREATE TABLE IF NOT EXISTS vehicles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    brand TEXT,
    model TEXT,
    variant TEXT,
    battery_kwh NUMERIC(6, 2) CHECK (battery_kwh IS NULL OR battery_kwh > 0),
    connector_types TEXT[] NOT NULL DEFAULT '{}',
    max_ac_power_kw NUMERIC(6, 2) CHECK (max_ac_power_kw IS NULL OR max_ac_power_kw >= 0),
    max_dc_power_kw NUMERIC(6, 2) CHECK (max_dc_power_kw IS NULL OR max_dc_power_kw >= 0),
    max_charging_rate_kw NUMERIC(6, 2) CHECK (max_charging_rate_kw IS NULL OR max_charging_rate_kw >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vehicles_user_idx ON vehicles (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS favourite_chargers (
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    charger_id UUID NOT NULL REFERENCES chargers (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, charger_id)
);

CREATE INDEX IF NOT EXISTS favourite_chargers_user_idx ON favourite_chargers (user_id);

-- Charging sessions are manual for now (no hardware integration). The schema is
-- ready for a future OCPP/smart-charger provider to populate the same columns.
CREATE TABLE IF NOT EXISTS charging_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES bookings (id) ON DELETE RESTRICT,
    charger_id UUID NOT NULL REFERENCES chargers (id) ON DELETE RESTRICT,
    driver_id UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'in_progress'
        CHECK (status IN ('in_progress', 'completed', 'cancelled')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at TIMESTAMPTZ,
    energy_kwh NUMERIC(8, 3) CHECK (energy_kwh IS NULL OR energy_kwh >= 0),
    final_cost_paise INTEGER CHECK (final_cost_paise IS NULL OR final_cost_paise >= 0),
    provider TEXT NOT NULL DEFAULT 'manual',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS charging_sessions_booking_idx ON charging_sessions (booking_id);
CREATE INDEX IF NOT EXISTS charging_sessions_driver_idx ON charging_sessions (driver_id, started_at DESC);

CREATE TABLE IF NOT EXISTS reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
    charger_id UUID NOT NULL REFERENCES chargers (id) ON DELETE RESTRICT,
    driver_id UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    host_id UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT,
    status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (booking_id)
);

CREATE INDEX IF NOT EXISTS reviews_charger_idx ON reviews (charger_id, status);
CREATE INDEX IF NOT EXISTS reviews_host_idx ON reviews (host_id, status);

CREATE TABLE IF NOT EXISTS reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    charger_id UUID REFERENCES chargers (id) ON DELETE SET NULL,
    booking_id UUID REFERENCES bookings (id) ON DELETE SET NULL,
    review_id UUID REFERENCES reviews (id) ON DELETE SET NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reports_status_idx ON reports (status, created_at DESC);