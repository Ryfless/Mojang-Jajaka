-- Migrasi Modul 1: Penyempurnaan Auth, Sesi, & RBAC Middleware (idempotent, aman dijalankan ulang).
-- Melengkapi tabel password_reset_otps serta membuat user_sessions yang diakses auth.service.js & auth.middleware.js.

ALTER TABLE password_reset_otps
  ADD COLUMN IF NOT EXISTS reset_token_hash VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ NULL;

CREATE TABLE IF NOT EXISTS user_sessions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role             VARCHAR(20) NOT NULL CHECK (role IN ('participant', 'committee')),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at       TIMESTAMPTZ NOT NULL,
  revoked_at       TIMESTAMPTZ NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id);

-- RLS aktif tanpa policy: akses lewat anon/authenticated Supabase tertutup, backend memakai role postgres.
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
