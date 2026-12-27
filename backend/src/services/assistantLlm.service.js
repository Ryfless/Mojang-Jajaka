// Orkestrator utama chatbot MOKA Assistant: Guardrail -> Cache -> RAG + FAQ -> Primary/Fallback LLM -> Local FAQ.
// Kontrak publik POST /api/assistant/ask dipertahankan 100% identik dengan frontend saat ini.
const crypto = require('crypto');

const db = require('../config/db');
const { getSystemSettings } = require('../utils/policy');
const { generateChatCompletion, parseAssistantOutput } = require('../utils/llmClient');
const { getLlmConfig, logUsage } = require('./llmConfig.service');
const { retrieveRelevantChunks } = require('./rag.service');

// Pola pertanyaan personal/status kelulusan yang wajib ditolak chatbot (FR-4.7.4, FR-4.7.5).
const PERSONAL_STATUS_REGEX =
  /(apakah\s+(saya|aku)|status\s+(saya|aku|pendaftaran\s+saya)|kelulusan\s+(saya|aku)|saya\s+(lolos|diterima|gagal|ditolak)|nilai\s+saya|siapa\s+pemenang|umumkan\s+pemenang)/i;

// Pencocokan keyword lokal (fallback terakhir bila seluruh LLM tidak tersedia).
const matchLocalFaq = (question, faqItems = [], contactPerson = null) => {
  const lower = String(question || '').trim().toLowerCase();
  let bestItem = null;
  let bestScore = 0;

  for (const item of faqItems) {
    let score = 0;
    const keywords = Array.isArray(item.keywords) ? item.keywords : [];
    for (const kw of keywords) {
      if (kw && lower.includes(String(kw).toLowerCase())) score += 2;
    }
    const qWords = String(item.question || '')
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length >= 4);
    for (const w of qWords) {
      if (lower.includes(w)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  if (bestItem && bestScore > 0) {
    return {
      matched: true,
      outOfScope: false,
      faqId: bestItem.id,
      question: bestItem.question,
      answer: bestItem.answer,
      contactPerson,
    };
  }

  return {
    matched: false,
    outOfScope: false,
    faqId: null,
    answer:
      'Informasi tersebut belum tersedia dalam ketentuan FAQ resmi yang saya miliki. Silakan konfirmasikan langsung kepada narahubung panitia.',
    contactPerson,
  };
};

// Cek apakah pertanyaan melanggar guardrail bawaan atau pola terlarang kustom dari dashboard.
const checkGuardrailViolation = (question, config) => {
  if (!config.guardrailEnabled) return null;
  const text = String(question || '').trim();
  if (PERSONAL_STATUS_REGEX.test(text)) {
    return 'policy-personal-status';
  }
  const patterns = Array.isArray(config.customBlockedPatterns) ? config.customBlockedPatterns : [];
  const lower = text.toLowerCase();
  for (const rawPattern of patterns) {
    const pattern = String(rawPattern || '').trim();
    if (!pattern) continue;
    if (lower.includes(pattern.toLowerCase())) {
      return `custom:${pattern}`;
    }
  }
  return null;
};

// Bangun kunci cache deterministik berdasarkan pertanyaan ternormalisasi, versi config, dan versi KB.
const buildCacheKey = (question, config) => {
  const normalized = String(question || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return crypto
    .createHash('sha256')
    .update(`${normalized}|v${config.configVersion}|kb${config.kbVersion}`)
    .digest('hex');
};

// Susun daftar target LLM HANYA dari konfigurasi dashboard (llm_configs), tanpa membaca LLM dari .env.
const buildLlmTargets = (config) => {
  const targets = [];
  const isLocalHost = (url) => /^https?:\/\/(localhost|127\.0\.0\.1|\[\:\:1\])/i.test(String(url || ''));

  // 1. Primary dari dashboard.
  const primaryModel = String(config.selectedModel || '').trim();
  if (primaryModel) {
    if (config.providerType === 'gemini') {
      if (config.apiKey) {
        targets.push({
          label: 'primary',
          provider: 'gemini',
          providerType: 'gemini',
          baseUrl: '',
          apiKey: config.apiKey,
          model: primaryModel,
        });
      }
    } else if (config.baseUrl && (config.apiKey || isLocalHost(config.baseUrl))) {
      targets.push({
        label: 'primary',
        provider: 'openai-compatible',
        providerType: 'openai_compatible',
        baseUrl: config.baseUrl,
        apiKey: config.apiKey || '',
        model: primaryModel,
      });
    }
  }

  // 2. Fallback LLM opsional (hanya jika diaktifkan dan diisi lengkap di dashboard).
  if (config.fallbackEnabled && config.fallbackProviderType !== 'none') {
    const fbModel = String(config.fallbackModel || '').trim();
    if (config.fallbackProviderType === 'gemini') {
      const fbKey = String(config.fallbackApiKey || '').trim();
      const duplicate = targets.some((t) => t.providerType === 'gemini' && t.model === fbModel);
      if (fbKey && fbModel && !duplicate) {
        targets.push({
          label: 'fallback',
          provider: 'gemini',
          providerType: 'gemini',
          baseUrl: '',
          apiKey: fbKey,
          model: fbModel,
        });
      }
    } else if (config.fallbackProviderType === 'openai_compatible') {
      const fbUrl = config.fallbackBaseUrl || '';
      if (fbUrl && fbModel && (config.fallbackApiKey || isLocalHost(fbUrl))) {
        targets.push({
          label: 'fallback',
          provider: 'openai-compatible',
          providerType: 'openai_compatible',
          baseUrl: fbUrl,
          apiKey: config.fallbackApiKey || '',
          model: fbModel,
        });
      }
    }
  }

  return targets;
};

// Susun prompt terstruktur dari RAG chunks + FAQ resmi + instruksi format JSON.
const buildGroundedPrompts = ({ question, ragChunks, faqItems, contactPerson, config }) => {
  const cpText = contactPerson
    ? `${contactPerson.name || 'Panitia MOKA'} (${contactPerson.info || 'kanal resmi panitia'})`
    : 'Narahubung resmi panitia MOKA';

  const systemPrompt = [
    config.systemPrompt ||
      'Anda adalah MOKA Assistant untuk portal pendaftaran Mojang Jajaka Kabupaten Bogor.',
    'ATURAN KETAT:',
    '1. Jawab HANYA berdasarkan konteks Dokumen Knowledge Base dan/atau FAQ Resmi yang diberikan.',
    '2. Dilarang mengarang aturan, jadwal, kuota, biaya, atau menyatakan status kelulusan pribadi.',
    `3. Jika informasi belum tersedia pada konteks, set "matched": false dan arahkan pengguna ke ${cpText}.`,
    '4. Kembalikan HANYA JSON murni tanpa teks tambahan: {"matched": true, "answer": "jawaban ringkas Bahasa Indonesia"}',
  ].join('\n');

  const sections = [];
  if (ragChunks.length > 0) {
    const ragBlock = ragChunks
      .map(
        (chunk, idx) =>
          `[Sumber ${idx + 1}: ${chunk.documentTitle}, Bagian #${chunk.chunkIndex + 1}${chunk.pageNumber ? `, Hal. ${chunk.pageNumber}` : ''}]\n${chunk.content}`,
      )
      .join('\n\n');
    sections.push(`KONTEKS DOKUMEN KNOWLEDGE BASE (RAG):\n${ragBlock}`);
  }

  if (faqItems.length > 0) {
    const faqBlock = faqItems
      .map((item, idx) => `${idx + 1}. Q: ${item.question}\n   A: ${item.answer}`)
      .join('\n');
    sections.push(`DAFTAR FAQ RESMI:\n${faqBlock}`);
  }

  if (sections.length === 0) {
    sections.push('KONTEKS: (Belum ada dokumen atau FAQ aktif)');
  }

  sections.push(`PERTANYAAN PENGGUNA:\n${String(question || '').trim()}`);
  return { systemPrompt, userPrompt: sections.join('\n\n---\n\n') };
};

// Pipeline utama chatbot MOKA Assistant.
const askMokaAssistant = async (
  question,
  { source = 'public', bypassCache = false, includeDebug = false } = {},
) => {
  const startedAt = Date.now();
  const cleanQuestion = String(question || '').trim();

  const [faqRes, settings, config] = await Promise.all([
    db.query('SELECT id, question, keywords, answer FROM faq_items WHERE is_active = TRUE ORDER BY sort_order ASC'),
    getSystemSettings(),
    getLlmConfig({ includeSecrets: true }),
  ]);

  const contactPerson = {
    name: settings.contact_person_name || 'Sekretariat Panitia MOKA Kabupaten Bogor',
    info: settings.contact_person_info || 'Hubungi kanal resmi panitia jika memerlukan bantuan lanjutan.',
  };

  // Tahap 1: Guardrail kebijakan (0 token).
  const violation = checkGuardrailViolation(cleanQuestion, config);
  if (violation) {
    const latencyMs = Date.now() - startedAt;
    const answer =
      'Maaf, MOKA Assistant tidak dapat menjawab pertanyaan status pribadi, keputusan kelulusan, atau topik di luar kewenangan asisten. Silakan pantau melalui Dashboard Peserta atau hubungi narahubung resmi panitia.';
    void logUsage({
      source,
      questionPreview: cleanQuestion,
      provider: 'policy-guardrail',
      model: null,
      cacheHit: false,
      ragChunksUsed: 0,
      promptTokensEst: 0,
      completionTokensEst: 0,
      latencyMs,
      status: 'guardrail',
    });

    const response = {
      matched: false,
      outOfScope: true,
      faqId: null,
      answer,
      contactPerson,
      provider: 'policy-guardrail',
      model: null,
    };
    if (includeDebug) {
      response.debug = {
        cacheHit: false,
        latencyMs,
        guardrailTriggered: violation,
        chunks: [],
        attempts: [],
        promptTokensEst: 0,
        completionTokensEst: 0,
      };
    }
    return response;
  }

  // Tahap 2: Response Cache lookup (0 token, respons instan).
  const cacheKey = buildCacheKey(cleanQuestion, config);
  if (config.cacheEnabled && !bypassCache) {
    const { rows: cacheRows } = await db.query(
      `SELECT answer, matched, provider, model
       FROM llm_cache
       WHERE cache_key = $1 AND expires_at > NOW()
       LIMIT 1`,
      [cacheKey],
    );
    if (cacheRows[0]) {
      const cached = cacheRows[0];
      const latencyMs = Date.now() - startedAt;
      void db.query('UPDATE llm_cache SET hits = hits + 1 WHERE cache_key = $1', [cacheKey]).catch(() => {});
      void logUsage({
        source,
        questionPreview: cleanQuestion,
        provider: cached.provider,
        model: cached.model,
        cacheHit: true,
        ragChunksUsed: 0,
        promptTokensEst: 0,
        completionTokensEst: 0,
        latencyMs,
        status: 'ok',
      });

      const response = {
        matched: Boolean(cached.matched),
        outOfScope: false,
        faqId: null,
        answer: cached.answer,
        contactPerson,
        provider: cached.provider,
        model: cached.model,
      };
      if (includeDebug) {
        response.debug = {
          cacheHit: true,
          latencyMs,
          guardrailTriggered: null,
          chunks: [],
          attempts: [{ label: 'cache', status: 'hit' }],
          promptTokensEst: 0,
          completionTokensEst: 0,
        };
      }
      return response;
    }
  }

  // Tahap 3: Pengumpulan konteks RAG (PDF/teks) dan FAQ resmi sesuai toggle dashboard.
  let ragChunks = [];
  if (config.ragEnabled) {
    try {
      ragChunks = await retrieveRelevantChunks(cleanQuestion, config);
    } catch (err) {
      console.error('[assistant] Gagal mengambil chunk RAG:', err.message);
    }
  }
  const faqItems = config.useFaqContext ? faqRes.rows : [];
  const { systemPrompt, userPrompt } = buildGroundedPrompts({
    question: cleanQuestion,
    ragChunks,
    faqItems,
    contactPerson,
    config,
  });

  // Tahap 4: Eksekusi Primary LLM & Fallback Chain.
  const targets = buildLlmTargets(config);
  const attempts = [];
  let lastError = null;

  for (let i = 0; i < targets.length; i += 1) {
    const target = targets[i];
    const t0 = Date.now();
    try {
      const llmOut = await generateChatCompletion({
        providerType: target.providerType,
        baseUrl: target.baseUrl,
        apiKey: target.apiKey,
        model: target.model,
        systemPrompt,
        userPrompt,
        temperature: config.temperature,
        maxTokens: config.maxTokens,
        timeoutMs: config.timeoutMs,
      });
      const parsed = parseAssistantOutput(llmOut.text);
      const latencyMs = Date.now() - startedAt;

      attempts.push({
        label: target.label,
        provider: target.provider,
        model: llmOut.model,
        status: 'ok',
        latencyMs: Date.now() - t0,
      });

      if (config.cacheEnabled) {
        const expiresAt = new Date(Date.now() + Number(config.cacheTtlSeconds || 3600) * 1000);
        void db
          .query(
            `INSERT INTO llm_cache (cache_key, question, answer, matched, provider, model, hits, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6, 0, $7)
             ON CONFLICT (cache_key) DO UPDATE SET
               answer = EXCLUDED.answer,
               matched = EXCLUDED.matched,
               provider = EXCLUDED.provider,
               model = EXCLUDED.model,
               expires_at = EXCLUDED.expires_at`,
            [cacheKey, cleanQuestion, parsed.answer, parsed.matched, target.provider, llmOut.model, expiresAt],
          )
          .catch((err) => console.error('[llm-cache] Gagal menyimpan cache:', err.message));
      }

      void logUsage({
        source,
        questionPreview: cleanQuestion,
        provider: target.provider,
        model: llmOut.model,
        cacheHit: false,
        ragChunksUsed: ragChunks.length,
        promptTokensEst: llmOut.promptTokens,
        completionTokensEst: llmOut.completionTokens,
        latencyMs,
        status: i === 0 ? 'ok' : 'fallback',
        errorMessage: i > 0 && lastError ? lastError : null,
      });

      const response = {
        matched: parsed.matched,
        outOfScope: false,
        faqId: null,
        answer: parsed.answer,
        contactPerson,
        provider: target.provider,
        model: llmOut.model,
      };
      if (includeDebug) {
        response.debug = {
          cacheHit: false,
          latencyMs,
          guardrailTriggered: null,
          chunks: ragChunks,
          attempts,
          promptTokensEst: llmOut.promptTokens,
          completionTokensEst: llmOut.completionTokens,
        };
      }
      return response;
    } catch (err) {
      lastError = err.message;
      attempts.push({
        label: target.label,
        provider: target.provider,
        model: target.model,
        status: 'error',
        error: err.message,
        latencyMs: Date.now() - t0,
      });
      console.error(`[assistant] Target LLM '${target.label}' (${target.model}) gagal:`, err.message);
    }
  }

  // Tahap 5: Fallback akhir ke pencocokan keyword FAQ lokal (bila diaktifkan).
  const latencyMs = Date.now() - startedAt;
  if (config.fallbackToLocalFaq) {
    const localResult = matchLocalFaq(cleanQuestion, faqRes.rows, contactPerson);
    void logUsage({
      source,
      questionPreview: cleanQuestion,
      provider: 'local-faq',
      model: null,
      cacheHit: false,
      ragChunksUsed: ragChunks.length,
      promptTokensEst: 0,
      completionTokensEst: 0,
      latencyMs,
      status: targets.length > 0 ? 'fallback' : 'ok',
      errorMessage: lastError,
    });
    const response = {
      ...localResult,
      provider: 'local-faq',
      model: null,
    };
    if (includeDebug) {
      response.debug = {
        cacheHit: false,
        latencyMs,
        guardrailTriggered: null,
        chunks: ragChunks,
        attempts: [...attempts, { label: 'local-faq', status: 'ok' }],
        promptTokensEst: 0,
        completionTokensEst: 0,
      };
    }
    return response;
  }

  void logUsage({
    source,
    questionPreview: cleanQuestion,
    provider: 'unavailable',
    model: null,
    cacheHit: false,
    ragChunksUsed: ragChunks.length,
    promptTokensEst: 0,
    completionTokensEst: 0,
    latencyMs,
    status: 'error',
    errorMessage: lastError || 'Tidak ada model LLM aktif yang dapat dihubungi.',
  });

  const unavailableResponse = {
    matched: false,
    outOfScope: false,
    faqId: null,
    answer:
      'Layanan asisten sedang mengalami gangguan sementara. Silakan hubungi narahubung resmi panitia untuk bantuan lebih lanjut.',
    contactPerson,
    provider: 'unavailable',
    model: null,
  };
  if (includeDebug) {
    unavailableResponse.debug = {
      cacheHit: false,
      latencyMs,
      guardrailTriggered: null,
      chunks: ragChunks,
      attempts,
      promptTokensEst: 0,
      completionTokensEst: 0,
    };
  }
  return unavailableResponse;
};

module.exports = { askMokaAssistant, PERSONAL_STATUS_REGEX, checkGuardrailViolation };
