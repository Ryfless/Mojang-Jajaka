// Validasi input pengaturan jadwal/batas waktu WIB, jadwal interview, timeline, dan pengumuman email.
// Memakai: src/utils/httpError.js; dipakai oleh: src/controllers/schedule.controller.js.
const HttpError = require('../utils/httpError');

const VALID_INTERVIEW_STATUSES = ['draft', 'published', 'cancelled'];
const VALID_TARGET_STATUSES = ['decided', 'accepted', 'rejected', 'all_submitted'];

// Rapikan input string opsional.
const str = (v) => (typeof v === 'string' ? v.trim() : '');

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

// Validasi URL opsional agar hanya mengizinkan protokol http:// atau https://.
const validateHttpUrl = (value, fieldName, errors) => {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) return null;
  const raw = str(value);
  if (raw.length > 2000 || !/^https?:\/\/\S+$/i.test(raw)) {
    errors[fieldName] = 'Gunakan tautan yang diawali http:// atau https://';
    return null;
  }
  return raw;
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
    result.whatsappGroupUrl = validateHttpUrl(body.whatsappGroupUrl, 'whatsappGroupUrl', errors);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'interviewRequirementsNote')) {
    const val = str(body.interviewRequirementsNote);
    if (val.length > 4000) errors.interviewRequirementsNote = 'Ketentuan kehadiran maksimal 4000 karakter';
    else result.interviewRequirementsNote = val || null;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'contactPersonName')) {
    const val = str(body.contactPersonName);
    if (val.length > 150) errors.contactPersonName = 'Nama contact person maksimal 150 karakter';
    else result.contactPersonName = val || null;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'contactPersonInfo')) {
    const val = str(body.contactPersonInfo);
    if (val.length > 1000) errors.contactPersonInfo = 'Info contact person maksimal 1000 karakter';
    else result.contactPersonInfo = val || null;
  }

  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Validasi pengaturan jadwal gagal', errors);
  }
  if (Object.keys(result).length === 0) {
    throw new HttpError(400, 'Tidak ada field pengaturan jadwal yang dikirim.');
  }
  return result;
};

// Validasi data buat/ubah jadwal interview umum (mendukung enum status maupun flag cancelled/published).
const validateInterviewBody = (body = {}) => {
  const errors = {};
  const date = parseIsoDatetime(body.date, 'date', errors, { required: true });
  const location = str(body.location);
  if (!location) errors.location = 'Lokasi interview wajib diisi';
  else if (location.length > 500) errors.location = 'Lokasi maksimal 500 karakter';

  const sessionLabel = str(body.sessionLabel).slice(0, 150) || null;
  const link = validateHttpUrl(body.link, 'link', errors);
  const note = str(body.note).slice(0, 4000) || null;
  const attendanceRules = str(body.attendanceRules).slice(0, 4000) || null;

  let status;
  if (body.cancelled === true) {
    // Prioritaskan flag pembatalan agar payload lama yang masih memuat status 'published' tetap dibatalkan.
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
    throw new HttpError(400, 'Validasi jadwal interview gagal', errors);
  }
  return { date, location, sessionLabel, link, note, attendanceRules, status };
};

// Validasi data item timeline pendaftaran dinamis (urut tampil, rentang tanggal, status publikasi).
const validateTimelineBody = (body = {}) => {
  const errors = {};
  const title = str(body.title);
  if (!title) errors.title = 'Judul timeline wajib diisi';
  else if (title.length > 200) errors.title = 'Judul maksimal 200 karakter';

  const description = str(body.description).slice(0, 2000) || null;
  const startDate = parseIsoDatetime(body.startDate, 'startDate', errors);
  const endDate = parseIsoDatetime(body.endDate, 'endDate', errors);
  if (startDate && endDate && Date.parse(endDate) < Date.parse(startDate)) {
    errors.endDate = 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai';
  }

  const sortOrder = body.sortOrder !== undefined ? Number.parseInt(body.sortOrder, 10) : 0;
  if (!Number.isInteger(sortOrder) || sortOrder < 0) {
    errors.sortOrder = 'Urutan tampil harus bilangan bulat >= 0';
  }
  const isPublished = body.isPublished === undefined ? true : body.isPublished === true;

  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Validasi item timeline gagal', errors);
  }
  return { title, description, startDate, endDate, sortOrder, isPublished };
};

// Validasi payload publikasi pengumuman dan pengiriman notifikasi email ke peserta terkait.
const validatePublishAnnouncementBody = (body = {}) => {
  const errors = {};
  const title = str(body.title) || 'Pengumuman Hasil Seleksi Administrasi MOKA';
  if (title.length > 200) errors.title = 'Judul pengumuman maksimal 200 karakter';

  const message = str(body.message);
  if (!message) errors.message = 'Isi pesan pengumuman wajib diisi';
  else if (message.length > 4000) errors.message = 'Pesan maksimal 4000 karakter';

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
