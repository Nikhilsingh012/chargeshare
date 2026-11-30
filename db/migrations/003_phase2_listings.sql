ALTER TABLE chargers
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'private',
  ADD COLUMN IF NOT EXISTS charging_type TEXT NOT NULL DEFAULT 'AC',
  ADD COLUMN IF NOT EXISTS pricing_model TEXT NOT NULL DEFAULT 'per_kwh',
  ADD COLUMN IF NOT EXISTS vehicle_compatibility TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS approximate_latitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS approximate_longitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS exact_address TEXT,
  ADD COLUMN IF NOT EXISTS operating_hours JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS access_instructions TEXT,
  ADD COLUMN IF NOT EXISTS availability_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE chargers
  DROP CONSTRAINT IF EXISTS chargers_category_check,
  DROP CONSTRAINT IF EXISTS chargers_charging_type_check,
  DROP CONSTRAINT IF EXISTS chargers_pricing_model_check;

ALTER TABLE chargers
  ADD CONSTRAINT chargers_category_check CHECK (category IN ('private', 'commercial')),
  ADD CONSTRAINT chargers_charging_type_check CHECK (charging_type IN ('AC', 'DC')),
  ADD CONSTRAINT chargers_pricing_model_check CHECK (pricing_model IN ('per_kwh', 'per_hour', 'fixed', 'free'));

CREATE INDEX IF NOT EXISTS chargers_filter_idx ON chargers (status, connector_type, power_kw, price_per_kwh_paise);

CREATE TABLE IF NOT EXISTS charger_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  charger_id UUID NOT NULL REFERENCES chargers (id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  caption TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS charger_photos_charger_idx ON charger_photos (charger_id, sort_order);

CREATE TABLE IF NOT EXISTS charger_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  charger_id UUID NOT NULL REFERENCES chargers (id) ON DELETE CASCADE,
  reviewer_id UUID REFERENCES users (id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('unverified', 'pending', 'verified', 'rejected')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS charger_verifications_charger_idx ON charger_verifications (charger_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public_stations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL,
  provider_station_id TEXT NOT NULL,
  name TEXT NOT NULL,
  latitude NUMERIC(9, 6) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude NUMERIC(9, 6) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  raw_status TEXT,
  source_url TEXT,
  fetched_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_station_id)
);

CREATE INDEX IF NOT EXISTS public_stations_location_idx ON public_stations (latitude, longitude);
