-- Phase 6: platform settings (commission, etc.) as a single-row config table.
CREATE TABLE IF NOT EXISTS platform_settings (
    id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
    platform_commission_percent NUMERIC(5, 2) NOT NULL DEFAULT 0
        CHECK (platform_commission_percent BETWEEN 0 AND 100),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO platform_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;