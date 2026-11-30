ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'requested';
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'awaiting_host_approval';
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'payment_pending';
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'in_progress';
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'rejected';
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'refund_pending';
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'refunded';
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'disputed';

ALTER TABLE chargers
  ADD COLUMN IF NOT EXISTS approval_required BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS minimum_booking_minutes INTEGER CHECK (minimum_booking_minutes IS NULL OR minimum_booking_minutes > 0),
  ADD COLUMN IF NOT EXISTS maximum_booking_minutes INTEGER CHECK (maximum_booking_minutes IS NULL OR maximum_booking_minutes >= minimum_booking_minutes),
  ADD COLUMN IF NOT EXISTS booking_lead_minutes INTEGER NOT NULL DEFAULT 0 CHECK (booking_lead_minutes >= 0),
  ADD COLUMN IF NOT EXISTS buffer_minutes INTEGER NOT NULL DEFAULT 0 CHECK (buffer_minutes >= 0),
  ADD COLUMN IF NOT EXISTS host_service_fee_percent NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (host_service_fee_percent BETWEEN 0 AND 100);

CREATE TABLE IF NOT EXISTS charger_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  charger_id UUID NOT NULL REFERENCES chargers (id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  UNIQUE (charger_id, day_of_week, starts_at, ends_at),
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS charger_availability_lookup_idx
  ON charger_availability (charger_id, day_of_week, starts_at);

CREATE TABLE IF NOT EXISTS charger_blocked_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  charger_id UUID NOT NULL REFERENCES chargers (id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS charger_blocked_periods_lookup_idx
  ON charger_blocked_periods (charger_id, starts_at, ends_at);

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'not_required',
  ADD COLUMN IF NOT EXISTS price_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_driver_idempotency_idx
  ON bookings (driver_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS booking_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  from_status booking_status,
  to_status booking_status NOT NULL,
  changed_by UUID REFERENCES users (id) ON DELETE SET NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS booking_status_history_lookup_idx
  ON booking_status_history (booking_id, created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  booking_id UUID REFERENCES bookings (id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_user_idx
  ON notifications (user_id, created_at DESC);
