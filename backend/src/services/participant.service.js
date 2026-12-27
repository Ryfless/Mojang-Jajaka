// Logika bisnis Portal Peserta (workspace terisolasi, progres berkas wajib, dan pengungkapan hasil seleksi).
// Dipanggil oleh: src/controllers/participant.controller.js; memakai: db.js, httpError.js, policy.js, mokaMapper.js, document.service.js, moka.constants.js.
const db = require('../config/db');
const HttpError = require('../utils/httpError');
const { getSystemSettings, isRegistrationClosed, isSelectionOpen } = require('../utils/policy');
const {
  mapApplication,
  mapInterview,
  mapReviewHistory,
  mapSettings,
  mapTimeline,
} = require('../utils/mokaMapper');
const documentService = require('./document.service');
const { REQUIRED_DOCUMENT_KINDS } = require('../constants/moka.constants');

// Masking keputusan seleksi bila waktu pembukaan hasil (selection_release_at) belum tiba (FR-4.3.5).
const buildParticipantApplicationView = (mappedApp, settings, now = Date.now()) => {
  if (!mappedApp) return null;
  const open = isSelectionOpen(settings, now);
  const decided = ['accepted', 'rejected'].includes(mappedApp.status);

  if (!open && decided) {
    const safe = { ...mappedApp };
    delete safe.winner;
    return {
      ...safe,
      status: 'pending',
      reviewNote: null,
      decidedByName: null,
      decidedAt: null,
      resultPublished: false,
    };
  }

  if (open && decided) {
    return {
      ...mappedApp,
      winner: mappedApp.status === 'accepted',
      resultPublished: true,
    };
  }

  return {
    ...mappedApp,
    resultPublished: false,
  };
};

// Hitung progres pemeriksaan 5 dokumen wajib (abaikan sertifikat opsional) dan warna map fisik (FR-4.3.12).
const computeReviewProgress = (documents = [], category = null) => {
  const byKind = new Map(documents.map((doc) => [doc.kind, doc]));
  let uploadedCount = 0;
  let reviewedCount = 0;

  for (const kind of REQUIRED_DOCUMENT_KINDS) {
    const doc = byKind.get(kind);
    if (doc) {
      uploadedCount += 1;
      if (doc.reviewStatus === 'received') reviewedCount += 1;
    }
  }

  const physicalMapColor =
    category === 'Mojang' ? 'merah' : category === 'Jajaka' ? 'biru' : null;

  return {
    uploadedCount,
    reviewedCount,
    requiredCount: REQUIRED_DOCUMENT_KINDS.length,
    physicalMapColor,
  };
};

// Susun workspace peserta dengan isolasi data ketat berdasarkan userId (FR-4.3.6).
const getParticipantWorkspace = async (userId) => {
  const [userRes, settings, appRes, docData, photoData, historyRes, timelineRes] = await Promise.all([
    db.query(
      'SELECT id, name, email, role, selection_result_viewed_at FROM users WHERE id = $1 LIMIT 1',
      [userId],
    ),
    getSystemSettings(),
    db.query('SELECT * FROM applications WHERE owner_id = $1 LIMIT 1', [userId]),
    documentService.listOwnDocuments(userId),
    documentService.getOwnProfilePhoto(userId),
    db.query(
      'SELECT * FROM review_history WHERE owner_id = $1 ORDER BY recorded_at DESC',
      [userId],
    ),
    db.query(
      'SELECT * FROM timelines WHERE is_published = TRUE ORDER BY sort_order ASC, start_date ASC NULLS LAST',
    ),
  ]);

  const user = userRes.rows[0];
  if (!user) throw new HttpError(404, 'Akun pengguna tidak ditemukan.');

  const rawApp = appRes.rows[0] || null;
  const publicUser = { id: user.id, name: user.name, email: user.email, role: user.role };
  const mappedApp = rawApp ? mapApplication(rawApp, publicUser) : null;
  const safeApp = buildParticipantApplicationView(mappedApp, settings);

  const open = isSelectionOpen(settings);
  const canSeeFollowUp = Boolean(rawApp && rawApp.status === 'accepted' && open);

  // Jadwal interview (hanya status 'published') & tautan WA hanya terbuka bagi peserta lolos setelah waktu rilis.
  let interviews = [];
  if (canSeeFollowUp) {
    const interviewRes = await db.query(
      `SELECT * FROM interviews
       WHERE status = 'published' AND (participant_id IS NULL OR participant_id = $1)
       ORDER BY date ASC`,
      [userId],
    );
    interviews = interviewRes.rows.map((row) => mapInterview(row));
  }

  return {
    user: publicUser,
    applications: safeApp ? [safeApp] : [],
    documents: docData.documents,
    profilePhotos: photoData.profilePhoto ? [photoData.profilePhoto] : [],
    fallbackPortraitUrl: photoData.fallbackPortraitUrl,
    reviewHistory: historyRes.rows.map(mapReviewHistory),
    interviews,
    timelines: timelineRes.rows.map(mapTimeline),
    reviewProgress: computeReviewProgress(docData.documents, rawApp?.category || null),
    settings: mapSettings(settings, { includeFollowUpSecrets: canSeeFollowUp }),
    registrationClosed: isRegistrationClosed(settings),
    selectionOpen: open,
    totalApplications: safeApp ? 1 : 0,
    serverTime: new Date().toISOString(),
    selectionResultViewed: Boolean(user.selection_result_viewed_at),
  };
};

// Ambil hasil seleksi peserta; tandai firstView untuk animasi hitung mundur 3-2-1 (FR-4.3.13).
const getSelectionResult = async (userId) => {
  const [settings, userRes, appRes] = await Promise.all([
    getSystemSettings(),
    db.query(
      'SELECT id, name, email, selection_result_viewed_at FROM users WHERE id = $1 LIMIT 1',
      [userId],
    ),
    db.query('SELECT * FROM applications WHERE owner_id = $1 LIMIT 1', [userId]),
  ]);

  if (!isSelectionOpen(settings)) {
    throw new HttpError(403, 'Hasil seleksi belum dibuka oleh panitia.');
  }

  const user = userRes.rows[0];
  if (!user) throw new HttpError(404, 'Akun pengguna tidak ditemukan.');

  const app = appRes.rows[0];
  if (!app || !['accepted', 'rejected'].includes(app.status)) {
    throw new HttpError(
      409,
      'Keputusan administrasi masih diproses oleh panitia. Silakan periksa kembali nanti.',
    );
  }

  const firstView = !user.selection_result_viewed_at;
  if (firstView) {
    await db.query(
      `UPDATE users
       SET selection_result_viewed_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND selection_result_viewed_at IS NULL`,
      [userId],
    );
  }

  const passed = app.status === 'accepted';
  let interviews = [];
  let followUpInfo = null;

  if (passed) {
    const interviewRes = await db.query(
      `SELECT * FROM interviews
       WHERE status = 'published' AND (participant_id IS NULL OR participant_id = $1)
       ORDER BY date ASC`,
      [userId],
    );
    interviews = interviewRes.rows.map((row) => mapInterview(row));
    followUpInfo = {
      whatsappGroupUrl: settings.whatsapp_group_url || null,
      attendanceRules: settings.interview_requirements_note || null,
      contactPersonName: settings.contact_person_name || null,
      contactPersonInfo: settings.contact_person_info || null,
    };
  }

  return {
    winner: passed,
    status: app.status,
    name: app.full_name || user.name,
    category: app.category || null,
    releasedAt: settings.selection_release_at,
    reviewNote: app.review_note || null,
    firstView,
    interviews,
    followUpInfo,
    serverTime: new Date().toISOString(),
  };
};

module.exports = {
  buildParticipantApplicationView,
  computeReviewProgress,
  getParticipantWorkspace,
  getSelectionResult,
};
