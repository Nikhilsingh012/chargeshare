DO $$ BEGIN
    CREATE TYPE payment_status AS ENUM ('pending', 'verified', 'failed', 'refunded', 'partially_refunded');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE payout_status AS ENUM ('pending', 'eligible', 'processing', 'paid', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE refund_status AS ENUM ('pending', 'successful', 'failed', 'partially_successful');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Payment orders table
CREATE TABLE IF NOT EXISTS payment_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    provider VARCHAR(50) NOT NULL DEFAULT 'razorpay',
    provider_order_id VARCHAR(255),
    provider_payment_id VARCHAR(255),
    provider_signature VARCHAR(512),
    amount INTEGER NOT NULL,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    status payment_status NOT NULL DEFAULT 'pending',
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payment_orders_booking_id_idx ON payment_orders(booking_id);
CREATE INDEX IF NOT EXISTS payment_orders_user_id_idx ON payment_orders(user_id);
CREATE INDEX IF NOT EXISTS payment_orders_provider_order_idx ON payment_orders(provider_order_id) WHERE provider_order_id IS NOT NULL;

-- Refunds table
CREATE TABLE IF NOT EXISTS refunds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_order_id UUID NOT NULL REFERENCES payment_orders(id) ON DELETE CASCADE,
    booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    amount INTEGER NOT NULL,
    reason TEXT,
    refund_status refund_status NOT NULL DEFAULT 'pending',
    provider_refund_id VARCHAR(255),
    provider_signature VARCHAR(512),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS refunds_payment_order_id_idx ON refunds(payment_order_id);
CREATE INDEX IF NOT EXISTS refunds_booking_id_idx ON refunds(booking_id);
CREATE INDEX IF NOT EXISTS refunds_user_id_idx ON refunds(user_id);

-- Payouts table (host earnings)
CREATE TABLE IF NOT EXISTS payouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
    host_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    amount INTEGER NOT NULL,
    gross_amount INTEGER NOT NULL,
    platform_commission INTEGER NOT NULL DEFAULT 0,
    refund_amount INTEGER NOT NULL DEFAULT 0,
    net_amount INTEGER NOT NULL,
    payout_status payout_status NOT NULL DEFAULT 'pending',
    provider_payout_id VARCHAR(255),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payouts_booking_id_idx ON payouts(booking_id);
CREATE INDEX IF NOT EXISTS payouts_host_id_idx ON payouts(host_id);
CREATE INDEX IF NOT EXISTS payouts_status_idx ON payouts(payout_status);

-- Payment attempts / history table
CREATE TABLE IF NOT EXISTS payment_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_order_id UUID NOT NULL REFERENCES payment_orders(id) ON DELETE CASCADE,
    attempt_number INTEGER NOT NULL DEFAULT 1,
    status payment_status NOT NULL,
    error_message TEXT,
    provider_response JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payment_attempts_payment_order_id_idx ON payment_attempts(payment_order_id);

-- Audit log for administrative actions
CREATE TABLE IF NOT EXISTS admin_audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL, -- e.g., 'booking', 'charger', 'payment', 'refund', 'payout'
    target_id UUID,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_audit_log_admin_id_idx ON admin_audit_log(admin_user_id);
CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx ON admin_audit_log(created_at);
CREATE INDEX IF NOT EXISTS admin_audit_log_target_idx ON admin_audit_log(target_type, target_id);

-- Index on bookings for payment-related queries
CREATE INDEX IF NOT EXISTS bookings_payment_status_idx ON bookings(payment_status);

COMMENT ON TABLE payment_orders IS 'Payment orders from provider (Razorpay by default)';
COMMENT ON COLUMN payment_orders.amount IS 'Amount in paise (integer)';
COMMENT ON COLUMN payment_orders.currency IS 'Currency code (INR)';
COMMENT ON COLUMN payment_orders.status IS 'Payment order status: pending, verified, failed, refunded';
COMMENT ON TABLE refunds IS 'Refund records for payment orders';
COMMENT ON COLUMN refunds.amount IS 'Refund amount in paise';
COMMENT ON TABLE payouts IS 'Host payout records';
COMMENT ON COLUMN payouts.gross_amount IS 'Gross booking value before commissions';
COMMENT ON COLUMN payouts.net_amount IS 'Net payable to host after commissions and refunds';
COMMENT ON TABLE payment_attempts IS 'History of payment attempt outcomes';
COMMENT ON TABLE admin_audit_log IS 'Audit trail for all administrative actions';