// Logika bisnis Tema/Branding, ATS Read-Only, FAQ Guardrail MOKA Assistant, dan Retensi Data UU PDP.
// Dipanggil oleh: src/controllers/extra.controller.js; memakai: db.js, httpError.js, policy.js, storage.js, gemini.js, mokaMapper.js, moka.constants.js.
const crypto = require('crypto');

const db = require('../config/db');
const HttpError = require('../utils/httpError');
const storage = require('../utils/storage');
const {
  isGeminiEnabled,
  summarizeCandidateWithGemini,
  answerFaqWithGemini,
} = require('../utils/gemini');
const { getSystemSettings } = require('../utils/policy');
const { mapSettings } = require('../utils/mokaMapper');
const { DEFAULT_THEME, THEME_PRESETS, resolveTheme, computeAgeYears } = require('../constants/moka.constants');

const DEFAULT_REGISTRATION_NOTE =
  'Pendaftaran Mojang Jajaka Kabupaten Bogor periode berjalan. Pastikan seluruh data dan 5 dokumen wajib telah lengkap sebelum menekan Kirim.';
const ATS_DISCLAIMER = 'Alat Bantu Peninjauan — Bukan Keputusan Resmi';

// Pola pertanyaan personal/status kelulusan yang wajib ditolak chatbot (FR-4.7.4, FR-4.7.5).
const PERSONAL_STATUS_REGEX =
  /(apakah\s+(saya|aku)|status\s+(saya|aku|pendaftaran\s+saya)|kelulusan\s+(saya|aku)|saya\s+(lolos|diterima|gagal|ditolak)|nilai\s+saya|siapa\s+pemenang|umumkan\s+pemenang)/i;

// Ambil konfigurasi tema publik & 4 preset palet warna resmi.
const getPublicTheme = async () => {
  const settings = await getSystemSettings();
  return {
    theme: resolveTheme(settings.theme),
    eventYear: settings.event_year || DEFAULT_THEME.eventYear,
    registrationNote: settings.registration_note || DEFAULT_REGISTRATION_NOTE,
    presets: THEME_PRESETS,
    updatedAt: settings.updated_at || null,
  };
};

// Simpan pembaruan tema, warna kustom, eventYear, dan catatan periode (FR-4.8.1 – FR-4.8.9).
const updateThemeSettings = async (actorId, payload) => {
  const current = await getSystemSettings();
  const currentTheme = resolveTheme(current.theme);
  const { registrationNote, ...themePatch } = payload;
  const nextTheme = resolveTheme({ ...currentTheme, ...themePatch });
  const nextNote =
    registrationNote !== undefined ? registrationNote || DEFAULT_REGISTRATION_NOTE : current.registration_note;

  const { rows } = await db.query(
    `UPDATE settings
     SET theme = $1::jsonb, event_year = $2, registration_note = $3,
         updated_by = $4, updated_at = NOW()
     WHERE id = 'moka-default'
     RETURNING *`,
    [JSON.stringify(nextTheme), nextTheme.eventYear, nextNote, actorId],
  );
  return {
    theme: nextTheme,
    settings: mapSettings(rows[0], { includeFollowUpSecrets: true }),
  };
};

// Simpan aset logo atau gambar cover sebagai data URI tervalidasi ke konfigurasi tema aktif.
const uploadBrandingAsset = async (actorId, kind, file) => {
  const dataUri = `data:${file.detectedMime};base64,${file.buffer.toString('base64')}`;
  const patch = kind === 'logo' ? { logoUrl: dataUri } : { coverUrl: dataUri };
  const result = await updateThemeSettings(actorId, patch);
  return { kind, url: dataUri, ...result };
};

// Pulihkan seluruh pengaturan tema, logo, cover, dan catatan periode ke nilai bawaan.
const resetThemeSettings = async (actorId) => {
  const { rows } = await db.query(
    `UPDATE settings
     SET theme = $1::jsonb, event_year = $2, registration_note = $3,
         updated_by = $4, updated_at = NOW()
     WHERE id = 'moka-default'
     RETURNING *`,
    [JSON.stringify(DEFAULT_THEME), DEFAULT_THEME.eventYear, DEFAULT_REGISTRATION_NOTE, actorId],
  );
  return {
    theme: { ...DEFAULT_THEME },
    settings: mapSettings(rows[0], { includeFollowUpSecrets: true }),
  };
};

// Hasilkan ringkasan personal ATS read-only tanpa skor atau ranking otomatis (FR-4.5.1 – FR-4.5.8).
const generateAtsSummaryFromData = (app, docs = []) => {
  const age = computeAgeYears(app.birth_date);
  const cvDoc = docs.find((d) => d.kind === 'cv') || null;
  const highlights = [
    app.category ? `Kategori: ${app.category}` : null,
    age !== null ? `Usia: ${age} tahun` : null,
    app.height ? `Tinggi badan: ${app.height} cm` : null,
    app.weight !== null && app.weight !== undefined ? `Berat badan: ${Number(app.weight)} kg` : null,
    app.district ? `Kecamatan: ${app.district}` : null,
    app.education ? `Pendidikan/Aktivitas: ${app.education}` : null,
    cvDoc ? `Berkas CV: ${cvDoc.original_name || cvDoc.filename}` : 'Berkas CV: belum diunggah',
  ].filter(Boolean);

  const summaryText =
    `${app.full_name || 'Peserta'} mendaftar pada kategori ${app.category || '-'} ` +
    `dari Kecamatan ${app.district || '-'} (${app.education || 'pendidikan belum diisi'}). ` +
    `Tinggi badan ${app.height ?? '-'} cm, berat badan ${app.weight !== null && app.weight !== undefined ? Number(app.weight) : '-'} kg. ` +
    `Ringkasan ini hanya alat bantu peninjauan awal dan tidak memuat skor, ranking, atau keputusan kelulusan otomatis.`;

  return {
    summaryText,
    highlights,
    sourceMetadata: {
      cvDocumentId: cvDoc ? cvDoc.id : null,
      cvFilename: cvDoc ? cvDoc.original_name || cvDoc.filename : null,
      documentCount: docs.length,
    },
    score: null,
    ranking: null,
    disclaimer: ATS_DISCLAIMER,
  };
};

// Ambil (atau buat via Gemini AI / fallback biodata) ringkasan ATS read-only khusus panitia.
const getParticipantAtsSummary = async (applicationId, { forceRegenerate = false } = {}) => {
  const { rows: appRows } = await db.query('SELECT * FROM applications WHERE id = $1 LIMIT 1', [applicationId]);
  const app = appRows[0];
  if (!app) throw new HttpError(404, 'Data pendaftaran peserta tidak ditemukan.');

  if (!forceRegenerate) {
    const { rows: existingRows } = await db.query(
      'SELECT * FROM ats_summaries WHERE application_id = $1 LIMIT 1',
      [applicationId],
    );
    if (existingRows[0]) {
      const row = existingRows[0];
      return {
        id: row.id,
        applicationId: row.application_id,
        ownerId: row.owner_id,
        summaryText: row.summary_text,
        highlights: row.highlights || [],
        sourceMetadata: row.source_metadata || {},
        score: null,
        ranking: null,
        isSimulation: Boolean(row.is_simulation),
        readOnly: true,
        disclaimer: row.disclaimer || ATS_DISCLAIMER,
        generatedAt: row.generated_at,
      };
    }
  }

  const { rows: docRows } = await db.query(
    `SELECT DISTINCT ON (kind) *
     FROM documents WHERE owner_id = $1
     ORDER BY kind, revision_number DESC, created_at DESC`,
    [app.owner_id],
  );
  const cvDoc = docRows.find((d) => d.kind === 'cv') || null;
  let generated = null;
  let isSimulation = true;
  let provider = 'fallback-template';
  let model = null;

  if (isGeminiEnabled()) {
    try {
      let cvFile = null;
      if (cvDoc?.storage_path) {
        const buffer = await storage.readObjectBuffer({
          bucket: cvDoc.storage_bucket,
          storagePath: cvDoc.storage_path,
        });
        if (buffer) cvFile = { buffer, mimeType: cvDoc.mime_type };
      }
      const aiResult = await summarizeCandidateWithGemini({ application: app, cvFile });
      generated = {
        summaryText: aiResult.summaryText,
        highlights: aiResult.highlights,
        sourceMetadata: {
          provider: 'gemini',
          model: aiResult.model,
          cvAttached: Boolean(cvFile),
          cvDocumentId: cvDoc ? cvDoc.id : null,
          cvFilename: cvDoc ? cvDoc.original_name || cvDoc.filename : null,
          documentCount: docRows.length,
        },
      };
      isSimulation = false;
      provider = 'gemini';
      model = aiResult.model;
    } catch (err) {
      console.error('[ats] Fallback dari Gemini ke ringkasan biodata:', err.message);
    }
  }

  if (!generated) {
    const fallback = generateAtsSummaryFromData(app, docRows);
    generated = {
      ...fallback,
      sourceMetadata: { ...fallback.sourceMetadata, provider, model },
    };
  }

  const { rows: inserted } = await db.query(
    `INSERT INTO ats_summaries (
       id, application_id, owner_id, summary_text, highlights, source_metadata,
       is_simulation, disclaimer, generated_at, created_at
     )
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, NOW(), NOW())
     ON CONFLICT (application_id) DO UPDATE SET
       summary_text    = EXCLUDED.summary_text,
       highlights      = EXCLUDED.highlights,
       source_metadata = EXCLUDED.source_metadata,
       is_simulation   = EXCLUDED.is_simulation,
       disclaimer      = EXCLUDED.disclaimer,
       generated_at    = NOW()
     RETURNING *`,
    [
      crypto.randomUUID(),
      app.id,
      app.owner_id,
      generated.summaryText,
      JSON.stringify(generated.highlights),
      JSON.stringify(generated.sourceMetadata),
      isSimulation,
      ATS_DISCLAIMER,
    ],
  );
  const row = inserted[0];
  return {
    id: row.id,
    applicationId: row.application_id,
    ownerId: row.owner_id,
    summaryText: row.summary_text,
    highlights: row.highlights || [],
    sourceMetadata: row.source_metadata || {},
    score: null,
    ranking: null,
    isSimulation: Boolean(row.is_simulation),
    readOnly: true,
    disclaimer: row.disclaimer || ATS_DISCLAIMER,
    generatedAt: row.generated_at,
  };
};

// Cocokkan pertanyaan ke FAQ resmi dengan guardrail penolakan status kelulusan pribadi (FR-4.7.2 – FR-4.7.5).
const answerFaqQuestion = (question, faqItems = [], contactPerson = null) => {
  const cleaned = String(question || '').trim();
  if (PERSONAL_STATUS_REGEX.test(cleaned)) {
    return {
      matched: false,
      outOfScope: true,
      faqId: null,
      answer:
        'Maaf, MOKA Assistant tidak dapat menjawab pertanyaan status pribadi atau keputusan kelulusan. Silakan pantau melalui Dashboard Peserta atau hubungi Contact Person resmi panitia.',
      contactPerson,
    };
  }

  const lower = cleaned.toLowerCase();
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
      'Informasi tersebut belum tersedia dalam ketentuan FAQ resmi yang saya miliki. Silakan konfirmasikan langsung kepada Contact Person panitia.',
    contactPerson,
  };
};

// Ambil daftar FAQ aktif & info Contact Person resmi panitia (FR-4.7.6).
const getPublicFaq = async () => {
  const [faqRes, settings] = await Promise.all([
    db.query('SELECT id, question, keywords, answer, is_suggestion, sort_order FROM faq_items WHERE is_active = TRUE ORDER BY sort_order ASC'),
    getSystemSettings(),
  ]);
  const contactPerson = {
    name: settings.contact_person_name || 'Sekretariat Panitia MOKA Kabupaten Bogor',
    info: settings.contact_person_info || 'Hubungi kanal resmi panitia jika memerlukan bantuan lanjutan.',
  };
  return {
    items: faqRes.rows.map((r) => ({
      id: r.id,
      question: r.question,
      answer: r.answer,
      isSuggestion: Boolean(r.is_suggestion),
      sortOrder: r.sort_order,
    })),
    suggestions: faqRes.rows.filter((r) => r.is_suggestion).map((r) => r.question),
    contactPerson,
  };
};

// Jawab pertanyaan pengguna (1: guardrail status pribadi, 2: Gemini grounded FAQ, 3: fallback keyword lokal).
const askAssistant = async (question) => {
  const [faqRes, settings] = await Promise.all([
    db.query('SELECT id, question, keywords, answer FROM faq_items WHERE is_active = TRUE ORDER BY sort_order ASC'),
    getSystemSettings(),
  ]);
  const contactPerson = {
    name: settings.contact_person_name || 'Sekretariat Panitia MOKA Kabupaten Bogor',
    info: settings.contact_person_info || 'Hubungi kanal resmi panitia jika memerlukan bantuan lanjutan.',
  };

  if (PERSONAL_STATUS_REGEX.test(String(question || '').trim())) {
    return {
      ...answerFaqQuestion(question, faqRes.rows, contactPerson),
      provider: 'policy-guardrail',
      model: null,
    };
  }

  if (isGeminiEnabled()) {
    try {
      const ai = await answerFaqWithGemini({ question, faqItems: faqRes.rows, contactPerson });
      return {
        matched: ai.matched,
        outOfScope: false,
        faqId: null,
        answer: ai.answer,
        contactPerson,
        provider: 'gemini',
        model: ai.model,
      };
    } catch (err) {
      console.error('[assistant] Fallback dari Gemini ke FAQ lokal:', err.message);
    }
  }

  return {
    ...answerFaqQuestion(question, faqRes.rows, contactPerson),
    provider: 'local-faq',
    model: null,
  };
};

// Jalankan retensi/anonimisasi data pribadi peserta pasca-periode seleksi (UU PDP, default >= 180 hari).
const runDataRetention = async ({ olderThanDays = 180, dryRun = true }) => {
  const { rows: candidates } = await db.query(
    `SELECT u.id
     FROM users u
     LEFT JOIN applications a ON a.owner_id = u.id
     WHERE u.role = 'participant'
       AND u.anonymized_at IS NULL
       AND u.updated_at < NOW() - make_interval(days => $1)
       AND (a.status IS NULL OR a.status IN ('accepted', 'rejected', 'draft'))`,
    [olderThanDays],
  );
  const candidateIds = candidates.map((c) => c.id);

  if (dryRun || candidateIds.length === 0) {
    return { dryRun: true, olderThanDays, candidateCount: candidateIds.length, candidateIds };
  }

  const objectsToDelete = [];
  await db.withTransaction(async (client) => {
    const docPaths = await client.query(
      'SELECT storage_bucket, storage_path FROM documents WHERE owner_id = ANY($1::uuid[]) AND storage_path IS NOT NULL',
      [candidateIds],
    );
    const photoPaths = await client.query(
      'SELECT storage_bucket, storage_path FROM profile_photos WHERE owner_id = ANY($1::uuid[]) AND storage_path IS NOT NULL',
      [candidateIds],
    );
    objectsToDelete.push(...docPaths.rows, ...photoPaths.rows);

    await client.query(
      `UPDATE users
       SET name = 'Peserta Anonim',
           email = 'anon-' || id::text || '@anonymized.local',
           anonymized_at = NOW(),
           updated_at = NOW()
       WHERE id = ANY($1::uuid[])`,
      [candidateIds],
    );
    await client.query(
      `UPDATE applications
       SET full_name = NULL, phone = NULL, birth_date = NULL, address = NULL, updated_at = NOW()
       WHERE owner_id = ANY($1::uuid[])`,
      [candidateIds],
    );
    await client.query('UPDATE documents SET storage_path = NULL, original_name = \'[dihapus]\', updated_at = NOW() WHERE owner_id = ANY($1::uuid[])', [candidateIds]);
    await client.query('DELETE FROM profile_photos WHERE owner_id = ANY($1::uuid[])', [candidateIds]);
    await client.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = ANY($1::uuid[]) AND revoked_at IS NULL', [candidateIds]);
  });

  await Promise.allSettled(
    objectsToDelete.map((obj) => storage.deleteObject({ bucket: obj.storage_bucket, storagePath: obj.storage_path })),
  );

  return {
    dryRun: false,
    olderThanDays,
    anonymizedCount: candidateIds.length,
    deletedStorageObjects: objectsToDelete.length,
  };
};

module.exports = {
  getPublicTheme,
  updateThemeSettings,
  uploadBrandingAsset,
  resetThemeSettings,
  generateAtsSummaryFromData,
  getParticipantAtsSummary,
  answerFaqQuestion,
  getPublicFaq,
  askAssistant,
  runDataRetention,
};
