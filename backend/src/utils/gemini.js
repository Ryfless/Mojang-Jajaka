// Klien opsional Google Gemini API untuk membuat ringkasan personal ATS read-only dari biodata & berkas CV.
// Memakai: src/config/env.js; dipakai oleh: src/services/extra.service.js.
const env = require('../config/env');

// Selaraskan batas ukuran lampiran CV inline Gemini dengan batas upload dokumen server (default 5 MB).
const MAX_INLINE_CV_BYTES = env.maxDocumentSizeBytes;
const INLINE_CV_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

// Cek apakah GEMINI_API_KEY sudah dikonfigurasi di backend/.env.
const isGeminiEnabled = () => Boolean(env.gemini.apiKey);

// Bersihkan pembungkus markdown code fence dari respons JSON Gemini bila ada.
const parseGeminiJson = (rawText) => {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  if (!parsed || typeof parsed.summaryText !== 'string' || !parsed.summaryText.trim()) {
    throw new Error('Format JSON ringkasan Gemini tidak lengkap.');
  }
  const highlights = Array.isArray(parsed.highlights)
    ? parsed.highlights.filter((item) => typeof item === 'string' && item.trim()).slice(0, 8)
    : [];
  return { summaryText: parsed.summaryText.trim(), highlights };
};

// Minta ringkasan personal peserta (tanpa skor, ranking, atau keputusan kelulusan) ke Gemini API (<= 30 dtk).
const summarizeCandidateWithGemini = async ({ application, cvFile = null }) => {
  if (!isGeminiEnabled()) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi.');
  }

  const prompt = [
    'Anda adalah asisten peninjauan berkas untuk panitia Mojang Jajaka Kabupaten Bogor.',
    'Buat ringkasan personal singkat dan objektif dalam Bahasa Indonesia dari data pendaftaran berikut' +
      (cvFile ? ' serta lampiran CV peserta.' : '.'),
    'ATURAN WAJIB (ketat):',
    '1. DILARANG memberikan skor angka, persentase kecocokan, peringkat/ranking, atau rekomendasi lolos/tidak lolos.',
    '2. Cantumkan informasi faktual yang tersedia seperti kategori, usia/domisili, tinggi badan (cm), berat badan (kg), pendidikan/aktivitas, dan poin keunggulan dari CV.',
    '3. Kembalikan HANYA JSON murni tanpa teks tambahan dengan format:',
    '{"summaryText": "paragraf ringkasan 2-4 kalimat", "highlights": ["poin 1", "poin 2", "poin 3"]}',
    '',
    'Data Pendaftaran:',
    JSON.stringify({
      nama: application.full_name || null,
      kategori: application.category || null,
      tanggalLahir: application.birth_date || null,
      tinggiCm: application.height || null,
      beratKg: application.weight !== null && application.weight !== undefined ? Number(application.weight) : null,
      kecamatan: application.district || null,
      pendidikan: application.education || null,
    }),
  ].join('\n');

  const parts = [{ text: prompt }];
  if (
    cvFile?.buffer &&
    cvFile.buffer.length > 0 &&
    cvFile.buffer.length <= MAX_INLINE_CV_BYTES &&
    INLINE_CV_MIMES.has(cvFile.mimeType)
  ) {
    parts.push({
      inline_data: {
        mime_type: cvFile.mimeType,
        data: cvFile.buffer.toString('base64'),
      },
    });
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.gemini.model)}:generateContent?key=${encodeURIComponent(env.gemini.apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(env.gemini.timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API gagal (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const textOut = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = parseGeminiJson(textOut);
  return { ...parsed, model: env.gemini.model };
};

// Jawab pertanyaan MOKA Assistant berbasis FAQ resmi menggunakan Gemini (tanpa mengarang aturan/keputusan).
const answerFaqWithGemini = async ({ question, faqItems = [], contactPerson = null }) => {
  if (!isGeminiEnabled()) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi.');
  }

  const faqContext = faqItems
    .map((item, idx) => `${idx + 1}. Q: ${item.question}\n   A: ${item.answer}`)
    .join('\n');

  const cpText = contactPerson
    ? `${contactPerson.name || 'Panitia MOKA'} (${contactPerson.info || 'kanal resmi panitia'})`
    : 'Contact Person resmi panitia MOKA';

  const prompt = [
    'Anda adalah MOKA Assistant untuk portal pendaftaran Mojang Jajaka Kabupaten Bogor.',
    'ATURAN WAJIB (ketat):',
    '1. Jawab HANYA berdasarkan daftar FAQ resmi di bawah ini. Dilarang mengarang aturan, jadwal, kuota, atau persyaratan baru.',
    '2. Dilarang menyatakan status kelulusan pribadi, hasil seleksi individu, atau menggantikan keputusan panitia.',
    `3. Jika pertanyaan berada di luar daftar FAQ resmi, set "matched": false, nyatakan dengan sopan bahwa informasi tersebut belum tersedia, dan arahkan ke ${cpText}.`,
    '4. Gunakan Bahasa Indonesia yang ramah, jelas, dan ringkas (1–4 kalimat).',
    '5. Kembalikan HANYA JSON murni tanpa teks tambahan:',
    '{"matched": true, "answer": "jawaban singkat"}',
    '',
    'Daftar FAQ Resmi:',
    faqContext || '(Belum ada FAQ aktif)',
    '',
    `Pertanyaan Pengguna: ${String(question || '').trim()}`,
  ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.gemini.chatModel)}:generateContent?key=${encodeURIComponent(env.gemini.apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(env.gemini.chatTimeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini Chat API gagal (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  if (!parsed || typeof parsed.answer !== 'string' || !parsed.answer.trim()) {
    throw new Error('Format JSON jawaban chatbot Gemini tidak lengkap.');
  }
  return {
    matched: Boolean(parsed.matched),
    answer: parsed.answer.trim(),
    model: env.gemini.chatModel,
  };
};

module.exports = { isGeminiEnabled, summarizeCandidateWithGemini, answerFaqWithGemini };
