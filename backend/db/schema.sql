-- Skema lengkap database MOKA (PostgreSQL / Supabase) untuk Modul 1–8.
-- Idempotent (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS / ON CONFLICT DO NOTHING) — aman dijalankan ulang 1x.
-- Dipakai oleh: seluruh service di src/services/* dan src/middlewares/auth.middleware.js melalui src/config/db.js.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. AUTENTIKASI, VERIFIKASI, OTP, & SESI (Modul 1)

CREATE TABLE IF NOT EXISTS users (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                       VARCHAR(60) NOT NULL CHECK (char_length(name) BETWEEN 3 AND 60),
  email                      VARCHAR(50) NOT NULL UNIQUE CHECK (char_length(email) <= 50),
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
  full_name              VARCHAR(60) NULL CHECK (full_name IS NULL OR char_length(full_name) BETWEEN 3 AND 60),
  phone                  VARCHAR(15) NULL CHECK (phone IS NULL OR phone ~ '^08[0-9]{8,13}$'),
  category               VARCHAR(20) NULL CHECK (category IN ('Mojang', 'Jajaka')),
  birth_date             DATE NULL,
  height                 INT NULL,
  weight                 NUMERIC(5,1) NULL CHECK (weight IS NULL OR (weight >= 30 AND weight <= 180)),
  education              VARCHAR(200) NULL,
  district               VARCHAR(150) NULL,
  address                VARCHAR(250) NULL CHECK (address IS NULL OR char_length(address) <= 250),
  eligibility            BOOLEAN NOT NULL DEFAULT FALSE,
  status                 VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending', 'accepted', 'rejected')),
  locked_status          BOOLEAN NOT NULL DEFAULT FALSE,
  review_note            VARCHAR(500) NULL CHECK (review_note IS NULL OR char_length(review_note) <= 500),
  requirements_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  decided_by             UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  decided_by_name        VARCHAR(150) NULL,
  decided_at             TIMESTAMPTZ NULL,
  submitted_at           TIMESTAMPTZ NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT applications_height_check CHECK (
    height IS NULL OR (
      height <= 220 AND (
        (category = 'Mojang' AND height >= 165) OR
        (category = 'Jajaka' AND height >= 170) OR
        (category IS NULL AND height >= 165)
      )
    )
  )
);
CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);
CREATE INDEX IF NOT EXISTS idx_applications_category ON applications(category);
CREATE INDEX IF NOT EXISTS idx_applications_district ON applications(district);

CREATE TABLE IF NOT EXISTS documents (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id                  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id            UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  kind                      VARCHAR(40) NOT NULL CHECK (kind IN ('portrait', 'fullBody', 'closeUp', 'identity', 'cv', 'certificate')),
  original_name             VARCHAR(100) NOT NULL CHECK (char_length(original_name) <= 100),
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
  location         VARCHAR(150) NOT NULL CHECK (char_length(location) <= 150),
  session_label    VARCHAR(80) NULL,
  link             VARCHAR(200) NULL CHECK (link IS NULL OR char_length(link) <= 200),
  note             VARCHAR(500) NULL CHECK (note IS NULL OR char_length(note) <= 500),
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
  registration_note           VARCHAR(250) NULL CHECK (registration_note IS NULL OR char_length(registration_note) <= 250),
  parent_permission_template  TEXT NULL,
  registration_form_template  TEXT NULL,
  cv_template                 TEXT NULL,
  registration_deadline       TIMESTAMPTZ NULL,
  selection_release_at        TIMESTAMPTZ NULL,
  upload_note                 TEXT NULL,
  physical_note               TEXT NULL,
  whatsapp_group_url          VARCHAR(200) NULL CHECK (whatsapp_group_url IS NULL OR char_length(whatsapp_group_url) <= 200),
  interview_requirements_note VARCHAR(800) NULL CHECK (interview_requirements_note IS NULL OR char_length(interview_requirements_note) <= 800),
  contact_person_name         VARCHAR(80) NULL CHECK (contact_person_name IS NULL OR char_length(contact_person_name) <= 80),
  contact_person_info         VARCHAR(200) NULL CHECK (contact_person_info IS NULL OR char_length(contact_person_info) <= 200),
  event_year                  VARCHAR(4) NOT NULL DEFAULT '2026' CHECK (event_year ~ '^[0-9]{4}$' AND event_year::int BETWEEN 2024 AND 2035),
  theme                       JSONB NOT NULL DEFAULT '{"presetId":"burgundy-sunda","brand":"#810b38","cocoa":"#541a1a","canvas":"#f1e2d1","paper":"#fbf6f0","accent":"#dcc3aa","logoUrl":"/images/logo-moka.png","coverUrl":"/images/Cover.png","eventYear":"2026"}'::jsonb,
  announcements_published_at  TIMESTAMPTZ NULL,
  updated_by                  UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS timelines (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title        VARCHAR(80) NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  description  VARCHAR(300) NULL CHECK (description IS NULL OR char_length(description) <= 300),
  start_date   TIMESTAMPTZ NULL,
  end_date     TIMESTAMPTZ NULL,
  sort_order   INT NOT NULL DEFAULT 1 CHECK (sort_order BETWEEN 1 AND 50),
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
  ('Pendaftaran & Unggah Dokumen', 'Peserta melengkapi 3 tahapan pendaftaran (formulir, unggah 5 dokumen wajib, pratinjau & kirim).', 1, TRUE),
  ('Verifikasi Administrasi Panitia', 'Panitia memeriksa berkas digital & fisik serta menetapkan keputusan administrasi.', 2, TRUE),
  ('Pengumuman Hasil Seleksi', 'Peserta melihat hasil seleksi setelah waktu pembukaan hasil resmi tiba (WIB).', 3, TRUE),
  ('Tahap Wawancara', 'Peserta lolos administrasi mengikuti jadwal wawancara yang dipublikasikan panitia.', 4, TRUE)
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
    'Surat Izin Orang Tua dan Formulir Pendaftaran hanya perlu diunduh untuk referensi, sedangkan Template CV diunduh lalu diunggah kembali setelah diisi pada langkah 02 Unggah Dokumen.',
    TRUE, 2, TRUE
  ),
  (
    'Bisakah berkas diubah setelah dikirim?',
    ARRAY['ubah', 'revisi', 'edit', 'setelah dikirim', 'submit'],
    'Tidak dapat diubah melalui sistem setelah pendaftaran dikirim. Pastikan seluruh data dan berkas sudah final sebelum menekan Kirim.',
    TRUE, 3, TRUE
  ),
  (
    'Di mana melihat jadwal wawancara?',
    ARRAY['interview', 'wawancara', 'jadwal', 'lokasi'],
    'Jadwal wawancara terlihat oleh peserta berstatus Lolos administrasi setelah waktu pembukaan hasil seleksi tiba dan jadwal dipublikasikan oleh panitia.',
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

-- 8. DASHBOARD KHUSUS KONFIGURASI LLM & RAG KNOWLEDGE BASE CHATBOT (Migrasi 005)

CREATE TABLE IF NOT EXISTS llm_configs (
  id                          VARCHAR(40) PRIMARY KEY DEFAULT 'default',
  provider_type               VARCHAR(40) NOT NULL DEFAULT 'openai_compatible'
                                CHECK (provider_type IN ('openai_compatible', 'gemini')),
  base_url                    TEXT NOT NULL DEFAULT 'http://localhost:20128/v1',
  api_key_encrypted           TEXT NULL,
  selected_model              VARCHAR(160) NOT NULL DEFAULT '',
  fallback_enabled            BOOLEAN NOT NULL DEFAULT FALSE,
  fallback_provider_type      VARCHAR(40) NOT NULL DEFAULT 'none'
                                CHECK (fallback_provider_type IN ('openai_compatible', 'gemini', 'none')),
  fallback_base_url           TEXT NOT NULL DEFAULT '',
  fallback_api_key_encrypted  TEXT NULL,
  fallback_model              VARCHAR(160) NOT NULL DEFAULT '',
  fallback_to_local_faq       BOOLEAN NOT NULL DEFAULT TRUE,
  system_prompt               TEXT NOT NULL DEFAULT 'Anda adalah MOKA Assistant untuk portal pendaftaran Mojang Jajaka Kabupaten Bogor. Jawab ramah, akurat, ringkas (1-4 kalimat) dalam Bahasa Indonesia hanya berdasarkan Knowledge Base & FAQ resmi yang diberikan. Dilarang mengarang aturan, jadwal, kuota, atau menyatakan status kelulusan pribadi peserta.',
  temperature                 NUMERIC(3,2) NOT NULL DEFAULT 0.15
                                CHECK (temperature >= 0 AND temperature <= 2),
  max_tokens                  INT NOT NULL DEFAULT 512
                                CHECK (max_tokens BETWEEN 64 AND 4096),
  timeout_ms                  INT NOT NULL DEFAULT 15000
                                CHECK (timeout_ms BETWEEN 3000 AND 60000),
  guardrail_enabled           BOOLEAN NOT NULL DEFAULT TRUE,
  custom_blocked_patterns     TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  rag_enabled                 BOOLEAN NOT NULL DEFAULT TRUE,
  use_faq_context             BOOLEAN NOT NULL DEFAULT TRUE,
  rag_top_k                   INT NOT NULL DEFAULT 4
                                CHECK (rag_top_k BETWEEN 1 AND 15),
  rag_min_score               NUMERIC(6,4) NOT NULL DEFAULT 0.0200
                                CHECK (rag_min_score >= 0 AND rag_min_score <= 1),
  rag_chunk_size              INT NOT NULL DEFAULT 900
                                CHECK (rag_chunk_size BETWEEN 200 AND 4000),
  rag_chunk_overlap           INT NOT NULL DEFAULT 150
                                CHECK (rag_chunk_overlap BETWEEN 0 AND 1000),
  semantic_enabled            BOOLEAN NOT NULL DEFAULT FALSE,
  embedding_provider_type     VARCHAR(40) NOT NULL DEFAULT 'openai_compatible'
                                CHECK (embedding_provider_type IN ('openai_compatible', 'gemini')),
  embedding_base_url          TEXT NOT NULL DEFAULT '',
  embedding_api_key_encrypted TEXT NULL,
  embedding_model             VARCHAR(160) NOT NULL DEFAULT '',
  cache_enabled               BOOLEAN NOT NULL DEFAULT TRUE,
  cache_ttl_seconds           INT NOT NULL DEFAULT 3600
                                CHECK (cache_ttl_seconds BETWEEN 60 AND 604800),
  config_version              INT NOT NULL DEFAULT 1,
  kb_version                  INT NOT NULL DEFAULT 1,
  ats_enabled                 BOOLEAN NOT NULL DEFAULT TRUE,
  ats_model_override          VARCHAR(160) NOT NULL DEFAULT '',
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Sinkronisasi kolom tambahan bagi DB yang sudah dibuat sebelum Migrasi 006.
ALTER TABLE llm_configs
  ADD COLUMN IF NOT EXISTS ats_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS ats_model_override VARCHAR(160) NOT NULL DEFAULT '';

INSERT INTO llm_configs (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS rag_documents (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title              VARCHAR(200) NOT NULL,
  source_type        VARCHAR(20) NOT NULL DEFAULT 'pdf'
                       CHECK (source_type IN ('pdf', 'text', 'markdown')),
  filename           VARCHAR(255) NULL,
  file_size_bytes    BIGINT NOT NULL DEFAULT 0,
  mime_type          VARCHAR(120) NOT NULL DEFAULT 'application/pdf',
  raw_text           TEXT NOT NULL DEFAULT '',
  page_count         INT NOT NULL DEFAULT 1,
  chunk_count        INT NOT NULL DEFAULT 0,
  is_active          BOOLEAN NOT NULL DEFAULT TRUE,
  is_scanned_warning BOOLEAN NOT NULL DEFAULT FALSE,
  status             VARCHAR(20) NOT NULL DEFAULT 'ready'
                       CHECK (status IN ('ready', 'error')),
  error_message      TEXT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rag_documents_active_created
  ON rag_documents(is_active, created_at DESC);

CREATE TABLE IF NOT EXISTS rag_chunks (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id    UUID NOT NULL REFERENCES rag_documents(id) ON DELETE CASCADE,
  chunk_index    INT NOT NULL,
  page_number    INT NULL,
  content        TEXT NOT NULL,
  token_estimate INT NOT NULL DEFAULT 0,
  search_vector  TSVECTOR NOT NULL,
  embedding      REAL[] NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rag_chunks_document_id
  ON rag_chunks(document_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_rag_chunks_search_vector
  ON rag_chunks USING GIN (search_vector);

CREATE TABLE IF NOT EXISTS llm_cache (
  cache_key  VARCHAR(64) PRIMARY KEY,
  question   TEXT NOT NULL,
  answer     TEXT NOT NULL,
  matched    BOOLEAN NOT NULL DEFAULT TRUE,
  provider   VARCHAR(60) NOT NULL,
  model      VARCHAR(160) NULL,
  hits       INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_llm_cache_expires_at
  ON llm_cache(expires_at);

CREATE TABLE IF NOT EXISTS llm_usage_logs (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source                VARCHAR(20) NOT NULL DEFAULT 'public'
                          CHECK (source IN ('public', 'playground', 'ats')),
  question_preview      VARCHAR(200) NOT NULL,
  provider              VARCHAR(60) NOT NULL,
  model                 VARCHAR(160) NULL,
  cache_hit             BOOLEAN NOT NULL DEFAULT FALSE,
  rag_chunks_used       INT NOT NULL DEFAULT 0,
  prompt_tokens_est     INT NOT NULL DEFAULT 0,
  completion_tokens_est INT NOT NULL DEFAULT 0,
  latency_ms            INT NOT NULL DEFAULT 0,
  status                VARCHAR(20) NOT NULL DEFAULT 'ok'
                          CHECK (status IN ('ok', 'fallback', 'guardrail', 'error')),
  error_message         TEXT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_llm_usage_logs_created_at
  ON llm_usage_logs(created_at DESC);

ALTER TABLE llm_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE rag_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE rag_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE llm_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE llm_usage_logs ENABLE ROW LEVEL SECURITY;
