// Logika bisnis CMS Panitia: workspace, dashboard metrik, direktori, tinjau 1-klik, dokumen fisik, & keputusan final.
// Dipanggil oleh: src/controllers/committee.controller.js; memakai: db.js, env.js, httpError.js, policy.js, storage.js, mokaMapper.js, moka.constants.js.
const crypto = require('crypto');

const db = require('../config/db');
const env = require('../config/env');
const HttpError = require('../utils/httpError');
const storage = require('../utils/storage');
const { getSystemSettings, isRegistrationClosed, isSelectionOpen } = require('../utils/policy');
const {
  mapApplication,
  mapDocument,
  mapProfilePhoto,
  mapInterview,
  mapReviewHistory,
  mapSettings,
  mapTimeline,
} = require('../utils/mokaMapper');
const { REQUIRED_DOCUMENT_KINDS } = require('../constants/moka.constants');

// Hitung status pemeriksaan 5 dokumen wajib (abaikan sertifikat opsional) untuk syarat keputusan Lolos.
const computeDocumentReviewState = (docs = []) => {
  const byKind = new Map(docs.map((doc) => [doc.kind, doc]));
  let reviewed = 0;
  for (const kind of REQUIRED_DOCUMENT_KINDS) {
    const doc = byKind.get(kind);
    if (doc && doc.reviewStatus === 'received') reviewed += 1;
  }
  const complete = reviewed === REQUIRED_DOCUMENT_KINDS.length;
  return {
    reviewed,
    total: REQUIRED_DOCUMENT_KINDS.length,
    complete,
    allReceived: complete,
  };
};

// Hitung 4 kartu metrik utama dashboard, pembagian kategori, dan distribusi status pendaftaran.
const buildDashboardMetrics = (applications = []) => {
  const metrics = {
    total: applications.length,
    draft: 0,
    pending: 0,
    accepted: 0,
    rejected: 0,
    mojang: 0,
    jajaka: 0,
  };

  for (const app of applications) {
    const status = app.status || 'draft';
    if (metrics[status] !== undefined) metrics[status] += 1;
    if (app.category === 'Mojang') metrics.mojang += 1;
    else if (app.category === 'Jajaka') metrics.jajaka += 1;
  }

  return {
    metrics,
    statusDistribution: [
      { status: 'pending', label: 'Menunggu verifikasi', count: metrics.pending },
      { status: 'accepted', label: 'Lolos administrasi', count: metrics.accepted },
      { status: 'rejected', label: 'Tidak lolos', count: metrics.rejected },
      { status: 'draft', label: 'Draft', count: metrics.draft },
    ],
  };
};

// Terapkan filter kategori, kelompok (all/accepted), status, kelengkapan tinjauan, pencarian, dan paginasi.
const filterAndPaginateParticipants = (items = [], query) => {
  const search = (query.search || '').trim().toLowerCase();
  const effectiveStatus = query.group === 'accepted' ? 'accepted' : query.status;

  const filtered = items.filter((item) => {
    const email = typeof item.owner === 'object' ? item.owner.email || '' : '';
    const matchCategory = !query.category || item.category === query.category;
    const matchStatus = !effectiveStatus || item.status === effectiveStatus;
    const matchSearch = !search || `${item.fullName || ''} ${email} ${item.id}`.toLowerCase().includes(search);
    const matchReview =
      !query.review || (query.review === 'reviewed' ? item.reviewState.complete : !item.reviewState.complete);
    return matchCategory && matchStatus && matchSearch && matchReview;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / query.limit));
  const offset = (query.page - 1) * query.limit;
  const paginated = filtered.slice(offset, offset + query.limit);

  return {
    items: paginated,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
    },
  };
};

// Helper internal untuk mengubah baris aplikasi hasil JOIN users ke objek Application + owner ringkas.
const mapJoinedApplication = (row) =>
  mapApplication(row, {
    id: row.owner_id,
    name: row.owner_name,
    email: row.owner_email,
    role: row.owner_role || 'participant',
  });

// Ambil seluruh data workspace CMS Panitia sesuai kontrak OUTPUT_WORKSPACE_PANITIA di LDS.
const getCommitteeWorkspace = async (committeeUser) => {
  const [settings, appRes, docRes, photoRes, historyRes, interviewRes, timelineRes] = await Promise.all([
    getSystemSettings(),
    db.query(
      `SELECT a.*, u.name AS owner_name, u.email AS owner_email, u.role AS owner_role
       FROM applications a
       JOIN users u ON u.id = a.owner_id
       ORDER BY a.updated_at DESC`,
    ),
    db.query(
      `SELECT DISTINCT ON (owner_id, kind) *
       FROM documents
       ORDER BY owner_id, kind, revision_number DESC, created_at DESC`,
    ),
    db.query('SELECT * FROM profile_photos'),
    db.query('SELECT * FROM review_history ORDER BY recorded_at DESC LIMIT 200'),
    db.query('SELECT * FROM interviews ORDER BY date ASC'),
    db.query('SELECT * FROM timelines ORDER BY sort_order ASC, start_date ASC NULLS LAST'),
  ]);

  const applications = appRes.rows.map(mapJoinedApplication);
  const documents = await Promise.all(
    docRes.rows.map(async (row) => {
      if (!row.storage_path) return mapDocument(row, null);
      const signed = await storage.createSignedUrl({
        bucket: row.storage_bucket || env.supabase.storageBucket,
        storagePath: row.storage_path,
        filename: row.original_name || row.filename,
        mimeType: row.mime_type,
      });
      return mapDocument(row, signed.url);
    }),
  );
  const profilePhotos = await Promise.all(
    photoRes.rows.map(async (row) => {
      if (!row.storage_path) return mapProfilePhoto(row, row.url);
      const signed = await storage.createSignedUrl({
        bucket: row.storage_bucket || env.supabase.storageBucket,
        storagePath: row.storage_path,
        filename: row.filename,
        mimeType: row.mime_type,
      });
      return mapProfilePhoto(row, signed.url);
    }),
  );

  return {
    user: { id: committeeUser.id, name: committeeUser.name, email: committeeUser.email, role: committeeUser.role },
    applications,
    documents,
    profilePhotos,
    reviewHistory: historyRes.rows.map(mapReviewHistory),
    interviews: interviewRes.rows.map((row) => mapInterview(row)),
    timelines: timelineRes.rows.map(mapTimeline),
    settings: mapSettings(settings, { includeFollowUpSecrets: true }),
    totalApplications: applications.length,
    serverTime: new Date().toISOString(),
  };
};

// Ambil ringkasan dashboard CMS Panitia (Jadwal Aktif, 4 metrik, distribusi, antrean pending, aktivitas terbaru).
const getDashboard = async () => {
  const [settings, appRes, historyRes] = await Promise.all([
    getSystemSettings(),
    db.query(
      `SELECT a.*, u.name AS owner_name, u.email AS owner_email, u.role AS owner_role
       FROM applications a
       JOIN users u ON u.id = a.owner_id
       ORDER BY a.updated_at DESC`,
    ),
    db.query('SELECT * FROM review_history ORDER BY recorded_at DESC LIMIT 15'),
  ]);

  const applications = appRes.rows.map(mapJoinedApplication);
  const { metrics, statusDistribution } = buildDashboardMetrics(applications);
  const pendingQueue = applications
    .filter((app) => app.status === 'pending')
    .sort((a, b) => new Date(a.submittedAt || a.createdAt) - new Date(b.submittedAt || b.createdAt))
    .slice(0, 10);

  return {
    activeSchedule: {
      registrationDeadline: settings.registration_deadline || null,
      registrationClosed: isRegistrationClosed(settings),
      selectionReleaseAt: settings.selection_release_at || null,
      selectionOpen: isSelectionOpen(settings),
      eventYear: settings.event_year || '2026',
    },
    metrics,
    statusDistribution,
    pendingQueue,
    recentActivities: historyRes.rows.map(mapReviewHistory),
    serverTime: new Date().toISOString(),
  };
};

// Ambil direktori peserta terfilter dan terpaginasi beserta status kelengkapan review 5 berkas wajib.
const listParticipants = async (query) => {
  const [appRes, docRes] = await Promise.all([
    db.query(
      `SELECT a.*, u.name AS owner_name, u.email AS owner_email, u.role AS owner_role
       FROM applications a
       JOIN users u ON u.id = a.owner_id
       ORDER BY a.updated_at DESC`,
    ),
    db.query(
      `SELECT DISTINCT ON (owner_id, kind) owner_id, kind, review_status
       FROM documents
       ORDER BY owner_id, kind, revision_number DESC, created_at DESC`,
    ),
  ]);

  const docsByOwner = new Map();
  for (const row of docRes.rows) {
    if (!docsByOwner.has(row.owner_id)) docsByOwner.set(row.owner_id, []);
    docsByOwner.get(row.owner_id).push({ kind: row.kind, reviewStatus: row.review_status });
  }

  const enriched = appRes.rows.map((row) => ({
    ...mapJoinedApplication(row),
    reviewState: computeDocumentReviewState(docsByOwner.get(row.owner_id) || []),
  }));

  const { items, pagination } = filterAndPaginateParticipants(enriched, query);
  return { items, pagination, filters: query };
};

// Ambil detail lengkap satu peserta (biodata, dokumen versi terbaru + signed URL, foto profil, & riwayat).
const getParticipantDetail = async (applicationId) => {
  const { rows: appRows } = await db.query(
    `SELECT a.*, u.name AS owner_name, u.email AS owner_email, u.role AS owner_role
     FROM applications a
     JOIN users u ON u.id = a.owner_id
     WHERE a.id = $1 LIMIT 1`,
    [applicationId],
  );
  const appRow = appRows[0];
  if (!appRow) throw new HttpError(404, 'Data pendaftaran peserta tidak ditemukan.');

  const ownerId = appRow.owner_id;
  const [docRes, photoRes, historyRes] = await Promise.all([
    db.query(
      `SELECT DISTINCT ON (kind) *
       FROM documents
       WHERE owner_id = $1
       ORDER BY kind, revision_number DESC, created_at DESC`,
      [ownerId],
    ),
    db.query('SELECT * FROM profile_photos WHERE owner_id = $1 LIMIT 1', [ownerId]),
    db.query('SELECT * FROM review_history WHERE owner_id = $1 ORDER BY recorded_at DESC', [ownerId]),
  ]);

  const documents = await Promise.all(
    docRes.rows.map(async (row) => {
      if (!row.storage_path) return mapDocument(row, null);
      const signed = await storage.createSignedUrl({
        bucket: row.storage_bucket || env.supabase.storageBucket,
        storagePath: row.storage_path,
        filename: row.original_name || row.filename,
        mimeType: row.mime_type,
      });
      return mapDocument(row, signed.url);
    }),
  );

  let profilePhoto = null;
  if (photoRes.rows[0]) {
    const p = photoRes.rows[0];
    if (p.storage_path) {
      const signed = await storage.createSignedUrl({
        bucket: p.storage_bucket || env.supabase.storageBucket,
        storagePath: p.storage_path,
        filename: p.filename,
        mimeType: p.mime_type,
      });
      profilePhoto = mapProfilePhoto(p, signed.url);
    } else {
      profilePhoto = mapProfilePhoto(p, p.url);
    }
  }

  return {
    application: mapJoinedApplication(appRow),
    documents,
    reviewState: computeDocumentReviewState(documents),
    profilePhoto,
    reviewHistory: historyRes.rows.map(mapReviewHistory),
  };
};

// Tinjau dokumen 1-klik: ubah ke 'received' & rekam audit log tanpa duplikasi jika sudah ditinjau (FR-4.4.11).
const reviewDocumentOneClick = async (documentId, actor, { note }) => {
  return db.withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM documents WHERE id = $1 FOR UPDATE', [documentId]);
    const doc = rows[0];
    if (!doc) throw new HttpError(404, 'Dokumen tidak ditemukan.');

    if (doc.review_status === 'received') {
      return { document: mapDocument(doc), alreadyReviewed: true };
    }

    const { rows: updatedRows } = await client.query(
      `UPDATE documents
       SET review_status = 'received', review_note = $1,
           reviewed_by = $2, reviewed_by_name = $3, reviewed_at = NOW(), updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [note || null, actor.id, actor.name, doc.id],
    );

    await client.query(
      `INSERT INTO review_history (
         id, owner_id, actor_id, actor_name, action, document_id, application_id,
         document_kind, revision_number, result, note, filename, recorded_at, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, 'document-review', $5, $6, $7, $8, 'received', $9, $10, NOW(), NOW(), NOW())`,
      [
        crypto.randomUUID(),
        doc.owner_id,
        actor.id,
        actor.name,
        doc.id,
        doc.application_id,
        doc.kind,
        doc.revision_number || 1,
        note || null,
        doc.original_name || doc.filename || null,
      ],
    );

    return { document: mapDocument(updatedRows[0]), alreadyReviewed: false };
  });
};

// Catat status verifikasi dokumen fisik peserta kapan saja tanpa batasan tanggal agenda (FR-4.4.8, BR-5.5.11).
const verifyPhysicalDocument = async (documentId, actor, { verified, note }) => {
  return db.withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM documents WHERE id = $1 FOR UPDATE', [documentId]);
    const doc = rows[0];
    if (!doc) throw new HttpError(404, 'Dokumen tidak ditemukan.');

    const { rows: updatedRows } = await client.query(
      `UPDATE documents
       SET physical_verified = $1,
           physical_verified_by_name = CASE WHEN $1 THEN $2 ELSE NULL END,
           physical_verified_at = CASE WHEN $1 THEN NOW() ELSE NULL END,
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [verified, actor.name, doc.id],
    );

    await client.query(
      `INSERT INTO review_history (
         id, owner_id, actor_id, actor_name, action, document_id, application_id,
         document_kind, revision_number, result, note, filename, recorded_at, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, 'physical-document-verify', $5, $6, $7, $8, $9, $10, $11, NOW(), NOW(), NOW())`,
      [
        crypto.randomUUID(),
        doc.owner_id,
        actor.id,
        actor.name,
        doc.id,
        doc.application_id,
        doc.kind,
        doc.revision_number || 1,
        verified ? 'physical-verified' : 'physical-unverified',
        note || null,
        doc.original_name || doc.filename || null,
      ],
    );

    return { document: mapDocument(updatedRows[0]) };
  });
};

// Tetapkan keputusan administrasi final (accepted/rejected) & rekam audit log ke review_history (FR-4.4.12).
const decideApplication = async (applicationId, actor, { status, note, confirmRequirements }) => {
  return db.withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM applications WHERE id = $1 FOR UPDATE', [applicationId]);
    const app = rows[0];
    if (!app) throw new HttpError(404, 'Data pendaftaran tidak ditemukan.');
    if (app.status === 'draft') {
      throw new HttpError(400, 'Pendaftaran masih berstatus draft dan belum dikirim peserta.');
    }

    if (status === 'accepted') {
      const { rows: docRows } = await client.query(
        `SELECT DISTINCT ON (kind) kind, review_status
         FROM documents
         WHERE owner_id = $1
         ORDER BY kind, revision_number DESC, created_at DESC`,
        [app.owner_id],
      );
      const reviewState = computeDocumentReviewState(
        docRows.map((d) => ({ kind: d.kind, reviewStatus: d.review_status })),
      );
      if (!reviewState.complete || !confirmRequirements) {
        throw new HttpError(
          400,
          'Seluruh 5 dokumen wajib harus sudah ditinjau (received) dan persyaratan dikonfirmasi panitia.',
        );
      }
    }

    const { rows: updatedRows } = await client.query(
      `UPDATE applications
       SET status = $1, review_note = $2, requirements_confirmed = $3,
           decided_by = $4, decided_by_name = $5, decided_at = NOW(),
           locked_status = TRUE, updated_at = NOW()
       WHERE id = $6
       RETURNING *`,
      [status, note || null, confirmRequirements, actor.id, actor.name, app.id],
    );

    await client.query(
      `INSERT INTO review_history (
         id, owner_id, actor_id, actor_name, action, application_id,
         result, note, recorded_at, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, 'administrative-decision', $5, $6, $7, NOW(), NOW(), NOW())`,
      [crypto.randomUUID(), app.owner_id, actor.id, actor.name, app.id, status, note || null],
    );

    return { application: mapApplication(updatedRows[0]) };
  });
};

module.exports = {
  computeDocumentReviewState,
  buildDashboardMetrics,
  filterAndPaginateParticipants,
  getCommitteeWorkspace,
  getDashboard,
  listParticipants,
  getParticipantDetail,
  reviewDocumentOneClick,
  verifyPhysicalDocument,
  decideApplication,
};
