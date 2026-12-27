// Validasi input query direktori peserta, tinjau dokumen, verifikasi fisik, dan keputusan administrasi.
// Memakai: src/utils/httpError.js, src/utils/inputGuard.js; dipakai oleh: src/controllers/committee.controller.js.
const HttpError = require('../utils/httpError');
const {
  LIMITS,
  INTEGER_STRING_REGEX,
  detectUnsafeText,
} = require('../utils/inputGuard');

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
  const search = str(query.search);

  if (search.length > LIMITS.SEARCH_MAX) {
    errors.search = `Kata kunci pencarian maksimal ${LIMITS.SEARCH_MAX} karakter`;
  } else {
    const unsafeSearch = detectUnsafeText(search, { multiline: false });
    if (unsafeSearch) errors.search = `Kata kunci pencarian ${unsafeSearch}`;
  }

  if (!VALID_GROUPS.includes(group)) errors.group = 'Parameter group harus all atau accepted';
  if (category && !VALID_CATEGORIES.includes(category)) errors.category = 'Kategori harus Mojang atau Jajaka';
  if (status && !VALID_STATUSES.includes(status)) {
    errors.status = 'Status harus draft, pending, accepted, atau rejected (tanpa opsi revisi)';
  }
  if (review && !VALID_REVIEWS.includes(review)) errors.review = 'Filter review harus reviewed atau unreviewed';

  let page = 1;
  if (query.page !== undefined) {
    const rawPage = String(query.page).trim();
    const parsedPage = Number(rawPage);
    if (!INTEGER_STRING_REGEX.test(rawPage) || !Number.isInteger(parsedPage) || parsedPage < LIMITS.PAGE_MIN || parsedPage > LIMITS.PAGE_MAX) {
      errors.page = `Nomor halaman harus ${LIMITS.PAGE_MIN}–${LIMITS.PAGE_MAX}`;
    } else {
      page = parsedPage;
    }
  }

  let limit = 10;
  if (query.limit !== undefined) {
    const rawLimit = String(query.limit).trim();
    const parsedLimit = Number(rawLimit);
    if (!INTEGER_STRING_REGEX.test(rawLimit) || !Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      errors.limit = 'Limit paginasi harus 1–100';
    } else {
      limit = parsedLimit;
    }
  }

  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Parameter filter direktori tidak valid', errors);
  }
  return { group, category, status, review, search, page, limit };
};

// Validasi catatan tinjauan dokumen atau keputusan agar sesuai batas 500 karakter & bebas injeksi.
const checkOptionalNote = (rawNote) => {
  const note = str(rawNote);
  if (!note) return { note: null, error: null };
  if (note.length > LIMITS.NOTE_MAX) {
    return { note: null, error: `Catatan maksimal ${LIMITS.NOTE_MAX} karakter` };
  }
  const unsafe = detectUnsafeText(note, { multiline: true });
  if (unsafe) {
    return { note: null, error: `Catatan ${unsafe}` };
  }
  return { note, error: null };
};

// Validasi payload tinjau dokumen 1-klik (hanya menerima status 'received').
const validateReviewDocumentBody = (body = {}) => {
  const status = str(body.status) || 'received';
  if (status !== 'received') {
    throw new HttpError(400, 'Status pemeriksaan dokumen hanya mendukung nilai received.');
  }
  const { note, error } = checkOptionalNote(body.note);
  if (error) throw new HttpError(400, error, { note: error });
  return { status, note };
};

// Validasi payload pencatatan verifikasi dokumen fisik oleh panitia.
const validatePhysicalVerifyBody = (body = {}) => {
  const verified = body.verified === undefined ? true : body.verified === true;
  const { note, error } = checkOptionalNote(body.note);
  if (error) throw new HttpError(400, error, { note: error });
  return { verified, note };
};

// Validasi keputusan final administrasi (hanya 'accepted' atau 'rejected', tanpa opsi revisi).
const validateDecisionBody = (body = {}) => {
  const status = str(body.status);
  const confirmRequirements = body.confirmRequirements === true;
  const { note, error: noteError } = checkOptionalNote(body.note);

  if (noteError) {
    throw new HttpError(400, noteError, { note: noteError });
  }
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

  return { status, confirmRequirements, note };
};

module.exports = {
  validateDirectoryQuery,
  validateReviewDocumentBody,
  validatePhysicalVerifyBody,
  validateDecisionBody,
};
