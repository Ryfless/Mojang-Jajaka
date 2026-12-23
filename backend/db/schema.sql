-- Skema lengkap database MOKA (PostgreSQL / Supabase) untuk Modul 1–8.
-- Idempotent (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS / ON CONFLICT DO NOTHING) — aman dijalankan ulang 1x.
-- Dipakai oleh: seluruh service di src/services/* dan src/middlewares/auth.middleware.js melalui src/config/db.js.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. AUTENTIKASI, VERIFIKASI, OTP, & SESI (Modul 1)

CREATE TABLE IF NOT EXISTS users (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                       VARCHAR(150) NOT NULL,
  email                      VARCHAR(254) NOT NULL UNIQUE,
  password_hash              TEXT NOT NULL,
  role                       VARCHAR(20) NOT NULL DEFAULT 'participant' CHECK (role IN ('participant', 'committee')),
  email_verified_at          TIMESTAMPTZ NULL,
  selection_result_viewed_at TIMESTAMPTZ NULL,
  anonymized_at              TIMESTAMPTZ NULL,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Sinkronisasi kolom tambahan bagi DB Supabase yang tabel users-nya sudah dibuat lebih dulu.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS selection_result_viewed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ NULL;

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(255) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_evt_user_id ON email_verification_tokens(user_id);

CREATE TABLE IF NOT EXISTS password_reset_otps (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  otp_hash         VARCHAR(255) NOT NULL,
  reset_token_hash VARCHAR(255) NULL,
  attempts         INT NOT NULL DEFAULT 0,
  locked_until     TIMESTAMPTZ NULL,
  expires_at       TIMESTAMPTZ NOT NULL,
  verified_at      TIMESTAMPTZ NULL,
  used_at          TIMESTAMPTZ NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Sinkronisasi kolom tambahan bagi DB Supabase yang tabel password_reset_otps-nya sudah dibuat lebih dulu.
ALTER TABLE password_reset_otps
  ADD COLUMN IF NOT EXISTS reset_token_hash VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ NULL;
CREATE INDEX IF NOT EXISTS idx_pro_user_id ON password_reset_otps(user_id);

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

-- 2. PENDAFTARAN, DOKUMEN, & FOTO PROFIL (Modul 3–5)

CREATE TABLE IF NOT EXISTS applications (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id               UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  full_name              VARCHAR(150) NULL,
  phone                  VARCHAR(40) NULL,
  category               VARCHAR(20) NULL CHECK (category IN ('Mojang', 'Jajaka')),
  birth_date             DATE NULL,
  height                 INT NULL CHECK (height IS NULL OR (height >= 1 AND height <= 300)),
  weight                 NUMERIC(5,1) NULL CHECK (weight IS NULL OR (weight >= 25 AND weight <= 250)),
  education              VARCHAR(200) NULL,
  district               VARCHAR(150) NULL,
  address                TEXT NULL,
  eligibility            BOOLEAN NOT NULL DEFAULT FALSE,
  status                 VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending', 'accepted', 'rejected')),
  locked_status          BOOLEAN NOT NULL DEFAULT FALSE,
  review_note            TEXT NULL,
  requirements_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  decided_by             UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  decided_by_name        VARCHAR(150) NULL,
  decided_at             TIMESTAMPTZ NULL,
  submitted_at           TIMESTAMPTZ NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);
CREATE INDEX IF NOT EXISTS idx_applications_category ON applications(category);
CREATE INDEX IF NOT EXISTS idx_applications_district ON applications(district);

CREATE TABLE IF NOT EXISTS documents (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id                  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id            UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  kind                      VARCHAR(40) NOT NULL CHECK (kind IN ('portrait', 'fullBody', 'closeUp', 'identity', 'cv', 'certificate')),
  original_name             VARCHAR(255) NOT NULL,
  filename                  VARCHAR(255) NOT NULL,
  storage_bucket            VARCHAR(100) NOT NULL DEFAULT 'moka-documents',
  storage_path              TEXT NULL,
  mime_type                 VARCHAR(120) NOT NULL,
  filesize                  BIGINT NOT NULL CHECK (filesize > 0),
  review_status             VARCHAR(20) NOT NULL DEFAULT 'uploaded' CHECK (review_status IN ('uploaded', 'received')),
  physical_verified         BOOLEAN NOT NULL DEFAULT FALSE,
  physical_verified_by_name VARCHAR(150) NULL,
  physical_verified_at      TIMESTAMPTZ NULL,
  review_note               TEXT NULL,
  previous_version_id       UUID NULL REFERENCES documents(id) ON DELETE SET NULL,
  revision_number           INT NOT NULL DEFAULT 1,
  reviewed_by               UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by_name          VARCHAR(150) NULL,
  reviewed_at               TIMESTAMPTZ NULL,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_documents_owner_kind ON documents(owner_id, kind, revision_number DESC);
CREATE INDEX IF NOT EXISTS idx_documents_application_id ON documents(application_id);

CREATE TABLE IF NOT EXISTS profile_photos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  storage_bucket VARCHAR(100) NOT NULL DEFAULT 'moka-documents',
  storage_path   TEXT NULL,
  url            TEXT NOT NULL,
  filename       VARCHAR(255) NULL,
  mime_type      VARCHAR(120) NULL,
  filesize       BIGINT NULL CHECK (filesize IS NULL OR filesize > 0),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. CMS PANITIA, JADWAL, AUDIT LOG, & PENGATURAN (Modul 6–8)

CREATE TABLE IF NOT EXISTS interviews (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id   UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  date             TIMESTAMPTZ NOT NULL,
  location         VARCHAR(500) NOT NULL,
  session_label    VARCHAR(150) NULL,
  link             TEXT NULL,
  note             TEXT NULL,
  attendance_rules TEXT NULL,
  status           VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')),
  created_by       UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_interviews_status_date ON interviews(status, date);

CREATE TABLE IF NOT EXISTS review_history (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id        UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  actor_name      VARCHAR(150) NULL,
  action          VARCHAR(40) NOT NULL CHECK (action IN ('document-upload', 'document-review', 'physical-document-verify', 'administrative-decision')),
  document_id     UUID NULL REFERENCES documents(id) ON DELETE SET NULL,
  application_id  UUID NULL REFERENCES applications(id) ON DELETE SET NULL,
  document_kind   VARCHAR(40) NULL,
  revision_number INT NULL,
  result          VARCHAR(40) NULL,
  note            TEXT NULL,
  filename        VARCHAR(255) NULL,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_review_history_owner_id ON review_history(owner_id);
CREATE INDEX IF NOT EXISTS idx_review_history_recorded_at ON review_history(recorded_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  id                          VARCHAR(50) PRIMARY KEY DEFAULT 'moka-default',
  registration_note           TEXT NULL,
  parent_permission_template  TEXT NULL,
  registration_form_template  TEXT NULL,
  cv_template                 TEXT NULL,
  registration_deadline       TIMESTAMPTZ NULL,
  selection_release_at        TIMESTAMPTZ NULL,
  upload_note                 TEXT NULL,
  physical_note               TEXT NULL,
  whatsapp_group_url          TEXT NULL,
  interview_requirements_note TEXT NULL,
  contact_person_name         VARCHAR(150) NULL,
  contact_person_info         TEXT NULL,
  event_year                  VARCHAR(16) NOT NULL DEFAULT '2026',
  theme                       JSONB NOT NULL DEFAULT '{"presetId":"burgundy-sunda","brand":"#810b38","cocoa":"#541a1a","canvas":"#f1e2d1","paper":"#fbf6f0","accent":"#dcc3aa","logoUrl":"/images/logo-moka.png","coverUrl":"/images/Cover.png","eventYear":"2026"}'::jsonb,
  announcements_published_at  TIMESTAMPTZ NULL,
  updated_by                  UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS timelines (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title        VARCHAR(200) NOT NULL,
  description  TEXT NULL,
  start_date   TIMESTAMPTZ NULL,
  end_date     TIMESTAMPTZ NULL,
  sort_order   INT NOT NULL DEFAULT 0,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_by   UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_timelines_published_order ON timelines(is_published, sort_order);

CREATE TABLE IF NOT EXISTS ats_summaries (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id  UUID NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
  owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  summary_text    TEXT NOT NULL,
  highlights      JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_simulation   BOOLEAN NOT NULL DEFAULT TRUE,
  disclaimer      VARCHAR(200) NOT NULL DEFAULT 'Alat Bantu Peninjauan — Bukan Keputusan Resmi',
  generated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS faq_items (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question      VARCHAR(300) NOT NULL,
  keywords      TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  answer        TEXT NOT NULL,
  is_suggestion BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order    INT NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. ROW LEVEL SECURITY (RLS) UNTUK SELURUH 13 TABEL
-- RLS aktif tanpa policy publik: akses via Supabase anon/authenticated API tertutup,
-- backend terhubung langsung sebagai role postgres (pemilik tabel).
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_verification_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE interviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE timelines ENABLE ROW LEVEL SECURITY;
ALTER TABLE ats_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE faq_items ENABLE ROW LEVEL SECURITY;

-- 5. SEED AWAL IDEMPOTENT (SETTINGS, TIMELINES, FAQ)

INSERT INTO settings (
  id,
  registration_note,
  parent_permission_template,
  registration_form_template,
  cv_template,
  upload_note,
  physical_note,
  contact_person_name,
  contact_person_info,
  event_year,
  theme
)
VALUES (
  'moka-default',
  'Pendaftaran Mojang Jajaka Kabupaten Bogor periode berjalan. Pastikan seluruh data dan 5 dokumen wajib telah lengkap sebelum menekan Kirim.',
  '/templates/surat-izin-orang-tua-dummy.pdf',
  '/templates/formulir-pendaftaran-dummy.pdf',
  '/templates/template-cv-dummy.pdf',
  'Unggah berkas format PDF, JPG, PNG, atau WebP maksimal 5 MB per berkas.',
  'Siapkan berkas fisik dalam map merah untuk Mojang dan map biru untuk Jajaka.',
  'Sekretariat Panitia MOKA Kabupaten Bogor',
  'Silakan gunakan MOKA Assistant terlebih dahulu untuk pertanyaan umum. Jika memerlukan bantuan lanjutan, hubungi kanal resmi panitia.',
  '2026',
  '{"presetId":"burgundy-sunda","brand":"#810b38","cocoa":"#541a1a","canvas":"#f1e2d1","paper":"#fbf6f0","accent":"#dcc3aa","logoUrl":"/images/logo-moka.png","coverUrl":"/images/Cover.png","eventYear":"2026"}'::jsonb
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO timelines (title, description, sort_order, is_published)
SELECT * FROM (VALUES
  ('Pendaftaran & Unggah Dokumen', 'Peserta melengkapi wizard 3 langkah (formulir, unggah 5 dokumen wajib, pratinjau & kirim).', 1, TRUE),
  ('Verifikasi Administrasi Panitia', 'Panitia memeriksa berkas digital & fisik serta menetapkan keputusan administrasi.', 2, TRUE),
  ('Pengumuman Hasil Seleksi', 'Peserta melihat hasil seleksi setelah waktu pembukaan hasil resmi tiba (WIB).', 3, TRUE),
  ('Wawancara / Interview', 'Peserta lolos administrasi mengikuti jadwal interview yang dipublikasikan panitia.', 4, TRUE)
) AS seed(title, description, sort_order, is_published)
WHERE NOT EXISTS (SELECT 1 FROM timelines);

INSERT INTO faq_items (question, keywords, answer, is_suggestion, sort_order, is_active)
SELECT * FROM (VALUES
  (
    'Dokumen apa yang perlu disiapkan?',
    ARRAY['dokumen', 'berkas', 'unggah', 'upload', 'siapkan'],
    'Unggah lima dokumen wajib: pas foto 4x6 berlatar putih, foto full body 4R, foto close-up 4R, bukti domisili KTP/KK/surat domisili, serta CV. Sertifikat prestasi bersifat opsional.',
    TRUE, 1, TRUE
  ),
  (
    'Di mana mengunduh template CV & berkas?',
    ARRAY['template', 'cv', 'unduh', 'surat izin', 'formulir'],
    'Surat Izin Orang Tua dan Formulir Pendaftaran hanya perlu diunduh untuk referensi, sedangkan Template CV diunduh lalu diunggah kembali setelah diisi pada langkah 02 Upload Dokumen.',
    TRUE, 2, TRUE
  ),
  (
    'Bisakah berkas diubah setelah dikirim?',
    ARRAY['ubah', 'revisi', 'edit', 'setelah dikirim', 'submit'],
    'Tidak dapat diubah melalui sistem setelah pendaftaran dikirim. Pastikan seluruh data dan berkas sudah final sebelum menekan Kirim.',
    TRUE, 3, TRUE
  ),
  (
    'Di mana melihat jadwal interview?',
    ARRAY['interview', 'wawancara', 'jadwal', 'lokasi'],
    'Jadwal interview terlihat oleh peserta berstatus Lolos administrasi setelah waktu pembukaan hasil seleksi tiba dan jadwal dipublikasikan oleh panitia.',
    TRUE, 4, TRUE
  ),
  (
    'Apa saja syarat usia, tinggi, dan berat badan?',
    ARRAY['usia', 'umur', 'tinggi', 'berat', 'syarat', 'kategori'],
    'Peserta berusia 17-24 tahun, berdomisili di Kabupaten Bogor, dan belum menikah. Tinggi minimum Mojang 165 cm dan Jajaka 170 cm dengan berat badan proporsional.',
    FALSE, 5, TRUE
  ),
  (
    'Bagaimana batas akhir pendaftaran dan akun?',
    ARRAY['akun', 'masuk', 'daftar', 'password', 'sandi', 'deadline', 'batas'],
    'Gunakan email aktif untuk registrasi dan verifikasi melalui tautan email. Pendaftaran baru dan pengiriman draft dikunci otomatis setelah melewati batas akhir pendaftaran (WIB).',
    FALSE, 6, TRUE
  )
) AS seed(question, keywords, answer, is_suggestion, sort_order, is_active)
WHERE NOT EXISTS (SELECT 1 FROM faq_items);
