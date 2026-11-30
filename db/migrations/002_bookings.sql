DO $$ BEGIN
    CREATE TYPE booking_status AS ENUM ('confirmed', 'cancelled', 'completed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    charger_id UUID NOT NULL REFERENCES chargers (id) ON DELETE RESTRICT,
    driver_id UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    status booking_status NOT NULL DEFAULT 'confirmed',
    provider_payment_reference TEXT,
    payment_metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS bookings_driver_idx ON bookings (driver_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS bookings_charger_idx ON bookings (charger_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS bookings_overlap_idx ON bookings (charger_id, starts_at, ends_at)
WHERE (status = 'confirmed');
