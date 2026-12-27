// Logika bisnis pendaftaran peserta (ambil status, simpan draft wizard, submit & kunci read-only).
// Dipanggil oleh: src/controllers/application.controller.js; memakai: db.js, httpError.js, policy.js, mokaMapper.js, moka.constants.js.
const crypto = require('crypto');

const db = require('../config/db');
const HttpError = require('../utils/httpError');
const { getSystemSettings, isRegistrationClosed } = require('../utils/policy');
const { mapApplication } = require('../utils/mokaMapper');
const {
  REQUIRED_DOCUMENT_KINDS,
  normalizeDistrictName,
  computeAgeYears,
} = require('../constants/moka.constants');

// Hitung ringkasan kelengkapan 5 dokumen wajib peserta dari tabel documents.
const getRequiredDocumentsSummary = async (ownerId, client = db) => {
  const { rows } = await client.query('SELECT DISTINCT kind FROM documents WHERE owner_id = $1', [ownerId]);
  const presentSet = new Set(rows.map((r) => r.kind));
  const uploadedKinds = REQUIRED_DOCUMENT_KINDS.filter((kind) => presentSet.has(kind));
  const missingKinds = REQUIRED_DOCUMENT_KINDS.filter((kind) => !presentSet.has(kind));
  return {
    uploadedKinds,
    missingKinds,
    uploadedCount: uploadedKinds.length,
    requiredCount: REQUIRED_DOCUMENT_KINDS.length,
  };
};

// Ambil data pendaftaran milik peserta aktif beserta status penguncian dan kelengkapan berkas wajib.
const getOwnApplication = async (userId) => {
  const [settings, appRes, documentsSummary] = await Promise.all([
    getSystemSettings(),
    db.query('SELECT * FROM applications WHERE owner_id = $1 LIMIT 1', [userId]),
    getRequiredDocumentsSummary(userId),
  ]);
  const row = appRes.rows[0] || null;
  return {
    application: row ? mapApplication(row) : null,
    registrationClosed: isRegistrationClosed(settings),
    registrationDeadline: settings.registration_deadline || null,
    serverTime: new Date().toISOString(),
    documentsSummary,
  };
};

// Simpan atau perbarui draft formulir peserta; ditolak jika deadline lewat atau sudah dikirim.
const saveDraftApplication = async (userId, fields) => {
  const settings = await getSystemSettings();
  if (isRegistrationClosed(settings)) {
    throw new HttpError(
      403,
      'Batas akhir pendaftaran telah berakhir. Pengisian dan pengiriman pendaftaran sudah dikunci.',
    );
  }

  return db.withTransaction(async (client) => {
    const { rows: existingRows } = await client.query(
      'SELECT * FROM applications WHERE owner_id = $1 FOR UPDATE',
      [userId],
    );
    const existing = existingRows[0];
    if (existing && (existing.status !== 'draft' || existing.locked_status)) {
      throw new HttpError(
        403,
        'Pendaftaran sudah dikirim dan dikunci dalam mode baca saja. Data tidak dapat diubah kembali.',
      );
    }

    const { rows } = await client.query(
      `INSERT INTO applications (
         id, owner_id, full_name, phone, category, birth_date, height, weight,
         education, district, address, eligibility, status, locked_status, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'draft', FALSE, NOW(), NOW())
       ON CONFLICT (owner_id) DO UPDATE SET
         full_name   = EXCLUDED.full_name,
         phone       = EXCLUDED.phone,
         category    = EXCLUDED.category,
         birth_date  = EXCLUDED.birth_date,
         height      = EXCLUDED.height,
         weight      = EXCLUDED.weight,
         education   = EXCLUDED.education,
         district    = EXCLUDED.district,
         address     = EXCLUDED.address,
         eligibility = EXCLUDED.eligibility,
         updated_at  = NOW()
       RETURNING *`,
      [
        crypto.randomUUID(),
        userId,
        fields.fullName,
        fields.phone,
        fields.category,
        fields.birthDate,
        fields.height,
        fields.weight,
        fields.education,
        fields.district,
        fields.address,
        fields.eligibility,
      ],
    );

    return { application: mapApplication(rows[0]) };
  });
};

// Validasi kelengkapan seluruh 10 field wajib saat submit akhir pendaftaran.
const validateCompletenessForSubmit = (app) => {
  const errors = {};
  if (!app.full_name) errors.fullName = 'Nama lengkap wajib diisi';
  if (!app.phone) errors.phone = 'Nomor telepon wajib diisi';
  if (!app.category || !['Mojang', 'Jajaka'].includes(app.category)) {
    errors.category = 'Kategori Mojang atau Jajaka wajib dipilih';
  }
  if (!app.birth_date) {
    errors.birthDate = 'Tanggal lahir wajib diisi';
  } else {
    const age = computeAgeYears(app.birth_date);
    if (age === null || age < 17 || age > 24) {
      errors.birthDate = 'Usia peserta harus berada dalam rentang 17–24 tahun';
    }
  }
  const minH = app.category === 'Jajaka' ? 170 : 165;
  if (!app.height || app.height < minH || app.height > 220) {
    errors.height = `Tinggi badan kategori ${app.category || 'peserta'} wajib ${minH}–220 cm`;
  }
  const weight = app.weight !== null && app.weight !== undefined ? Number(app.weight) : NaN;
  if (!Number.isFinite(weight) || weight < 30 || weight > 180) {
    errors.weight = 'Berat badan wajib diisi (30–180 kg)';
  }
  if (!app.education) errors.education = 'Kategori pendidikan/aktivitas wajib dipilih';
  if (!app.district || !normalizeDistrictName(app.district)) {
    errors.district = 'Kecamatan domisili Kabupaten Bogor wajib dipilih';
  }
  if (!app.address) errors.address = 'Alamat lengkap wajib diisi';
  if (app.eligibility !== true) {
    errors.eligibility = 'Daftar periksa seluruh persyaratan wajib dicentang';
  }
  return errors;
};

// Kirim pendaftaran: pastikan 10 field + 5 dokumen wajib lengkap, lalu ubah status ke pending & kunci permanen.
const submitApplication = async (userId) => {
  const settings = await getSystemSettings();
  if (isRegistrationClosed(settings)) {
    throw new HttpError(
      403,
      'Batas akhir pendaftaran telah berakhir. Pengisian dan pengiriman pendaftaran sudah dikunci.',
    );
  }

  return db.withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM applications WHERE owner_id = $1 FOR UPDATE',
      [userId],
    );
    const app = rows[0];
    if (!app) {
      throw new HttpError(400, 'Draft pendaftaran belum ditemukan. Lengkapi formulir terlebih dahulu.');
    }
    if (app.status !== 'draft' || app.locked_status) {
      throw new HttpError(409, 'Pendaftaran sudah dikirim sebelumnya dan dikunci dalam mode baca saja.');
    }

    const fieldErrors = validateCompletenessForSubmit(app);
    if (Object.keys(fieldErrors).length) {
      throw new HttpError(
        400,
        'Lengkapi seluruh data diri dan daftar periksa persyaratan sebelum mengirim.',
        fieldErrors,
      );
    }

    const docsSummary = await getRequiredDocumentsSummary(userId, client);
    if (docsSummary.missingKinds.length > 0) {
      throw new HttpError(
        400,
        `Berkas wajib belum lengkap: ${docsSummary.missingKinds.join(', ')}.`,
        { missingDocuments: docsSummary.missingKinds.join(', ') },
      );
    }

    const { rows: updated } = await client.query(
      `UPDATE applications
       SET status = 'pending', locked_status = TRUE, submitted_at = NOW(), updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [app.id],
    );
    return { application: mapApplication(updated[0]) };
  });
};

module.exports = {
  getRequiredDocumentsSummary,
  getOwnApplication,
  saveDraftApplication,
  submitApplication,
};
