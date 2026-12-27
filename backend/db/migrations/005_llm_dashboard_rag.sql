-- Migrasi 005: Dashboard Khusus Konfigurasi LLM & RAG Knowledge Base Chatbot.
-- Idempotent (CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS / ON CONFLICT DO NOTHING).
-- CATATAN: Konfigurasi ATS CV Summary tetap di backend/.env (GEMINI_API_KEY + GEMINI_MODEL) dan tidak terpengaruh tabel ini.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. KONFIGURASI LLM CHATBOT (singleton row id = 'default')
CREATE TABLE IF NOT EXISTS llm_configs (
  id                         VARCHAR(40) PRIMARY KEY DEFAULT 'default',
  provider_type              VARCHAR(40) NOT NULL DEFAULT 'openai_compatible'
                               CHECK (provider_type IN ('openai_compatible', 'gemini')),
  base_url                   TEXT NOT NULL DEFAULT 'http://localhost:20128/v1',
  api_key_encrypted          TEXT NULL,
  selected_model             VARCHAR(160) NOT NULL DEFAULT '',
  fallback_enabled           BOOLEAN NOT NULL DEFAULT FALSE,
  fallback_provider_type     VARCHAR(40) NOT NULL DEFAULT 'none'
                               CHECK (fallback_provider_type IN ('openai_compatible', 'gemini', 'none')),
  fallback_base_url          TEXT NOT NULL DEFAULT '',
  fallback_api_key_encrypted TEXT NULL,
  fallback_model             VARCHAR(160) NOT NULL DEFAULT '',
  fallback_to_local_faq      BOOLEAN NOT NULL DEFAULT TRUE,
  system_prompt              TEXT NOT NULL DEFAULT 'Anda adalah MOKA Assistant untuk portal pendaftaran Mojang Jajaka Kabupaten Bogor. Jawab ramah, akurat, ringkas (1-4 kalimat) dalam Bahasa Indonesia hanya berdasarkan Knowledge Base & FAQ resmi yang diberikan. Dilarang mengarang aturan, jadwal, kuota, atau menyatakan status kelulusan pribadi peserta.',
  temperature                NUMERIC(3,2) NOT NULL DEFAULT 0.15
                               CHECK (temperature >= 0 AND temperature <= 2),
  max_tokens                 INT NOT NULL DEFAULT 512
                               CHECK (max_tokens BETWEEN 64 AND 4096),
  timeout_ms                 INT NOT NULL DEFAULT 15000
                               CHECK (timeout_ms BETWEEN 3000 AND 60000),
  guardrail_enabled          BOOLEAN NOT NULL DEFAULT TRUE,
  custom_blocked_patterns    TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  rag_enabled                BOOLEAN NOT NULL DEFAULT TRUE,
  use_faq_context            BOOLEAN NOT NULL DEFAULT TRUE,
  rag_top_k                  INT NOT NULL DEFAULT 4
                               CHECK (rag_top_k BETWEEN 1 AND 15),
  rag_min_score              NUMERIC(6,4) NOT NULL DEFAULT 0.0200
                               CHECK (rag_min_score >= 0 AND rag_min_score <= 1),
  rag_chunk_size             INT NOT NULL DEFAULT 900
                               CHECK (rag_chunk_size BETWEEN 200 AND 4000),
  rag_chunk_overlap          INT NOT NULL DEFAULT 150
                               CHECK (rag_chunk_overlap BETWEEN 0 AND 1000),
  semantic_enabled           BOOLEAN NOT NULL DEFAULT FALSE,
  embedding_provider_type    VARCHAR(40) NOT NULL DEFAULT 'openai_compatible'
                               CHECK (embedding_provider_type IN ('openai_compatible', 'gemini')),
  embedding_base_url         TEXT NOT NULL DEFAULT '',
  embedding_api_key_encrypted TEXT NULL,
  embedding_model            VARCHAR(160) NOT NULL DEFAULT '',
  cache_enabled              BOOLEAN NOT NULL DEFAULT TRUE,
  cache_ttl_seconds          INT NOT NULL DEFAULT 3600
                               CHECK (cache_ttl_seconds BETWEEN 60 AND 604800),
  config_version             INT NOT NULL DEFAULT 1,
  kb_version                 INT NOT NULL DEFAULT 1,
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO llm_configs (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- 2. DOKUMEN RAG KNOWLEDGE BASE (PDF / TEKS / MARKDOWN)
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

-- 3. CHUNKS RAG DENGAN FULL-TEXT SEARCH + EMBEDDING OPSIONAL (TANPA WAJIB PGVECTOR)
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

-- 4. RESPONSE CACHE CHATBOT (INVALIDASI OTOMATIS VIA config_version & kb_version)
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

-- 5. LOG PEMAKAIAN RINGAN & MONITORING
CREATE TABLE IF NOT EXISTS llm_usage_logs (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source                VARCHAR(20) NOT NULL DEFAULT 'public'
                          CHECK (source IN ('public', 'playground')),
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

-- Aktifkan RLS pada seluruh tabel baru (akses hanya melalui koneksi backend PostgreSQL).
ALTER TABLE llm_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE rag_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE rag_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE llm_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE llm_usage_logs ENABLE ROW LEVEL SECURITY;
