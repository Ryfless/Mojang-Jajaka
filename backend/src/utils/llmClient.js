// Klien LLM universal berbasis native fetch (OpenAI-compatible seperti 9Router/OpenRouter/Groq/Ollama + Gemini Native).
// Dipakai oleh: src/services/{assistantLlm,rag}.service.js dan src/admin-llm/adminLlm.routes.js.
const HttpError = require('./httpError');

const DEFAULT_GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

// Normalisasi Base URL (hapus trailing slash dan pastikan protokol http/https).
const normalizeBaseUrl = (baseUrl) => {
  const trimmed = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new HttpError(400, 'Base URL provider belum diisi.');
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new HttpError(400, 'Base URL harus diawali http:// atau https://');
  }
  return trimmed;
};

// Estimasi jumlah token kasar (~4 karakter per token) bila provider tidak mengirim objek usage.
const estimateTokens = (text) => {
  const len = String(text || '').length;
  return len === 0 ? 0 : Math.max(1, Math.ceil(len / 4));
};

// Gabungkan pesan teks dari pilihan respons OpenAI-compatible (string atau array multipart).
const extractOpenAiMessageText = (content) => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text || ''))
      .join('');
  }
  return '';
};

// Parsing respons error HTTP dari provider menjadi pesan ringkas.
const readErrorSnippet = async (res) => {
  const raw = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(raw);
    const msg = parsed?.error?.message || parsed?.message || raw;
    return String(msg).slice(0, 240);
  } catch {
    return raw.slice(0, 240);
  }
};

// Ambil daftar model otomatis dari endpoint /models (OpenAI-compatible atau Gemini Native).
const fetchAvailableModels = async ({
  providerType = 'openai_compatible',
  baseUrl = '',
  apiKey = '',
  timeoutMs = 10000,
}) => {
  const clampedTimeout = Math.min(Math.max(Number(timeoutMs) || 10000, 3000), 30000);

  if (providerType === 'gemini') {
    if (!apiKey) {
      throw new HttpError(400, 'API Key Gemini wajib diisi untuk mengambil daftar model.');
    }
    const endpoint = `${DEFAULT_GEMINI_BASE}/models?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'GET',
      signal: AbortSignal.timeout(clampedTimeout),
    });
    if (!res.ok) {
      const detail = await readErrorSnippet(res);
      throw new HttpError(502, `Gagal mengambil model Gemini (${res.status}): ${detail}`);
    }
    const data = await res.json();
    const list = Array.isArray(data?.models) ? data.models : [];
    const seen = new Set();
    const models = [];
    for (const item of list) {
      const methods = Array.isArray(item.supportedGenerationMethods)
        ? item.supportedGenerationMethods
        : [];
      const supportsChat = methods.includes('generateContent');
      const supportsEmbed = methods.includes('embedContent');
      if (!supportsChat && !supportsEmbed) continue;
      const id = String(item.name || '').replace(/^models\//, '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      models.push({
        id,
        label: item.displayName ? `${id} (${item.displayName})` : id,
        ownedBy: 'google',
        capability: supportsEmbed && !supportsChat ? 'embedding' : 'chat',
      });
    }
    models.sort((a, b) => a.id.localeCompare(b.id));
    return models;
  }

  const normalized = normalizeBaseUrl(baseUrl);
  const endpoint = `${normalized}/models`;
  const headers = { Accept: 'application/json' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const res = await fetch(endpoint, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(clampedTimeout),
  });
  if (!res.ok) {
    const detail = await readErrorSnippet(res);
    throw new HttpError(502, `Gagal mengambil model dari ${endpoint} (${res.status}): ${detail}`);
  }

  const data = await res.json();
  const rawList = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
  const seen = new Set();
  const models = [];
  for (const item of rawList) {
    const id = String(item?.id || item?.name || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push({
      id,
      label: id,
      ownedBy: String(item?.owned_by || item?.provider || 'router'),
      capability: /embed/i.test(id) ? 'embedding' : 'chat',
    });
  }
  models.sort((a, b) => a.id.localeCompare(b.id));
  return models;
};

// Parse respons /chat/completions OpenAI-compatible baik format JSON standar maupun SSE (data: {...}).
const parseOpenAiChatBody = (rawBody, fallbackModel) => {
  const trimmed = String(rawBody || '').trim();
  if (!trimmed) {
    throw new Error('Provider LLM mengembalikan respons kosong.');
  }

  // Banyak router (seperti 9Router ag/*) mengirim Server-Sent Events (data: ...).
  if (/^data:/m.test(trimmed)) {
    let fullText = '';
    let resolvedModel = fallbackModel;
    let usage = null;

    for (const line of trimmed.split(/\r?\n/)) {
      const cleanLine = line.trim();
      if (!cleanLine.startsWith('data:')) continue;
      const payload = cleanLine.replace(/^data:\s*/, '').trim();
      if (!payload || payload === '[DONE]') continue;

      let chunk;
      try {
        chunk = JSON.parse(payload);
      } catch {
        continue;
      }

      if (chunk?.error) {
        const msg = chunk.error.message || JSON.stringify(chunk.error);
        throw new Error(`Provider stream error: ${msg}`);
      }

      const deltaContent = chunk?.choices?.[0]?.delta?.content;
      const messageContent = chunk?.choices?.[0]?.message?.content;
      const geminiParts = chunk?.candidates?.[0]?.content?.parts;

      if (deltaContent !== undefined && deltaContent !== null) {
        fullText += extractOpenAiMessageText(deltaContent);
      } else if (messageContent !== undefined && messageContent !== null) {
        fullText += extractOpenAiMessageText(messageContent);
      } else if (Array.isArray(geminiParts)) {
        fullText += geminiParts.map((p) => p?.text || '').join('');
      }

      if (chunk?.model) resolvedModel = chunk.model;
      if (chunk?.usage) usage = chunk.usage;
      else if (chunk?.usageMetadata) usage = chunk.usageMetadata;
    }

    return {
      text: fullText.trim(),
      model: resolvedModel || fallbackModel,
      usage: usage || {},
    };
  }

  const data = JSON.parse(trimmed);
  if (data?.error) {
    const msg = data.error.message || JSON.stringify(data.error);
    throw new Error(`Provider error: ${msg}`);
  }
  const content = data?.choices?.[0]?.message?.content;
  const text = extractOpenAiMessageText(content).trim();
  return {
    text,
    model: data?.model || fallbackModel,
    usage: data?.usage || {},
  };
};

// Kirim prompt chat completion ke provider aktif (OpenAI-compatible atau Gemini Native), opsional dengan lampiran gambar.
const generateChatCompletion = async ({
  providerType = 'openai_compatible',
  baseUrl = '',
  apiKey = '',
  model = '',
  systemPrompt = '',
  userPrompt = '',
  imageAttachment = null,
  temperature = 0.15,
  maxTokens = 512,
  timeoutMs = 15000,
}) => {
  const cleanModel = String(model || '').trim();
  if (!cleanModel) {
    throw new Error('Model LLM belum dipilih.');
  }
  const clampedTimeout = Math.min(Math.max(Number(timeoutMs) || 15000, 3000), 60000);
  const temp = Math.min(Math.max(Number(temperature) || 0, 0), 2);
  const maxOut = Math.min(Math.max(Math.round(Number(maxTokens) || 512), 64), 4096);
  const hasImage = Boolean(imageAttachment?.base64Data && imageAttachment?.mimeType);
  const imageTokenBonus = hasImage ? 260 : 0;

  if (providerType === 'gemini') {
    if (!apiKey) {
      throw new Error('API Key Gemini belum dikonfigurasi.');
    }
    const endpoint = `${DEFAULT_GEMINI_BASE}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const userParts = [{ text: String(userPrompt || '') }];
    if (hasImage) {
      userParts.push({
        inline_data: {
          mime_type: imageAttachment.mimeType,
          data: imageAttachment.base64Data,
        },
      });
    }
    const body = {
      contents: [{ role: 'user', parts: userParts }],
      generationConfig: {
        temperature: temp,
        maxOutputTokens: maxOut,
      },
    };
    if (systemPrompt && systemPrompt.trim()) {
      body.systemInstruction = { parts: [{ text: systemPrompt.trim() }] };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(clampedTimeout),
    });
    if (!res.ok) {
      const detail = await readErrorSnippet(res);
      throw new Error(`Gemini (${res.status}): ${detail}`);
    }
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p) => p?.text || '').join('').trim();
    if (!text) {
      throw new Error('Gemini mengembalikan respons kosong.');
    }
    const usage = data?.usageMetadata || {};
    return {
      text,
      model: cleanModel,
      promptTokens:
        Number(usage.promptTokenCount) || estimateTokens(`${systemPrompt}\n${userPrompt}`) + imageTokenBonus,
      completionTokens: Number(usage.candidatesTokenCount) || estimateTokens(text),
    };
  }

  const normalized = normalizeBaseUrl(baseUrl);
  const endpoint = `${normalized}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  const messages = [];
  if (systemPrompt && systemPrompt.trim()) {
    messages.push({ role: 'system', content: systemPrompt.trim() });
  }
  const userContent = hasImage
    ? [
        { type: 'text', text: String(userPrompt || '') },
        {
          type: 'image_url',
          image_url: { url: `data:${imageAttachment.mimeType};base64,${imageAttachment.base64Data}` },
        },
      ]
    : String(userPrompt || '');
  messages.push({ role: 'user', content: userContent });

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: cleanModel,
      messages,
      temperature: temp,
      max_tokens: maxOut,
      stream: false,
    }),
    signal: AbortSignal.timeout(clampedTimeout),
  });
  if (!res.ok) {
    const detail = await readErrorSnippet(res);
    throw new Error(`LLM OpenAI-compat (${res.status}): ${detail}`);
  }
  const rawBody = await res.text();
  const parsedBody = parseOpenAiChatBody(rawBody, cleanModel);
  if (!parsedBody.text) {
    throw new Error('Provider LLM mengembalikan respons kosong.');
  }
  const usage = parsedBody.usage || {};
  return {
    text: parsedBody.text,
    model: parsedBody.model,
    promptTokens:
      Number(usage.prompt_tokens || usage.promptTokenCount) ||
      estimateTokens(`${systemPrompt}\n${userPrompt}`) + imageTokenBonus,
    completionTokens:
      Number(usage.completion_tokens || usage.candidatesTokenCount) ||
      estimateTokens(parsedBody.text),
  };
};

// Hasilkan vektor embedding untuk mode Semantic / Hybrid RRF opsional.
const generateEmbedding = async ({
  providerType = 'openai_compatible',
  baseUrl = '',
  apiKey = '',
  model = '',
  text = '',
  timeoutMs = 12000,
}) => {
  const cleanModel = String(model || '').trim();
  const input = String(text || '').trim();
  if (!cleanModel) throw new Error('Model embedding belum dikonfigurasi.');
  if (!input) throw new Error('Teks embedding kosong.');
  const clampedTimeout = Math.min(Math.max(Number(timeoutMs) || 12000, 3000), 30000);

  if (providerType === 'gemini') {
    if (!apiKey) throw new Error('API Key embedding Gemini belum diisi.');
    const endpoint = `${DEFAULT_GEMINI_BASE}/models/${encodeURIComponent(cleanModel)}:embedContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: { parts: [{ text: input }] },
      }),
      signal: AbortSignal.timeout(clampedTimeout),
    });
    if (!res.ok) {
      const detail = await readErrorSnippet(res);
      throw new Error(`Gemini Embedding (${res.status}): ${detail}`);
    }
    const data = await res.json();
    const values = data?.embedding?.values;
    if (!Array.isArray(values) || values.length === 0) {
      throw new Error('Vektor embedding Gemini kosong.');
    }
    return values.map(Number);
  }

  const normalized = normalizeBaseUrl(baseUrl);
  const endpoint = `${normalized}/embeddings`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: cleanModel,
      input,
    }),
    signal: AbortSignal.timeout(clampedTimeout),
  });
  if (!res.ok) {
    const detail = await readErrorSnippet(res);
    throw new Error(`Embedding API (${res.status}): ${detail}`);
  }
  const data = await res.json();
  const vec = data?.data?.[0]?.embedding;
  if (!Array.isArray(vec) || vec.length === 0) {
    throw new Error('Vektor embedding OpenAI-compatible kosong.');
  }
  return vec.map(Number);
};

// Parse output JSON { matched, answer } secara toleran agar model lokal/router yang menjawab teks biasa tetap berjalan.
const parseAssistantOutput = (rawText) => {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  if (!cleaned) {
    throw new Error('Jawaban LLM kosong.');
  }

  // Coba parse JSON murni atau ekstrak blok JSON pertama jika diapit kalimat pengantar.
  const tryCandidates = [cleaned];
  const braceStart = cleaned.indexOf('{');
  const braceEnd = cleaned.lastIndexOf('}');
  if (braceStart >= 0 && braceEnd > braceStart) {
    const slice = cleaned.slice(braceStart, braceEnd + 1);
    if (slice !== cleaned) tryCandidates.push(slice);
  }

  for (const candidate of tryCandidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed.answer === 'string' && parsed.answer.trim()) {
        return {
          matched: parsed.matched !== false,
          answer: parsed.answer.trim(),
        };
      }
    } catch {
      // Lanjut ke kandidat berikutnya / fallback teks biasa.
    }
  }

  const outOfScopeHint = /(belum tersedia|tidak tersedia|tidak ditemukan|di luar informasi|tidak memiliki informasi)/i.test(
    cleaned,
  );
  return {
    matched: !outOfScopeHint,
    answer: cleaned.replace(/^["']|["']$/g, '').trim(),
  };
};

// Parse output JSON ATS { summaryText, highlights } secara toleran (mendukung fallback teks biasa).
const parseAtsSummaryOutput = (rawText) => {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  if (!cleaned) {
    throw new Error('Ringkasan ATS dari LLM kosong.');
  }

  const tryCandidates = [cleaned];
  const braceStart = cleaned.indexOf('{');
  const braceEnd = cleaned.lastIndexOf('}');
  if (braceStart >= 0 && braceEnd > braceStart) {
    const slice = cleaned.slice(braceStart, braceEnd + 1);
    if (slice !== cleaned) tryCandidates.push(slice);
  }

  for (const candidate of tryCandidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed.summaryText === 'string' && parsed.summaryText.trim()) {
        const highlights = Array.isArray(parsed.highlights)
          ? parsed.highlights
              .filter((item) => typeof item === 'string' && item.trim())
              .map((item) => item.trim())
              .slice(0, 8)
          : [];
        return { summaryText: parsed.summaryText.trim(), highlights };
      }
    } catch {
      // Lanjut ke kandidat berikutnya / fallback teks biasa.
    }
  }

  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const bulletLines = [];
  const proseLines = [];
  for (const line of lines) {
    if (/^(?:[-*•]|\d+[.)])\s+/.test(line)) {
      bulletLines.push(line.replace(/^(?:[-*•]|\d+[.)])\s+/, '').trim());
    } else {
      proseLines.push(line);
    }
  }

  const summaryText = proseLines.length > 0 ? proseLines.join(' ') : cleaned;
  return {
    summaryText: summaryText.trim(),
    highlights: bulletLines.filter(Boolean).slice(0, 8),
  };
};

module.exports = {
  normalizeBaseUrl,
  estimateTokens,
  fetchAvailableModels,
  generateChatCompletion,
  generateEmbedding,
  parseAssistantOutput,
  parseAtsSummaryOutput,
};
