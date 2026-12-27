// Validasi input pengaturan jadwal/batas waktu WIB, jadwal wawancara, tahapan kegiatan, dan pengumuman email.
// Memakai: src/utils/httpError.js, src/utils/inputGuard.js; dipakai oleh: src/controllers/schedule.controller.js.
const HttpError = require('../utils/httpError');
const {
  LIMITS,
  INTEGER_STRING_REGEX,
  detectUnsafeText,
  validateSafeUrl,
} = require('../utils/inputGuard');

const VALID_INTERVIEW_STATUSES = ['draft', 'published', 'cancelled'];
const VALID_TARGET_STATUSES = ['decided', 'accepted', 'rejected', 'all_submitted'];

// Rapikan input string opsional.
const str = (v) => (typeof v === 'string' ? v.trim() : '');

// Validasi teks dengan batas panjang dan deteksi payload berbahaya.
const checkSafeTextField = (rawValue, fieldName, label, maxLen, errors, { required = false, multiline = false } = {}) => {
  const val = str(rawValue);
  if (!val) {
    if (required) errors[fieldName] = `${label} wajib diisi`;
    return null;
  }
  if (val.length > maxLen) {
    errors[fieldName] = `${label} maksimal ${maxLen} karakter`;
    return null;
  }
  const unsafe = detectUnsafeText(val, { multiline });
  if (unsafe) {
    errors[fieldName] = `${label} ${unsafe}`;
    return null;
  }
  return val;
};

// Validasi string tanggal-waktu ISO (dengan offset/Z) lalu konversi ke UTC ISO string.
const parseIsoDatetime = (value, fieldName, errors, { required = false } = {}) => {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
    if (required) errors[fieldName] = `${fieldName} wajib diisi`;
    return null;
  }
  const raw = str(value);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(raw) || !Number.isFinite(Date.parse(raw))) {
    errors[fieldName] = 'Format tanggal dan waktu harus ISO 8601 yang valid (mis. 2026-12-30T23:59:00+07:00)';
    return null;
  }
  return new Date(raw).toISOString();
};

// Validasi URL opsional agar hanya mengizinkan http/https aman dan sesuai batas panjang.
const checkUrlField = (value, fieldName, errors) => {
  const result = validateSafeUrl(value, LIMITS.URL_MAX);
  if (!result.ok) {
    errors[fieldName] = result.error;
    return null;
  }
  return result.value;
};

// Validasi pengaturan batas akhir pendaftaran, waktu rilis hasil (WIB), tautan WA, dan info panitia.
const validateScheduleSettingsBody = (body = {}) => {
  const errors = {};
  const result = {};

  if (Object.prototype.hasOwnProperty.call(body, 'registrationDeadline')) {
    result.registrationDeadline = parseIsoDatetime(body.registrationDeadline, 'registrationDeadline', errors);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'selectionReleaseAt')) {
    result.selectionReleaseAt = parseIsoDatetime(body.selectionReleaseAt, 'selectionReleaseAt', errors);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'whatsappGroupUrl')) {
    result.whatsappGroupUrl = checkUrlField(body.whatsappGroupUrl, 'whatsappGroupUrl', errors);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'interviewRequirementsNote')) {
    result.interviewRequirementsNote = checkSafeTextField(
      body.interviewRequirementsNote,
      'interviewRequirementsNote',
      'Ketentuan kehadiran',
      LIMITS.INTERVIEW_REQ_MAX,
      errors,
      { multiline: true },
    );
  }
  if (Object.prototype.hasOwnProperty.call(body, 'contactPersonName')) {
    result.contactPersonName = checkSafeTextField(
      body.contactPersonName,
      'contactPersonName',
      'Nama narahubung',
      LIMITS.CP_NAME_MAX,
      errors,
    );
  }
  if (Object.prototype.hasOwnProperty.call(body, 'contactPersonInfo')) {
    result.contactPersonInfo = checkSafeTextField(
      body.contactPersonInfo,
      'contactPersonInfo',
      'Info narahubung',
      LIMITS.CP_INFO_MAX,
      errors,
    );
  }

  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Validasi pengaturan jadwal gagal', errors);
  }
  if (Object.keys(result).length === 0) {
    throw new HttpError(400, 'Tidak ada field pengaturan jadwal yang dikirim.');
  }
  return result;
};

// Validasi data buat/ubah jadwal wawancara umum (mendukung enum status maupun flag cancelled/published).
const validateInterviewBody = (body = {}) => {
  const errors = {};
  const date = parseIsoDatetime(body.date, 'date', errors, { required: true });
  const location = checkSafeTextField(
    body.location,
    'location',
    'Lokasi wawancara',
    LIMITS.LOCATION_MAX,
    errors,
    { required: true },
  );
  const sessionLabel = checkSafeTextField(
    body.sessionLabel,
    'sessionLabel',
    'Label sesi',
    LIMITS.SESSION_LABEL_MAX,
    errors,
  );
  const link = checkUrlField(body.link, 'link', errors);
  const note = checkSafeTextField(body.note, 'note', 'Catatan wawancara', LIMITS.NOTE_MAX, errors, {
    multiline: true,
  });
  const attendanceRules = checkSafeTextField(
    body.attendanceRules,
    'attendanceRules',
    'Ketentuan kehadiran',
    LIMITS.INTERVIEW_REQ_MAX,
    errors,
    { multiline: true },
  );

  let status;
  if (body.cancelled === true) {
    status = 'cancelled';
  } else if (body.status !== undefined && body.status !== null && String(body.status).trim()) {
    const s = str(body.status);
    if (!VALID_INTERVIEW_STATUSES.includes(s)) {
      errors.status = 'Status jadwal harus draft, published, atau cancelled';
    } else {
      status = s;
    }
  } else {
    status = body.published ? 'published' : 'draft';
  }

  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Validasi jadwal wawancara gagal', errors);
  }
  return { date, location, sessionLabel, link, note, attendanceRules, status };
};

// Validasi data item tahapan kegiatan pendaftaran dinamis (urut tampil 1–50, rentang tanggal, status publikasi).
const validateTimelineBody = (body = {}) => {
  const errors = {};
  const title = checkSafeTextField(
    body.title,
    'title',
    'Judul tahapan kegiatan',
    LIMITS.TIMELINE_TITLE_MAX,
    errors,
    { required: true },
  );
  const description = checkSafeTextField(
    body.description,
    'description',
    'Deskripsi tahapan kegiatan',
    LIMITS.TIMELINE_DESC_MAX,
    errors,
    { multiline: true },
  );
  const startDate = parseIsoDatetime(body.startDate, 'startDate', errors);
  const endDate = parseIsoDatetime(body.endDate, 'endDate', errors);
  if (startDate && endDate && Date.parse(endDate) < Date.parse(startDate)) {
    errors.endDate = 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai';
  }

  let sortOrder = LIMITS.SORT_ORDER_MIN;
  if (body.sortOrder !== undefined && body.sortOrder !== null && String(body.sortOrder).trim() !== '') {
    const rawSort = String(body.sortOrder).trim();
    const parsedSort = Number(rawSort);
    if (
      !INTEGER_STRING_REGEX.test(rawSort) ||
      !Number.isInteger(parsedSort) ||
      parsedSort < LIMITS.SORT_ORDER_MIN ||
      parsedSort > LIMITS.SORT_ORDER_MAX
    ) {
      errors.sortOrder = `Urutan tampil harus bilangan bulat ${LIMITS.SORT_ORDER_MIN}–${LIMITS.SORT_ORDER_MAX}`;
    } else {
      sortOrder = parsedSort;
    }
  }

  const isPublished = body.isPublished === undefined ? true : body.isPublished === true;

  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Validasi tahapan kegiatan gagal', errors);
  }
  return { title, description, startDate, endDate, sortOrder, isPublished };
};

// Validasi payload publikasi pengumuman dan pengiriman notifikasi email ke peserta terkait.
const validatePublishAnnouncementBody = (body = {}) => {
  const errors = {};
  const rawTitle = body.title === undefined || body.title === null || !str(body.title)
    ? 'Pengumuman Hasil Seleksi Administrasi MOKA'
    : body.title;
  const title = checkSafeTextField(
    rawTitle,
    'title',
    'Judul pengumuman',
    LIMITS.EMAIL_SUBJECT_MAX,
    errors,
    { required: true, multiline: false },
  );
  const message = checkSafeTextField(
    body.message,
    'message',
    'Isi pesan pengumuman',
    LIMITS.EMAIL_BODY_MAX,
    errors,
    { required: true, multiline: true },
  );

  const targetStatus = str(body.targetStatus) || 'decided';
  if (!VALID_TARGET_STATUSES.includes(targetStatus)) {
    errors.targetStatus = 'targetStatus harus decided, accepted, rejected, atau all_submitted';
  }
  const publishSelectionNow = body.publishSelectionNow === true;

  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Validasi publikasi pengumuman gagal', errors);
  }
  return { title, message, targetStatus, publishSelectionNow };
};

module.exports = {
  validateScheduleSettingsBody,
  validateInterviewBody,
  validateTimelineBody,
  validatePublishAnnouncementBody,
};
