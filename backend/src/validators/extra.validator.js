// Validasi input untuk Laporan, Pengaturan Tema/Branding, MOKA Assistant FAQ, dan Retensi Data UU PDP.
// Memakai: src/utils/httpError.js, src/utils/inputGuard.js; dipakai oleh: src/controllers/extra.controller.js.
const HttpError = require('../utils/httpError');
const {
  LIMITS,
  INTEGER_STRING_REGEX,
  PRESET_ID_REGEX,
  YEAR_4_REGEX,
  detectUnsafeText,
} = require('../utils/inputGuard');

const REPORT_STATUSES = ['all', 'draft', 'pending', 'accepted', 'rejected'];
const HEX_REGEX = /^#[0-9a-fA-F]{6}$/;
const SAFE_IMG_REGEX = /^(?:\/(?!\/)|https?:\/\/|data:image\/)/;
const LOGO_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
const COVER_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_LOGO_SVG_BYTES = 150 * 1024;
const MAX_LOGO_RASTER_BYTES = 1024 * 1024;
const MAX_COVER_BYTES = 2 * 1024 * 1024;

// Rapikan input string opsional.
const str = (v) => (typeof v === 'string' ? v.trim() : '');

// Validasi filter status global untuk endpoint Laporan & Statistik (FR-4.9.1).
const validateReportQuery = (query = {}) => {
  const status = str(query.status) || 'all';
  if (!REPORT_STATUSES.includes(status)) {
    throw new HttpError(400, 'Filter status laporan harus all, draft, pending, accepted, atau rejected.');
  }
  return { status };
};

// Validasi isi data URI gambar (khususnya sanitasi SVG XSS & batas 150 KB saat disimpan via JSON tema).
const validateImageDataUri = (url, field) => {
  if (!/^data:image\//i.test(url)) return null;
  if (!/^data:image\/svg\+xml/i.test(url)) return null;
  if (field === 'coverUrl') return 'Gambar cover harus berupa JPG, PNG, atau WebP.';

  const commaIdx = url.indexOf(',');
  if (commaIdx === -1) return 'Format data URI SVG logo tidak valid.';

  const header = url.slice(0, commaIdx);
  const rawPayload = url.slice(commaIdx + 1);
  let buffer;
  try {
    buffer = /;base64/i.test(header)
      ? Buffer.from(rawPayload, 'base64')
      : Buffer.from(decodeURIComponent(rawPayload), 'utf8');
  } catch {
    return 'Format data URI SVG logo tidak valid.';
  }

  if (!buffer.length || buffer.length > MAX_LOGO_SVG_BYTES) {
    return 'Ukuran SVG logo maksimal 150 KB.';
  }
  const svgText = buffer.toString('utf8');
  if (!/<svg\b/i.test(svgText)) {
    return 'Isi berkas SVG logo tidak valid.';
  }
  if (/<script\b|javascript:|on[a-z]+\s*=|<foreignObject\b/i.test(svgText)) {
    return 'Berkas SVG mengandung skrip tidak aman dan ditolak.';
  }
  return null;
};

// Validasi pembaruan palet warna tema, preset, eventYear (4 digit 2024–2035), dan registrationNote.
const validateThemeBody = (body = {}) => {
  const errors = {};
  const result = {};

  if (body.presetId !== undefined) {
    const presetId = str(body.presetId);
    if (!PRESET_ID_REGEX.test(presetId)) errors.presetId = 'presetId tidak valid';
    else result.presetId = presetId;
  }

  for (const field of ['brand', 'cocoa', 'canvas', 'paper', 'accent']) {
    if (body[field] !== undefined) {
      const hex = str(body[field]);
      if (!HEX_REGEX.test(hex)) errors[field] = `Warna ${field} harus format hex #rrggbb`;
      else result[field] = hex.toLowerCase();
    }
  }

  for (const field of ['logoUrl', 'coverUrl']) {
    if (body[field] !== undefined) {
      const url = str(body[field]);
      if (!SAFE_IMG_REGEX.test(url)) {
        errors[field] = `URL ${field} tidak valid`;
      } else {
        const dataUriErr = validateImageDataUri(url, field);
        if (dataUriErr) errors[field] = dataUriErr;
        else result[field] = url;
      }
    }
  }

  if (body.eventYear !== undefined) {
    const year = str(body.eventYear);
    const numYear = Number(year);
    if (
      !YEAR_4_REGEX.test(year) ||
      numYear < LIMITS.THEME_YEAR_MIN ||
      numYear > LIMITS.THEME_YEAR_MAX
    ) {
      errors.eventYear = `Tahun penyelenggaraan harus 4 digit antara ${LIMITS.THEME_YEAR_MIN}–${LIMITS.THEME_YEAR_MAX}`;
    } else {
      result.eventYear = year;
    }
  }

  if (body.registrationNote !== undefined) {
    const note = str(body.registrationNote);
    if (note.length > LIMITS.THEME_NOTE_MAX) {
      errors.registrationNote = `Catatan periode maksimal ${LIMITS.THEME_NOTE_MAX} karakter`;
    } else {
      const unsafeNote = detectUnsafeText(note, { multiline: true });
      if (unsafeNote) errors.registrationNote = `Catatan periode ${unsafeNote}`;
      else result.registrationNote = note;
    }
  }

  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Validasi pengaturan tema gagal', errors);
  }
  return result;
};

// Validasi jenis aset branding ('logo' atau 'cover').
const validateBrandingKind = (rawKind) => {
  const kind = str(rawKind);
  if (kind !== 'logo' && kind !== 'cover') {
    throw new HttpError(400, 'Jenis aset branding harus logo atau cover.');
  }
  return kind;
};

// Validasi berkas logo (maks. 150 KB untuk SVG) dan gambar cover (BR-5.5.22).
const validateBrandingFile = (kind, file) => {
  if (!file || !file.buffer) throw new HttpError(400, 'Berkas gambar wajib diunggah.');
  if (file.size <= 0) throw new HttpError(400, 'Berkas gambar tidak boleh kosong.');

  if (kind === 'logo') {
    if (!file.detectedMime || !LOGO_MIMES.includes(file.detectedMime)) {
      throw new HttpError(400, 'Logo harus berupa gambar PNG, JPG, WebP, atau SVG yang aman.');
    }
    if (file.detectedMime === 'image/svg+xml' && file.size > MAX_LOGO_SVG_BYTES) {
      throw new HttpError(413, 'Ukuran SVG logo maksimal 150 KB.');
    }
    if (file.size > MAX_LOGO_RASTER_BYTES) {
      throw new HttpError(413, 'Ukuran berkas logo maksimal 1 MB.');
    }
    return file;
  }

  if (!file.detectedMime || !COVER_MIMES.includes(file.detectedMime)) {
    throw new HttpError(400, 'Gambar cover harus berupa JPG, PNG, atau WebP.');
  }
  if (file.size > MAX_COVER_BYTES) {
    throw new HttpError(413, 'Ukuran gambar cover maksimal 2 MB.');
  }
  return file;
};

// Validasi teks pertanyaan ke chatbot MOKA Assistant (maks. 250 karakter & bebas injeksi).
const validateAssistantQuestion = (body = {}) => {
  const question = str(body.question);
  if (!question) throw new HttpError(400, 'Pertanyaan wajib diisi.');
  if (question.length > LIMITS.CHAT_MAX) {
    throw new HttpError(400, `Pertanyaan maksimal ${LIMITS.CHAT_MAX} karakter.`);
  }
  const unsafe = detectUnsafeText(question, { multiline: false });
  if (unsafe) {
    throw new HttpError(400, `Pertanyaan ${unsafe}.`);
  }
  return { question };
};

// Validasi parameter retensi/anonimisasi data pribadi pasca-periode seleksi (NFR-5.2.4).
const validateRetentionBody = (body = {}) => {
  let olderThanDays = 180;
  if (body.olderThanDays !== undefined && body.olderThanDays !== null && String(body.olderThanDays).trim() !== '') {
    const rawDays = String(body.olderThanDays).trim();
    const parsedDays = Number(rawDays);
    if (
      !INTEGER_STRING_REGEX.test(rawDays) ||
      rawDays.length > 4 ||
      !Number.isInteger(parsedDays) ||
      parsedDays < LIMITS.RETENTION_MIN ||
      parsedDays > LIMITS.RETENTION_MAX
    ) {
      throw new HttpError(
        400,
        `olderThanDays harus bilangan bulat antara ${LIMITS.RETENTION_MIN}–${LIMITS.RETENTION_MAX} hari.`,
      );
    }
    olderThanDays = parsedDays;
  }
  const dryRun = body.dryRun === undefined ? true : body.dryRun === true;
  return { olderThanDays, dryRun };
};

module.exports = {
  validateReportQuery,
  validateThemeBody,
  validateBrandingKind,
  validateBrandingFile,
  validateAssistantQuestion,
  validateRetentionBody,
};
