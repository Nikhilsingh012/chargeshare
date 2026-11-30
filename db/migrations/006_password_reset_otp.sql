-- One-time password-reset OTP codes (hashed at rest, single-use, short-lived).
CREATE TABLE IF NOT EXISTS password_reset_otp (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    email TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    attempts SMALLINT NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS password_reset_otp_email_idx
    ON password_reset_otp (email, used_at, created_at DESC);
