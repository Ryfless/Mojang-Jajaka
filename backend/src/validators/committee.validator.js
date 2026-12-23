// Validasi input query direktori peserta, tinjau dokumen, verifikasi fisik, dan keputusan administrasi.
// Memakai: src/utils/httpError.js; dipakai oleh: src/controllers/committee.controller.js.
const HttpError = require('../utils/httpError');

const VALID_GROUPS = ['all', 'accepted'];
const VALID_CATEGORIES = ['Mojang', 'Jajaka'];
const VALID_STATUSES = ['draft', 'pending', 'accepted', 'rejected'];
const VALID_REVIEWS = ['reviewed', 'unreviewed'];

// Rapikan nilai string query/body.
const str = (v) => (typeof v === 'string' ? v.trim() : '');

// Validasi parameter filter & paginasi direktori peserta CMS (default 10/halaman sesuai FR-4.4.10).
const validateDirectoryQuery = (query = {}) => {
  const errors = {};
  const group = str(query.group) || 'all';
  const category = str(query.category);
  const status = str(query.status);
  const review = str(query.review);
  const search = str(query.search).slice(0, 150);

  if (!VALID_GROUPS.includes(group)) errors.group = 'Parameter group harus all atau accepted';
  if (category && !VALID_CATEGORIES.includes(category)) errors.category = 'Kategori harus Mojang atau Jajaka';
  if (status && !VALID_STATUSES.includes(status)) {
    errors.status = 'Status harus draft, pending, accepted, atau rejected (tanpa opsi revisi)';
  }
  if (review && !VALID_REVIEWS.includes(review)) errors.review = 'Filter review harus reviewed atau unreviewed';

  const page = query.page !== undefined ? Number.parseInt(query.page, 10) : 1;
  const limit = query.limit !== undefined ? Number.parseInt(query.limit, 10) : 10;
  if (!Number.isInteger(page) || page < 1) errors.page = 'Nomor halaman minimal 1';
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) errors.limit = 'Limit paginasi harus 1–100';

  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Parameter filter direktori tidak valid', errors);
  }
  return { group, category, status, review, search, page, limit };
};

// Validasi payload tinjau dokumen 1-klik (hanya menerima status 'received').
const validateReviewDocumentBody = (body = {}) => {
  const status = str(body.status) || 'received';
  if (status !== 'received') {
    throw new HttpError(400, 'Status pemeriksaan dokumen hanya mendukung nilai received.');
  }
  const note = str(body.note).slice(0, 1000) || null;
  return { status, note };
};

// Validasi payload pencatatan verifikasi dokumen fisik oleh panitia.
const validatePhysicalVerifyBody = (body = {}) => {
  const verified = body.verified === undefined ? true : body.verified === true;
  const note = str(body.note).slice(0, 1000) || null;
  return { verified, note };
};

// Validasi keputusan final administrasi (hanya 'accepted' atau 'rejected', tanpa opsi revisi).
const validateDecisionBody = (body = {}) => {
  const status = str(body.status);
  const confirmRequirements = body.confirmRequirements === true;
  const note = str(body.note).slice(0, 4000);

  if (!['accepted', 'rejected'].includes(status)) {
    throw new HttpError(
      400,
      'Pilih keputusan administrasi final (accepted atau rejected). Status revisi tidak tersedia.',
      { status: 'Nilai wajib accepted atau rejected' },
    );
  }
  if (status === 'rejected' && !note) {
    throw new HttpError(400, 'Keputusan tidak lolos wajib disertai alasan.', {
      note: 'Alasan penolakan wajib diisi',
    });
  }
  if (status === 'accepted' && !confirmRequirements) {
    throw new HttpError(
      400,
      'Persyaratan administrasi wajib dikonfirmasi panitia sebelum meloloskan peserta.',
      { confirmRequirements: 'Konfirmasi persyaratan wajib dicentang' },
    );
  }

  return { status, confirmRequirements, note: note || null };
};

module.exports = {
  validateDirectoryQuery,
  validateReviewDocumentBody,
  validatePhysicalVerifyBody,
  validateDecisionBody,
};
