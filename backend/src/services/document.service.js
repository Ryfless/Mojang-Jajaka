// Logika bisnis unggah dokumen ke private storage, signed URL, template resmi, dan foto profil terpisah.
// Dipanggil oleh: src/controllers/document.controller.js; memakai: db.js, env.js, storage.js, policy.js, mokaMapper.js, httpError.js, moka.constants.js.
const crypto = require('crypto');

const db = require('../config/db');
const env = require('../config/env');
const HttpError = require('../utils/httpError');
const storage = require('../utils/storage');
const { getSystemSettings, isRegistrationClosed } = require('../utils/policy');
const { mapDocument, mapProfilePhoto } = require('../utils/mokaMapper');
const { DOWNLOAD_TEMPLATES, REQUIRED_DOCUMENT_KINDS } = require('../constants/moka.constants');

const MIME_TO_EXT = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

// Sanitasi URL template agar hanya mengizinkan path lokal aman atau URL http/https.
const sanitizeTemplateUrl = (configured, fallback) =>
  configured && (/^https?:\/\//.test(configured) || /^\/(?!\/)/.test(configured)) ? configured : fallback;

// Ambil daftar 3 template resmi unduhan beserta URL dari settings.
const getTemplates = async () => {
  const settings = await getSystemSettings();
  const templates = DOWNLOAD_TEMPLATES.map((item) => ({
    key: item.key,
    name: item.name,
    description: item.description,
    url: sanitizeTemplateUrl(settings[item.settingsField], item.defaultUrl),
    uploadRequired: item.uploadRequired,
  }));
  return { templates };
};

// Ambil versi terbaru tiap slot dokumen milik user beserta signed URL sementara (<= 5 menit).
const listOwnDocuments = async (userId) => {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (kind) *
     FROM documents
     WHERE owner_id = $1
     ORDER BY kind, revision_number DESC, created_at DESC`,
    [userId],
  );

  const documents = await Promise.all(
    rows.map(async (row) => {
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

  const presentSet = new Set(rows.map((r) => r.kind));
  return {
    documents,
    summary: {
      uploadedKinds: REQUIRED_DOCUMENT_KINDS.filter((k) => presentSet.has(k)),
      missingKinds: REQUIRED_DOCUMENT_KINDS.filter((k) => !presentSet.has(k)),
      uploadedCount: REQUIRED_DOCUMENT_KINDS.filter((k) => presentSet.has(k)).length,
      requiredCount: REQUIRED_DOCUMENT_KINDS.length,
    },
  };
};

// Pastikan user memiliki baris draft applications sebelum menyimpan dokumen; tolak bila sudah dikunci.
const ensureDraftApplication = async (client, userId) => {
  const { rows } = await client.query('SELECT * FROM applications WHERE owner_id = $1 FOR UPDATE', [userId]);
  if (rows[0]) {
    if (rows[0].status !== 'draft' || rows[0].locked_status) {
      throw new HttpError(403, 'Pendaftaran sudah dikirim. Dokumen hanya dapat ditinjau dan tidak dapat diubah.');
    }
    return rows[0];
  }

  const { rows: created } = await client.query(
    `INSERT INTO applications (id, owner_id, status, locked_status, created_at, updated_at)
     VALUES ($1, $2, 'draft', FALSE, NOW(), NOW())
     RETURNING *`,
    [crypto.randomUUID(), userId],
  );
  return created[0];
};

// Unggah dokumen peserta (versioning otomatis, simpan ke private storage, catat audit log review_history).
const uploadParticipantDocument = async (userId, userName, kind, file) => {
  const settings = await getSystemSettings();
  if (isRegistrationClosed(settings)) {
    throw new HttpError(
      403,
      'Batas akhir pendaftaran telah berakhir. Pengisian dan unggah berkas sudah dikunci.',
    );
  }

  const docId = crypto.randomUUID();
  const ext = MIME_TO_EXT[file.detectedMime] || 'bin';
  const bucket = env.supabase.storageBucket;
  let uploadedStorage = null;

  try {
    const savedRow = await db.withTransaction(async (client) => {
      const app = await ensureDraftApplication(client, userId);
      const { rows: prevRows } = await client.query(
        `SELECT id, revision_number FROM documents
         WHERE owner_id = $1 AND kind = $2
         ORDER BY revision_number DESC, created_at DESC LIMIT 1`,
        [userId, kind],
      );
      const prev = prevRows[0] || null;
      const revisionNumber = prev ? Number(prev.revision_number) + 1 : 1;
      const storagePath = `participants/${userId}/${kind}/v${revisionNumber}-${docId}.${ext}`;

      uploadedStorage = await storage.uploadObject({
        bucket,
        storagePath,
        buffer: file.buffer,
        mimeType: file.detectedMime,
      });

      const { rows: inserted } = await client.query(
        `INSERT INTO documents (
           id, owner_id, application_id, kind, original_name, filename,
           storage_bucket, storage_path, mime_type, filesize, review_status,
           previous_version_id, revision_number, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'uploaded', $11, $12, NOW(), NOW())
         RETURNING *`,
        [
          docId,
          userId,
          app.id,
          kind,
          file.originalName,
          `${kind}-v${revisionNumber}-${docId}.${ext}`,
          bucket,
          storagePath,
          file.detectedMime,
          file.size,
          prev ? prev.id : null,
          revisionNumber,
        ],
      );

      await client.query(
        `INSERT INTO review_history (
           id, owner_id, actor_id, actor_name, action, document_id, application_id,
           document_kind, revision_number, result, filename, recorded_at, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, 'document-upload', $5, $6, $7, $8, 'uploaded', $9, NOW(), NOW(), NOW())`,
        [
          crypto.randomUUID(),
          userId,
          userId,
          userName,
          docId,
          app.id,
          kind,
          revisionNumber,
          file.originalName,
        ],
      );

      return inserted[0];
    });

    const signed = await storage.createSignedUrl({
      bucket: savedRow.storage_bucket,
      storagePath: savedRow.storage_path,
      filename: savedRow.original_name,
      mimeType: savedRow.mime_type,
    });
    return {
      document: mapDocument(savedRow, signed.url),
      signedUrlExpiresAt: signed.expiresAt,
      expiresInSeconds: signed.expiresInSeconds,
    };
  } catch (err) {
    if (uploadedStorage) {
      await storage.deleteObject(uploadedStorage).catch(() => {});
    }
    throw err;
  }
};

// Berikan signed URL dokumen (<= 5 menit) hanya untuk pemilik dokumen atau panitia (NFR-5.3.4).
const getDocumentSignedUrl = async (documentId, requester) => {
  const { rows } = await db.query('SELECT * FROM documents WHERE id = $1 LIMIT 1', [documentId]);
  const doc = rows[0];
  if (!doc) throw new HttpError(404, 'Dokumen tidak ditemukan.');

  if (requester.role !== 'committee' && doc.owner_id !== requester.id) {
    throw new HttpError(403, 'Anda tidak memiliki izin untuk mengakses dokumen ini.');
  }
  if (!doc.storage_path) {
    throw new HttpError(404, 'Berkas fisik dokumen belum tersedia di penyimpanan.');
  }

  const signed = await storage.createSignedUrl({
    bucket: doc.storage_bucket || env.supabase.storageBucket,
    storagePath: doc.storage_path,
    filename: doc.original_name || doc.filename,
    mimeType: doc.mime_type,
  });
  return {
    documentId: doc.id,
    kind: doc.kind,
    filename: doc.original_name || doc.filename,
    mimeType: doc.mime_type,
    url: signed.url,
    expiresAt: signed.expiresAt,
    expiresInSeconds: signed.expiresInSeconds,
  };
};

// Ambil foto profil kustom peserta plus fallback URL dari pas foto 4x6 resmi jika belum ada.
const getOwnProfilePhoto = async (userId) => {
  const [photoRes, portraitRes] = await Promise.all([
    db.query('SELECT * FROM profile_photos WHERE owner_id = $1 LIMIT 1', [userId]),
    db.query(
      `SELECT * FROM documents WHERE owner_id = $1 AND kind = 'portrait'
       ORDER BY revision_number DESC, created_at DESC LIMIT 1`,
      [userId],
    ),
  ]);

  let profilePhoto = null;
  if (photoRes.rows[0]) {
    const row = photoRes.rows[0];
    if (row.storage_path) {
      const signed = await storage.createSignedUrl({
        bucket: row.storage_bucket || env.supabase.storageBucket,
        storagePath: row.storage_path,
        filename: row.filename,
        mimeType: row.mime_type,
      });
      profilePhoto = mapProfilePhoto(row, signed.url);
    } else {
      profilePhoto = mapProfilePhoto(row, row.url);
    }
  }

  let fallbackPortraitUrl = null;
  if (portraitRes.rows[0]?.storage_path) {
    const p = portraitRes.rows[0];
    const signed = await storage.createSignedUrl({
      bucket: p.storage_bucket || env.supabase.storageBucket,
      storagePath: p.storage_path,
      filename: p.original_name || p.filename,
      mimeType: p.mime_type,
    });
    fallbackPortraitUrl = signed.url;
  }

  return { profilePhoto, fallbackPortraitUrl };
};

// Unggah atau ganti foto profil peserta secara terpisah dari dokumen pas foto 4x6 resmi (BR-5.5.26).
const uploadProfilePhoto = async (userId, file) => {
  const photoId = crypto.randomUUID();
  const ext = MIME_TO_EXT[file.detectedMime] || 'jpg';
  const bucket = env.supabase.storageBucket;
  const storagePath = `avatars/${userId}/avatar-${photoId}.${ext}`;
  const filename = `profil-${photoId}.${ext}`;

  const { rows: oldRows } = await db.query(
    'SELECT storage_bucket, storage_path FROM profile_photos WHERE owner_id = $1 LIMIT 1',
    [userId],
  );
  const oldPhoto = oldRows[0] || null;

  const uploaded = await storage.uploadObject({
    bucket,
    storagePath,
    buffer: file.buffer,
    mimeType: file.detectedMime,
  });

  try {
    const { rows } = await db.query(
      `INSERT INTO profile_photos (id, owner_id, storage_bucket, storage_path, url, filename, mime_type, filesize, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
       ON CONFLICT (owner_id) DO UPDATE SET
         storage_bucket = EXCLUDED.storage_bucket,
         storage_path   = EXCLUDED.storage_path,
         url            = EXCLUDED.url,
         filename       = EXCLUDED.filename,
         mime_type      = EXCLUDED.mime_type,
         filesize       = EXCLUDED.filesize,
         updated_at     = NOW()
       RETURNING *`,
      [photoId, userId, bucket, storagePath, storagePath, filename, file.detectedMime, file.size],
    );

    if (oldPhoto?.storage_path && oldPhoto.storage_path !== storagePath) {
      await storage.deleteObject({ bucket: oldPhoto.storage_bucket || bucket, storagePath: oldPhoto.storage_path });
    }

    const signed = await storage.createSignedUrl({
      bucket,
      storagePath,
      filename,
      mimeType: file.detectedMime,
    });
    return { profilePhoto: mapProfilePhoto(rows[0], signed.url), expiresAt: signed.expiresAt };
  } catch (err) {
    await storage.deleteObject(uploaded).catch(() => {});
    throw err;
  }
};

// Hapus foto profil kustom (reset ke pas foto default) tanpa menyentuh dokumen pas foto 4x6 resmi.
const deleteProfilePhoto = async (userId) => {
  const { rows } = await db.query(
    'DELETE FROM profile_photos WHERE owner_id = $1 RETURNING storage_bucket, storage_path',
    [userId],
  );
  const deleted = rows[0];
  if (deleted?.storage_path) {
    await storage.deleteObject({
      bucket: deleted.storage_bucket || env.supabase.storageBucket,
      storagePath: deleted.storage_path,
    });
  }
  return { deleted: Boolean(deleted) };
};

module.exports = {
  getTemplates,
  listOwnDocuments,
  uploadParticipantDocument,
  getDocumentSignedUrl,
  getOwnProfilePhoto,
  uploadProfilePhoto,
  deleteProfilePhoto,
};
