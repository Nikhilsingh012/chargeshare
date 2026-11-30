-- Fix: the admin approve flow sets approved_at, but the column was never created.
ALTER TABLE chargers ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;