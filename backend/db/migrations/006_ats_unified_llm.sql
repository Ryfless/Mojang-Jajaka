-- Migrasi 006: Menyatukan konfigurasi LLM Dashboard untuk AI CV Summary (tanpa RAG).
-- Knowledge Base RAG tetap khusus untuk Chatbot MOKA.

ALTER TABLE llm_configs
  ADD COLUMN IF NOT EXISTS ats_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS ats_model_override VARCHAR(160) NOT NULL DEFAULT '';

ALTER TABLE llm_usage_logs
  DROP CONSTRAINT IF EXISTS llm_usage_logs_source_check;

ALTER TABLE llm_usage_logs
  ADD CONSTRAINT llm_usage_logs_source_check
  CHECK (source IN ('public', 'playground', 'ats'));
