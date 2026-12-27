// Router REST API khusus dashboard konfigurasi LLM & RAG chatbot (di-mount pada /admin-api port 4001).
const express = require('express');
const env = require('../config/env');
const HttpError = require('../utils/httpError');
const { parseSingleFileUpload } = require('../middlewares/upload.middleware');
const { fetchAvailableModels, generateChatCompletion } = require('../utils/llmClient');
const {
  getLlmConfig,
  updateLlmConfig,
  clearResponseCache,
  getUsageAnalytics,
} = require('../services/llmConfig.service');
const {
  ingestPdfDocument,
  ingestTextDocument,
  listDocuments,
  updateDocument,
  getDocumentChunks,
  deleteDocument,
  reindexAllDocuments,
} = require('../services/rag.service');
const { askMokaAssistant } = require('../services/assistantLlm.service');
const {
  loginRateLimiter,
  handleAdminLogin,
  handleAdminLogout,
  handleAdminMe,
  requireAdminAuth,
} = require('./adminAuth.middleware');

const router = express.Router();

// Preset cepat provider populer (9Router sebagai preset pertama).
const PROVIDER_PRESETS = [
  {
    id: '9router',
    label: '9Router',
    providerType: 'openai_compatible',
    baseUrl: 'http://localhost:20128/v1',
    note: 'Router lokal/self-hosted OpenAI-compatible.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    providerType: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    note: 'Agregator multi-model cloud.',
  },
  {
    id: 'groq',
    label: 'Groq',
    providerType: 'openai_compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    note: 'Inferensi cepat OpenAI-compatible.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    providerType: 'openai_compatible',
    baseUrl: 'https://api.openai.com/v1',
    note: 'Endpoint resmi OpenAI API.',
  },
  {
    id: 'ollama',
    label: 'Ollama (Lokal)',
    providerType: 'openai_compatible',
    baseUrl: 'http://localhost:11434/v1',
    note: 'Model lokal tanpa API key.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini Native',
    providerType: 'gemini',
    baseUrl: '',
    note: 'API native Google AI Studio.',
  },
];

// Pilih API key efektif untuk operasi discover/test (input baru atau key tersimpan di dashboard, tanpa .env).
const resolveEffectiveKey = ({ target = 'primary', providedKey, storedConfig }) => {
  const cleanProvided = String(providedKey || '').trim();
  if (cleanProvided) return cleanProvided;

  if (target === 'fallback') {
    if (storedConfig.fallbackApiKey) return storedConfig.fallbackApiKey;
  } else if (target === 'embedding') {
    if (storedConfig.embeddingApiKey) return storedConfig.embeddingApiKey;
    if (storedConfig.apiKey && storedConfig.embeddingProviderType === storedConfig.providerType) {
      return storedConfig.apiKey;
    }
  } else if (storedConfig.apiKey) {
    return storedConfig.apiKey;
  }

  return '';
};

// Validasi format UUID sederhana sebelum query ke database.
const assertUuid = (id) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ''))) {
    throw new HttpError(400, 'ID dokumen tidak valid.');
  }
};

// --- Endpoint autentikasi dashboard ---
router.post('/auth/login', loginRateLimiter, handleAdminLogin);
router.post('/auth/logout', handleAdminLogout);
router.get('/auth/me', handleAdminMe);

// --- Seluruh endpoint di bawah wajib login admin ---
router.use(requireAdminAuth);

// Health & info konfigurasi saat ini.
router.get('/config', async (req, res) => {
  const config = await getLlmConfig({ includeSecrets: false, bypassMemoryCache: true });
  return res.json({
    success: true,
    config,
    presets: PROVIDER_PRESETS,
    maxRagPdfBytes: env.llmAdmin.maxRagPdfBytes,
    atsIsolationNote:
      'Satu koneksi LLM ini melayani Chatbot (dengan RAG) sekaligus AI CV Summary (tanpa RAG, hanya memakai biodata dan berkas CV peserta).',
  });
});

// Simpan pembaruan konfigurasi LLM, RAG, guardrail, cache, dan fallback.
router.put('/config', async (req, res) => {
  const updated = await updateLlmConfig(req.body || {});
  return res.json({
    success: true,
    message: 'Konfigurasi LLM chatbot berhasil disimpan.',
    config: updated,
  });
});

// Ambil daftar model otomatis dari provider (OpenAI-compatible /models atau Gemini Native).
router.post('/models/discover', async (req, res) => {
  const { target = 'primary', providerType = 'openai_compatible', baseUrl = '', apiKey = '' } = req.body || {};
  const stored = await getLlmConfig({ includeSecrets: true, bypassMemoryCache: true });

  const effectiveProvider = providerType === 'gemini' ? 'gemini' : 'openai_compatible';
  const effectiveBaseUrl =
    String(baseUrl || '').trim() ||
    (target === 'fallback'
      ? stored.fallbackBaseUrl
      : target === 'embedding'
        ? stored.embeddingBaseUrl || stored.baseUrl
        : stored.baseUrl);
  const effectiveKey = resolveEffectiveKey({
    target,
    providerType: effectiveProvider,
    providedKey: apiKey,
    storedConfig: stored,
  });

  const startedAt = Date.now();
  const models = await fetchAvailableModels({
    providerType: effectiveProvider,
    baseUrl: effectiveBaseUrl,
    apiKey: effectiveKey,
    timeoutMs: 12000,
  });

  return res.json({
    success: true,
    providerType: effectiveProvider,
    baseUrl: effectiveBaseUrl,
    count: models.length,
    latencyMs: Date.now() - startedAt,
    models,
  });
});

// Tes ping singkat model terpilih dan ukur latency.
router.post('/models/test', async (req, res) => {
  const {
    target = 'primary',
    providerType,
    baseUrl,
    apiKey,
    model,
    timeoutMs,
  } = req.body || {};
  const stored = await getLlmConfig({ includeSecrets: true, bypassMemoryCache: true });

  const effectiveProvider =
    providerType === 'gemini' || providerType === 'openai_compatible'
      ? providerType
      : target === 'fallback'
        ? stored.fallbackProviderType
        : stored.providerType;
  const effectiveBaseUrl =
    String(baseUrl || '').trim() ||
    (target === 'fallback' ? stored.fallbackBaseUrl : stored.baseUrl);
  const effectiveModel =
    String(model || '').trim() ||
    (target === 'fallback' ? stored.fallbackModel : stored.selectedModel);
  const effectiveKey = resolveEffectiveKey({
    target,
    providerType: effectiveProvider,
    providedKey: apiKey,
    storedConfig: stored,
  });

  if (!effectiveModel) {
    throw new HttpError(400, 'Pilih atau ketik ID model terlebih dahulu sebelum mengetes koneksi.');
  }

  const startedAt = Date.now();
  try {
    const out = await generateChatCompletion({
      providerType: effectiveProvider,
      baseUrl: effectiveBaseUrl,
      apiKey: effectiveKey,
      model: effectiveModel,
      systemPrompt: 'Balas sangat singkat hanya dalam satu kata.',
      userPrompt: 'Balas hanya dengan kata: SIAP',
      temperature: 0,
      maxTokens: 64,
      timeoutMs: Math.min(Math.max(Number(timeoutMs) || 15000, 3000), 30000),
    });
    return res.json({
      success: true,
      ok: true,
      model: out.model,
      latencyMs: Date.now() - startedAt,
      replyPreview: out.text.slice(0, 120),
      promptTokens: out.promptTokens,
      completionTokens: out.completionTokens,
    });
  } catch (err) {
    throw new HttpError(502, `Tes koneksi model gagal: ${err.message}`);
  }
});

// --- Endpoint RAG Knowledge Base ---
router.get('/rag/documents', async (req, res) => {
  const result = await listDocuments();
  return res.json({ success: true, ...result });
});

router.post(
  '/rag/documents/pdf',
  parseSingleFileUpload({ fieldName: 'file', maxBytes: env.llmAdmin.maxRagPdfBytes }),
  async (req, res) => {
    const title = req.query?.title ? String(req.query.title).trim() : '';
    const result = await ingestPdfDocument({ title, file: req.uploadedFile });
    return res.status(201).json({
      success: true,
      message: 'Dokumen PDF berhasil diekstrak dan diindeks ke Knowledge Base.',
      ...result,
    });
  },
);

router.post('/rag/documents/text', async (req, res) => {
  const { title, content, sourceType } = req.body || {};
  const result = await ingestTextDocument({ title, content, sourceType });
  return res.status(201).json({
    success: true,
    message: 'Knowledge teks berhasil ditambahkan dan diindeks.',
    ...result,
  });
});

router.patch('/rag/documents/:id', async (req, res) => {
  assertUuid(req.params.id);
  const { title, isActive } = req.body || {};
  const doc = await updateDocument(req.params.id, { title, isActive });
  return res.json({ success: true, document: doc });
});

router.get('/rag/documents/:id/chunks', async (req, res) => {
  assertUuid(req.params.id);
  const data = await getDocumentChunks(req.params.id);
  return res.json({ success: true, ...data });
});

router.delete('/rag/documents/:id', async (req, res) => {
  assertUuid(req.params.id);
  const result = await deleteDocument(req.params.id);
  return res.json({ success: true, ...result });
});

router.post('/rag/reindex', async (req, res) => {
  const result = await reindexAllDocuments();
  return res.json({
    success: true,
    message: `Berhasil mengindeks ulang ${result.documentCount} dokumen (${result.totalChunks} chunks).`,
    ...result,
  });
});

// --- Test Playground & RAG Inspector ---
router.post('/playground/ask', async (req, res) => {
  const question = String(req.body?.question || '').trim();
  if (!question) {
    throw new HttpError(400, 'Pertanyaan uji tidak boleh kosong.');
  }
  if (question.length > 1000) {
    throw new HttpError(400, 'Pertanyaan uji maksimal 1000 karakter.');
  }
  const bypassCache = Boolean(req.body?.bypassCache);
  const result = await askMokaAssistant(question, {
    source: 'playground',
    bypassCache,
    includeDebug: true,
  });
  return res.json({ success: true, result });
});

// --- Cache & Analytics ---
router.post('/cache/clear', async (req, res) => {
  const result = await clearResponseCache();
  return res.json({
    success: true,
    message: `${result.deletedCount} entri cache berhasil dibersihkan.`,
    ...result,
  });
});

router.get('/analytics', async (req, res) => {
  const data = await getUsageAnalytics({ days: req.query?.days || 7 });
  return res.json({ success: true, ...data });
});

module.exports = router;
