// Layanan AI CV Summary (ATS Read-Only) terpadu menggunakan konfigurasi LLM Dashboard (Port 4001).
// CATATAN PENTING: Tidak memakai Knowledge Base RAG chatbot dan tidak membaca GEMINI_* dari backend/.env.
const env = require('../config/env');
const { extractPdfText } = require('./rag.service');
const { generateChatCompletion, parseAtsSummaryOutput } = require('../utils/llmClient');
const { getLlmConfig, logUsage } = require('./llmConfig.service');

// Gunakan batas ukuran dokumen server (default 5 MB) tanpa membaca konfigurasi LLM dari .env.
const MAX_CV_BYTES = env.maxDocumentSizeBytes;
const MAX_CV_TEXT_CHARS = 12000;
const IMAGE_CV_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Susun daftar target LLM khusus CV Summary dari konfigurasi dashboard saja (primary + fallback opsional).
const buildAtsTargets = (config) => {
  const targets = [];
  const isLocalHost = (url) => /^https?:\/\/(localhost|127\.0\.0\.1|\[\:\:1\])/i.test(String(url || ''));

  const primaryModel = String(config.atsModelOverride || config.selectedModel || '').trim();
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

// Cek cepat apakah AI CV Summary aktif dan memiliki minimal 1 model di dashboard.
const isUnifiedAtsEnabled = async () => {
  const config = await getLlmConfig({ includeSecrets: true });
  return Boolean(config.atsEnabled && buildAtsTargets(config).length > 0);
};

// Bangun prompt ketat ATS MOKA (tanpa skor, ranking, atau keputusan kelulusan, dan tanpa konteks RAG).
const buildAtsPrompts = ({ application, cvExtractedText, cvMode }) => {
  const systemPrompt = [
    'Anda adalah asisten peninjauan berkas untuk panitia Mojang Jajaka Kabupaten Bogor.',
    'Susun ringkasan personal singkat, faktual, dan objektif dalam Bahasa Indonesia hanya dari biodata pendaftaran dan isi CV peserta yang diberikan.',
    'ATURAN WAJIB (ketat):',
    '1. DILARANG memberikan skor angka, persentase kecocokan, peringkat/ranking, atau rekomendasi lolos/tidak lolos.',
    '2. Cantumkan informasi faktual seperti kategori, usia/tanggal lahir, domisili/kecamatan, tinggi badan (cm), berat badan (kg), pendidikan/aktivitas, serta poin pengalaman/prestasi dari CV bila tersedia.',
    '3. Jangan mengarang fakta yang tidak ada pada biodata atau CV.',
    '4. Kembalikan HANYA JSON murni tanpa teks tambahan dengan format:',
    '{"summaryText": "paragraf ringkasan 2-4 kalimat", "highlights": ["poin 1", "poin 2", "poin 3"]}',
  ].join('\n');

  const biodataJson = JSON.stringify({
    nama: application.full_name || null,
    kategori: application.category || null,
    tanggalLahir: application.birth_date || null,
    tinggiCm: application.height || null,
    beratKg:
      application.weight !== null && application.weight !== undefined ? Number(application.weight) : null,
    kecamatan: application.district || null,
    pendidikan: application.education || null,
  });

  const sections = [`Data Pendaftaran Peserta:\n${biodataJson}`];

  if (cvExtractedText) {
    sections.push(`Isi Teks CV Peserta:\n${cvExtractedText}`);
  } else if (cvMode === 'pdf-scan-empty') {
    sections.push(
      'Catatan CV: Lampiran CV berupa PDF tanpa lapisan teks terbaca (kemungkinan hasil scan gambar). Susun ringkasan dari biodata yang tersedia dan sarankan panitia meninjau berkas CV asli.',
    );
  } else if (cvMode === 'image-vision') {
    sections.push(
      'Catatan CV: Berkas CV peserta dilampirkan sebagai gambar. Ekstrak fakta relevan seperti pengalaman, organisasi, dan prestasi dari gambar tersebut.',
    );
  } else if (cvMode === 'image-fallback-text') {
    sections.push(
      'Catatan CV: Berkas CV peserta berupa gambar namun model aktif hanya memproses teks. Susun ringkasan objektif dari biodata yang tersedia dan ingatkan panitia meninjau berkas CV asli.',
    );
  } else {
    sections.push('Catatan CV: Belum ada berkas CV yang dapat dibaca pada sistem.');
  }

  return { systemPrompt, userPrompt: sections.join('\n\n---\n\n') };
};

// Hasilkan ringkasan personal ATS read-only memakai konfigurasi LLM dashboard (tanpa RAG).
// Mengembalikan null bila toggle ATS dimatikan atau belum ada model aktif di dashboard (caller pakai fallback lokal).
const summarizeCandidateWithUnifiedLlm = async ({ application, cvFile = null, loadCvFile = null }) => {
  const config = await getLlmConfig({ includeSecrets: true });
  if (!config.atsEnabled) {
    return null;
  }

  const targets = buildAtsTargets(config);
  if (targets.length === 0) {
    return null;
  }

  let effectiveCv = cvFile;
  if (!effectiveCv && typeof loadCvFile === 'function') {
    effectiveCv = await loadCvFile();
  }

  let cvExtractedText = '';
  let imageAttachment = null;
  let cvMode = 'biodata-only';
  let cvAttached = false;

  if (
    effectiveCv?.buffer &&
    effectiveCv.buffer.length > 0 &&
    effectiveCv.buffer.length <= MAX_CV_BYTES
  ) {
    if (effectiveCv.mimeType === 'application/pdf') {
      cvAttached = true;
      try {
        const extracted = await extractPdfText(effectiveCv.buffer);
        if (extracted.text && extracted.text.length >= 20) {
          cvExtractedText = extracted.text.slice(0, MAX_CV_TEXT_CHARS);
          cvMode = 'pdf-text';
        } else {
          cvMode = 'pdf-scan-empty';
        }
      } catch (err) {
        console.error('[ats-llm] Gagal mengekstrak teks PDF CV:', err.message);
        cvMode = 'pdf-scan-empty';
      }
    } else if (IMAGE_CV_MIMES.has(effectiveCv.mimeType)) {
      cvAttached = true;
      imageAttachment = {
        mimeType: effectiveCv.mimeType,
        base64Data: effectiveCv.buffer.toString('base64'),
      };
      cvMode = 'image-vision';
    }
  }

  const startedAt = Date.now();
  const timeoutMs = Math.min(Math.max(Number(config.timeoutMs) || 15000, 25000), 60000);
  const maxTokens = Math.max(Number(config.maxTokens) || 512, 512);
  let lastError = null;

  for (let idx = 0; idx < targets.length; idx += 1) {
    const target = targets[idx];
    const attemptModes = imageAttachment
      ? [
          { mode: 'image-vision', image: imageAttachment },
          { mode: 'image-fallback-text', image: null },
        ]
      : [{ mode: cvMode, image: null }];

    for (const attempt of attemptModes) {
      try {
        const { systemPrompt, userPrompt } = buildAtsPrompts({
          application,
          cvExtractedText,
          cvMode: attempt.mode,
        });
        const out = await generateChatCompletion({
          providerType: target.providerType,
          baseUrl: target.baseUrl,
          apiKey: target.apiKey,
          model: target.model,
          systemPrompt,
          userPrompt,
          imageAttachment: attempt.image,
          temperature: 0.2,
          maxTokens,
          timeoutMs,
        });
        const parsed = parseAtsSummaryOutput(out.text);
        const latencyMs = Date.now() - startedAt;

        void logUsage({
          source: 'ats',
          questionPreview: `ATS CV: ${application.full_name || application.id}`,
          provider: target.provider,
          model: out.model,
          cacheHit: false,
          ragChunksUsed: 0,
          promptTokensEst: out.promptTokens,
          completionTokensEst: out.completionTokens,
          latencyMs,
          status: idx === 0 && attempt.mode !== 'image-fallback-text' ? 'ok' : 'fallback',
          errorMessage: attempt.mode === 'image-fallback-text' && lastError ? lastError : null,
        });

        return {
          summaryText: parsed.summaryText,
          highlights: parsed.highlights,
          provider: target.provider,
          model: out.model,
          cvAttached,
          cvMode: attempt.mode,
        };
      } catch (err) {
        lastError = err.message;
        console.error(
          `[ats-llm] Target '${target.label}' (${target.model}, mode=${attempt.mode}) gagal:`,
          err.message,
        );
      }
    }
  }

  void logUsage({
    source: 'ats',
    questionPreview: `ATS CV: ${application.full_name || application.id}`,
    provider: 'fallback-template',
    model: null,
    cacheHit: false,
    ragChunksUsed: 0,
    promptTokensEst: 0,
    completionTokensEst: 0,
    latencyMs: Date.now() - startedAt,
    status: 'error',
    errorMessage: lastError || 'Gagal memanggil LLM untuk ringkasan CV.',
  });

  throw new Error(lastError || 'Gagal menghasilkan ringkasan CV dengan LLM dashboard.');
};

module.exports = {
  isUnifiedAtsEnabled,
  summarizeCandidateWithUnifiedLlm,
  buildAtsTargets,
};
