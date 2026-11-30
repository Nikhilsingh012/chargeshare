-- Phase 4: booking check-in (PIN/QR) and charging session support.
-- Additive only.

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS check_in_pin TEXT,
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ;

-- A confirmed booking may be checked into once; the pin is single-use in practice
-- because check-in is rejected once checked_in_at is set.
CREATE UNIQUE INDEX IF NOT EXISTS bookings_check_in_pin_idx
  ON bookings (check_in_pin)
  WHERE check_in_pin IS NOT NULL;