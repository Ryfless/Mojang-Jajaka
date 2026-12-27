// Layanan manajemen konfigurasi LLM chatbot, cache respons, dan statistik pemakaian ringan.
// Memakai: db.js, env.js, httpError.js, secretCrypto.js; dipakai oleh: assistantLlm.service.js, rag.service.js, dan adminLlm.routes.js.
const db = require('../config/db');
const HttpError = require('../utils/httpError');
const { encryptSecret, decryptSecret, maskSecret } = require('../utils/secretCrypto');

const CONFIG_ID = 'default';
const MEMORY_CACHE_TTL_MS = 10_000;

let cachedRow = null;
let cachedAt = 0;

const ALLOWED_PROVIDER_TYPES = new Set(['openai_compatible', 'gemini']);
const ALLOWED_FALLBACK_TYPES = new Set(['openai_compatible', 'gemini', 'none']);

// Bersihkan cache memori internal setiap kali konfigurasi atau versi KB diperbarui.
const invalidateMemoryConfig = () => {
  cachedRow = null;
  cachedAt = 0;
};

// Pastikan baris default selalu tersedia di llm_configs (pengaman untuk DB baru).
const ensureDefaultRow = async () => {
  const { rows } = await db.query('SELECT * FROM llm_configs WHERE id = $1 LIMIT 1', [CONFIG_ID]);
  if (rows[0]) return rows[0];
  const inserted = await db.query(
    `INSERT INTO llm_configs (id) VALUES ($1)
     ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id
     RETURNING *`,
    [CONFIG_ID],
  );
  return inserted.rows[0];
};

// Muat baris mentah dari DB dengan short in-memory cache 10 detik.
const loadRawConfigRow = async ({ bypassMemoryCache = false } = {}) => {
  const now = Date.now();
  if (!bypassMemoryCache && cachedRow && now - cachedAt < MEMORY_CACHE_TTL_MS) {
    return cachedRow;
  }
  const row = await ensureDefaultRow();
  cachedRow = row;
  cachedAt = now;
  return row;
};

// Dekripsi nilai rahasia secara aman tanpa melempar error ke caller jika kunci enkripsi berubah.
const safeDecrypt = (encoded) => {
  if (!encoded) return '';
  try {
    return decryptSecret(encoded);
  } catch (err) {
    console.error('[llm-config] Gagal mendekripsi API key tersimpan:', err.message);
    return '';
  }
};

// Konversi baris database menjadi objek konfigurasi terstruktur (dengan opsi sembunyikan/sertakan secret).
const mapConfigRow = (row, { includeSecrets = false } = {}) => {
  const apiKeyPlain = safeDecrypt(row.api_key_encrypted);
  const fallbackKeyPlain = safeDecrypt(row.fallback_api_key_encrypted);
  const embeddingKeyPlain = safeDecrypt(row.embedding_api_key_encrypted);

  const base = {
    id: row.id,
    providerType: row.provider_type,
    baseUrl: row.base_url || '',
    selectedModel: row.selected_model || '',
    hasApiKey: Boolean(apiKeyPlain),
    apiKeyMasked: maskSecret(apiKeyPlain),

    fallbackEnabled: Boolean(row.fallback_enabled),
    fallbackProviderType: row.fallback_provider_type || 'none',
    fallbackBaseUrl: row.fallback_base_url || '',
    fallbackModel: row.fallback_model || '',
    hasFallbackApiKey: Boolean(fallbackKeyPlain),
    fallbackApiKeyMasked: maskSecret(fallbackKeyPlain),
    fallbackToLocalFaq: Boolean(row.fallback_to_local_faq),

    systemPrompt: row.system_prompt || '',
    temperature: Number(row.temperature),
    maxTokens: Number(row.max_tokens),
    timeoutMs: Number(row.timeout_ms),

    guardrailEnabled: Boolean(row.guardrail_enabled),
    customBlockedPatterns: Array.isArray(row.custom_blocked_patterns) ? row.custom_blocked_patterns : [],

    ragEnabled: Boolean(row.rag_enabled),
    useFaqContext: Boolean(row.use_faq_context),
    ragTopK: Number(row.rag_top_k),
    ragMinScore: Number(row.rag_min_score),
    ragChunkSize: Number(row.rag_chunk_size),
    ragChunkOverlap: Number(row.rag_chunk_overlap),

    semanticEnabled: Boolean(row.semantic_enabled),
    embeddingProviderType: row.embedding_provider_type || 'openai_compatible',
    embeddingBaseUrl: row.embedding_base_url || '',
    embeddingModel: row.embedding_model || '',
    hasEmbeddingApiKey: Boolean(embeddingKeyPlain),
    embeddingApiKeyMasked: maskSecret(embeddingKeyPlain),

    cacheEnabled: Boolean(row.cache_enabled),
    cacheTtlSeconds: Number(row.cache_ttl_seconds),

    configVersion: Number(row.config_version || 1),
    kbVersion: Number(row.kb_version || 1),
    atsEnabled: row.ats_enabled !== false,
    atsModelOverride: row.ats_model_override || '',
    updatedAt: row.updated_at,
  };

  if (includeSecrets) {
    base.apiKey = apiKeyPlain;
    base.fallbackApiKey = fallbackKeyPlain;
    base.embeddingApiKey = embeddingKeyPlain;
  }

  return base;
};

// Ambil konfigurasi LLM chatbot aktif.
const getLlmConfig = async ({ includeSecrets = false, bypassMemoryCache = false } = {}) => {
  const row = await loadRawConfigRow({ bypassMemoryCache });
  return mapConfigRow(row, { includeSecrets });
};

// Validasi rentang angka dengan pesan kesalahan jelas.
const clampOrThrow = (val, min, max, label) => {
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new HttpError(400, `${label} harus berupa angka antara ${min} dan ${max}.`);
  }
  return num;
};

// Sanitasi daftar pola guardrail kustom (string array atau teks multi-baris).
const normalizePatterns = (input) => {
  const rawList = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/\r?\n/)
      : [];
  return rawList
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, 50)
    .map((item) => item.slice(0, 120));
};

// Perbarui konfigurasi LLM chatbot, enkripsi API key bila diisi baru, dan naikkan config_version.
const updateLlmConfig = async (patch = {}) => {
  const current = await loadRawConfigRow({ bypassMemoryCache: true });

  const providerType =
    patch.providerType !== undefined ? String(patch.providerType).trim() : current.provider_type;
  if (!ALLOWED_PROVIDER_TYPES.has(providerType)) {
    throw new HttpError(400, 'Provider utama tidak valid.');
  }

  const fallbackProviderType =
    patch.fallbackProviderType !== undefined
      ? String(patch.fallbackProviderType).trim()
      : current.fallback_provider_type;
  if (!ALLOWED_FALLBACK_TYPES.has(fallbackProviderType)) {
    throw new HttpError(400, 'Provider cadangan tidak valid.');
  }

  const embeddingProviderType =
    patch.embeddingProviderType !== undefined
      ? String(patch.embeddingProviderType).trim()
      : current.embedding_provider_type;
  if (!ALLOWED_PROVIDER_TYPES.has(embeddingProviderType)) {
    throw new HttpError(400, 'Provider embedding tidak valid.');
  }

  const baseUrl =
    patch.baseUrl !== undefined ? String(patch.baseUrl || '').trim().replace(/\/+$/, '') : current.base_url;
  const selectedModel =
    patch.selectedModel !== undefined
      ? String(patch.selectedModel || '').trim().slice(0, 160)
      : current.selected_model;

  const fallbackBaseUrl =
    patch.fallbackBaseUrl !== undefined
      ? String(patch.fallbackBaseUrl || '').trim().replace(/\/+$/, '')
      : current.fallback_base_url;
  const fallbackModel =
    patch.fallbackModel !== undefined
      ? String(patch.fallbackModel || '').trim().slice(0, 160)
      : current.fallback_model;

  const embeddingBaseUrl =
    patch.embeddingBaseUrl !== undefined
      ? String(patch.embeddingBaseUrl || '').trim().replace(/\/+$/, '')
      : current.embedding_base_url;
  const embeddingModel =
    patch.embeddingModel !== undefined
      ? String(patch.embeddingModel || '').trim().slice(0, 160)
      : current.embedding_model;

  const temperature =
    patch.temperature !== undefined
      ? clampOrThrow(patch.temperature, 0, 2, 'Temperature')
      : Number(current.temperature);
  const maxTokens =
    patch.maxTokens !== undefined
      ? Math.round(clampOrThrow(patch.maxTokens, 64, 4096, 'Max tokens'))
      : Number(current.max_tokens);
  const timeoutMs =
    patch.timeoutMs !== undefined
      ? Math.round(clampOrThrow(patch.timeoutMs, 3000, 60000, 'Timeout (ms)'))
      : Number(current.timeout_ms);

  const ragTopK =
    patch.ragTopK !== undefined
      ? Math.round(clampOrThrow(patch.ragTopK, 1, 15, 'RAG Top-K'))
      : Number(current.rag_top_k);
  const ragMinScore =
    patch.ragMinScore !== undefined
      ? clampOrThrow(patch.ragMinScore, 0, 1, 'RAG Min Score')
      : Number(current.rag_min_score);
  const ragChunkSize =
    patch.ragChunkSize !== undefined
      ? Math.round(clampOrThrow(patch.ragChunkSize, 200, 4000, 'Chunk size'))
      : Number(current.rag_chunk_size);
  const ragChunkOverlap =
    patch.ragChunkOverlap !== undefined
      ? Math.round(clampOrThrow(patch.ragChunkOverlap, 0, 1000, 'Chunk overlap'))
      : Number(current.rag_chunk_overlap);
  if (ragChunkOverlap >= ragChunkSize) {
    throw new HttpError(400, 'Chunk overlap harus lebih kecil dari chunk size.');
  }

  const cacheTtlSeconds =
    patch.cacheTtlSeconds !== undefined
      ? Math.round(clampOrThrow(patch.cacheTtlSeconds, 60, 604800, 'Cache TTL (detik)'))
      : Number(current.cache_ttl_seconds);

  const atsEnabled =
    patch.atsEnabled !== undefined ? Boolean(patch.atsEnabled) : current.ats_enabled !== false;
  const atsModelOverride =
    patch.atsModelOverride !== undefined
      ? String(patch.atsModelOverride || '').trim().slice(0, 160)
      : current.ats_model_override || '';

  const systemPrompt =
    patch.systemPrompt !== undefined
      ? String(patch.systemPrompt || '').trim().slice(0, 6000)
      : current.system_prompt;
  const customBlockedPatterns =
    patch.customBlockedPatterns !== undefined
      ? normalizePatterns(patch.customBlockedPatterns)
      : current.custom_blocked_patterns || [];

  // Pertahankan API key lama kecuali admin mengirim nilai baru non-kosong atau flag clear*.
  let nextApiKeyEnc = current.api_key_encrypted;
  if (patch.clearApiKey === true) {
    nextApiKeyEnc = null;
  } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
    nextApiKeyEnc = encryptSecret(patch.apiKey.trim());
  }

  let nextFallbackKeyEnc = current.fallback_api_key_encrypted;
  if (patch.clearFallbackApiKey === true) {
    nextFallbackKeyEnc = null;
  } else if (typeof patch.fallbackApiKey === 'string' && patch.fallbackApiKey.trim()) {
    nextFallbackKeyEnc = encryptSecret(patch.fallbackApiKey.trim());
  }

  let nextEmbeddingKeyEnc = current.embedding_api_key_encrypted;
  if (patch.clearEmbeddingApiKey === true) {
    nextEmbeddingKeyEnc = null;
  } else if (typeof patch.embeddingApiKey === 'string' && patch.embeddingApiKey.trim()) {
    nextEmbeddingKeyEnc = encryptSecret(patch.embeddingApiKey.trim());
  }

  const { rows } = await db.query(
    `UPDATE llm_configs SET
       provider_type               = $1,
       base_url                    = $2,
       api_key_encrypted           = $3,
       selected_model              = $4,
       fallback_enabled            = $5,
       fallback_provider_type      = $6,
       fallback_base_url           = $7,
       fallback_api_key_encrypted  = $8,
       fallback_model              = $9,
       fallback_to_local_faq       = $10,
       system_prompt               = $11,
       temperature                 = $12,
       max_tokens                  = $13,
       timeout_ms                  = $14,
       guardrail_enabled           = $15,
       custom_blocked_patterns     = $16::text[],
       rag_enabled                 = $17,
       use_faq_context             = $18,
       rag_top_k                   = $19,
       rag_min_score               = $20,
       rag_chunk_size              = $21,
       rag_chunk_overlap           = $22,
       semantic_enabled            = $23,
       embedding_provider_type     = $24,
       embedding_base_url          = $25,
       embedding_api_key_encrypted = $26,
       embedding_model             = $27,
       cache_enabled               = $28,
       cache_ttl_seconds           = $29,
       ats_enabled                 = $30,
       ats_model_override          = $31,
       config_version              = config_version + 1,
       updated_at                  = NOW()
     WHERE id = $32
     RETURNING *`,
    [
      providerType,
      baseUrl,
      nextApiKeyEnc,
      selectedModel,
      patch.fallbackEnabled !== undefined ? Boolean(patch.fallbackEnabled) : Boolean(current.fallback_enabled),
      fallbackProviderType,
      fallbackBaseUrl,
      nextFallbackKeyEnc,
      fallbackModel,
      patch.fallbackToLocalFaq !== undefined
        ? Boolean(patch.fallbackToLocalFaq)
        : Boolean(current.fallback_to_local_faq),
      systemPrompt,
      temperature,
      maxTokens,
      timeoutMs,
      patch.guardrailEnabled !== undefined
        ? Boolean(patch.guardrailEnabled)
        : Boolean(current.guardrail_enabled),
      customBlockedPatterns,
      patch.ragEnabled !== undefined ? Boolean(patch.ragEnabled) : Boolean(current.rag_enabled),
      patch.useFaqContext !== undefined ? Boolean(patch.useFaqContext) : Boolean(current.use_faq_context),
      ragTopK,
      ragMinScore,
      ragChunkSize,
      ragChunkOverlap,
      patch.semanticEnabled !== undefined ? Boolean(patch.semanticEnabled) : Boolean(current.semantic_enabled),
      embeddingProviderType,
      embeddingBaseUrl,
      nextEmbeddingKeyEnc,
      embeddingModel,
      patch.cacheEnabled !== undefined ? Boolean(patch.cacheEnabled) : Boolean(current.cache_enabled),
      cacheTtlSeconds,
      atsEnabled,
      atsModelOverride,
      CONFIG_ID,
    ],
  );

  invalidateMemoryConfig();
  return mapConfigRow(rows[0], { includeSecrets: false });
};

// Naikkan versi Knowledge Base agar cache respons lama otomatis tidak terpakai setelah perubahan dokumen RAG.
const bumpKbVersion = async (clientOrDb = db) => {
  await clientOrDb.query(
    `UPDATE llm_configs SET kb_version = kb_version + 1, updated_at = NOW() WHERE id = $1`,
    [CONFIG_ID],
  );
  invalidateMemoryConfig();
};

// Hapus seluruh entri cache respons chatbot secara manual.
const clearResponseCache = async () => {
  const result = await db.query('DELETE FROM llm_cache');
  return { deletedCount: result.rowCount || 0 };
};

// Catat log pemakaian secara non-blocking agar tidak memperlambat respons chatbot.
const logUsage = async (entry) => {
  try {
    await db.query(
      `INSERT INTO llm_usage_logs (
         source, question_preview, provider, model, cache_hit, rag_chunks_used,
         prompt_tokens_est, completion_tokens_est, latency_ms, status, error_message
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        ['public', 'playground', 'ats'].includes(entry.source) ? entry.source : 'public',
        String(entry.questionPreview || '').slice(0, 200),
        String(entry.provider || 'unknown').slice(0, 60),
        entry.model ? String(entry.model).slice(0, 160) : null,
        Boolean(entry.cacheHit),
        Math.max(0, Number(entry.ragChunksUsed) || 0),
        Math.max(0, Number(entry.promptTokensEst) || 0),
        Math.max(0, Number(entry.completionTokensEst) || 0),
        Math.max(0, Math.round(Number(entry.latencyMs) || 0)),
        ['ok', 'fallback', 'guardrail', 'error'].includes(entry.status) ? entry.status : 'ok',
        entry.errorMessage ? String(entry.errorMessage).slice(0, 500) : null,
      ],
    );
  } catch (err) {
    console.error('[llm-usage] Gagal menulis log pemakaian:', err.message);
  }
};

// Hitung ringkasan metrik pemakaian, cache hit rate, latency, estimasi token, dan log terbaru.
const getUsageAnalytics = async ({ days = 7 } = {}) => {
  const clampedDays = Math.min(Math.max(Number.parseInt(days, 10) || 7, 1), 90);

  const [summaryRes, byProviderRes, logsRes, cacheRes] = await Promise.all([
    db.query(
      `SELECT
         COUNT(*)::int AS total_requests,
         COUNT(*) FILTER (WHERE cache_hit = TRUE)::int AS cache_hits,
         COALESCE(ROUND(AVG(latency_ms)), 0)::int AS avg_latency_ms,
         COALESCE(SUM(prompt_tokens_est), 0)::bigint AS prompt_tokens_est,
         COALESCE(SUM(completion_tokens_est), 0)::bigint AS completion_tokens_est,
         COUNT(*) FILTER (WHERE status = 'fallback')::int AS fallback_count,
         COUNT(*) FILTER (WHERE status = 'guardrail')::int AS guardrail_count,
         COUNT(*) FILTER (WHERE status = 'error')::int AS error_count
       FROM llm_usage_logs
       WHERE created_at >= NOW() - make_interval(days => $1)`,
      [clampedDays],
    ),
    db.query(
      `SELECT provider, COUNT(*)::int AS requests, COALESCE(ROUND(AVG(latency_ms)), 0)::int AS avg_latency_ms
       FROM llm_usage_logs
       WHERE created_at >= NOW() - make_interval(days => $1)
       GROUP BY provider
       ORDER BY requests DESC`,
      [clampedDays],
    ),
    db.query(
      `SELECT id, source, question_preview, provider, model, cache_hit, rag_chunks_used,
              prompt_tokens_est, completion_tokens_est, latency_ms, status, error_message, created_at
       FROM llm_usage_logs
       ORDER BY created_at DESC
       LIMIT 40`,
    ),
    db.query(
      `SELECT COUNT(*)::int AS active_entries, COALESCE(SUM(hits), 0)::int AS total_hits
       FROM llm_cache
       WHERE expires_at > NOW()`,
    ),
  ]);

  const s = summaryRes.rows[0] || {};
  const totalRequests = Number(s.total_requests || 0);
  const cacheHits = Number(s.cache_hits || 0);
  const promptTokensEst = Number(s.prompt_tokens_est || 0);
  const completionTokensEst = Number(s.completion_tokens_est || 0);

  return {
    days: clampedDays,
    summary: {
      totalRequests,
      cacheHits,
      cacheHitRate: totalRequests > 0 ? Math.round((cacheHits / totalRequests) * 1000) / 10 : 0,
      avgLatencyMs: Number(s.avg_latency_ms || 0),
      promptTokensEst,
      completionTokensEst,
      totalTokensEst: promptTokensEst + completionTokensEst,
      fallbackCount: Number(s.fallback_count || 0),
      guardrailCount: Number(s.guardrail_count || 0),
      errorCount: Number(s.error_count || 0),
      activeCacheEntries: Number(cacheRes.rows[0]?.active_entries || 0),
      totalCacheHitsAllTime: Number(cacheRes.rows[0]?.total_hits || 0),
    },
    byProvider: byProviderRes.rows.map((r) => ({
      provider: r.provider,
      requests: Number(r.requests),
      avgLatencyMs: Number(r.avg_latency_ms),
    })),
    recentLogs: logsRes.rows.map((r) => ({
      id: r.id,
      source: r.source,
      questionPreview: r.question_preview,
      provider: r.provider,
      model: r.model,
      cacheHit: Boolean(r.cache_hit),
      ragChunksUsed: Number(r.rag_chunks_used || 0),
      promptTokensEst: Number(r.prompt_tokens_est || 0),
      completionTokensEst: Number(r.completion_tokens_est || 0),
      latencyMs: Number(r.latency_ms || 0),
      status: r.status,
      errorMessage: r.error_message,
      createdAt: r.created_at,
    })),
  };
};

module.exports = {
  getLlmConfig,
  updateLlmConfig,
  bumpKbVersion,
  clearResponseCache,
  logUsage,
  getUsageAnalytics,
  invalidateMemoryConfig,
};
