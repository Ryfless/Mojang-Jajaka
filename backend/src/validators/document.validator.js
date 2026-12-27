// Validasi jenis dokumen, ukuran, magic-bytes MIME file, foto profil, dan parameter UUID.
// Memakai: src/utils/httpError.js, src/config/env.js, src/constants/moka.constants.js; dipakai oleh: src/controllers/document.controller.js.
const env = require('../config/env');
const HttpError = require('../utils/httpError');
const { UPLOAD_DOCUMENT_KINDS } = require('../constants/moka.constants');

const PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const DOC_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const PHOTO_KINDS = new Set(['portrait', 'fullBody', 'closeUp']);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Validasi jenis slot unggah dokumen (menolak template yang hanya untuk diunduh).
const validateDocumentKind = (rawKind) => {
  const kind = typeof rawKind === 'string' ? rawKind.trim() : '';
  if (kind === 'parentPermission' || kind === 'registrationForm') {
    throw new HttpError(400, 'Template hanya untuk diunduh dan tidak perlu diunggah kembali.');
  }
  if (!UPLOAD_DOCUMENT_KINDS.includes(kind)) {
    throw new HttpError(400, 'Jenis dokumen tidak valid.');
  }
  return kind;
};

// Validasi ukuran dan tipe MIME asli (magic bytes) berkas dokumen berdasarkan slotnya.
const validateDocumentFile = (kind, file) => {
  if (!file || !file.buffer) {
    throw new HttpError(400, 'Berkas dokumen wajib diunggah.');
  }
  if (file.size <= 0) {
    throw new HttpError(400, 'Berkas tidak boleh kosong (0 byte).');
  }
  if (file.size > env.maxDocumentSizeBytes) {
    throw new HttpError(413, 'Ukuran dokumen melebihi batas maksimal 5 MB.');
  }

  const allowedMimes = PHOTO_KINDS.has(kind) ? PHOTO_MIMES : DOC_MIMES;
  if (!file.detectedMime || !allowedMimes.includes(file.detectedMime)) {
    const formatText = PHOTO_KINDS.has(kind) ? 'JPG, PNG, atau WebP' : 'PDF, JPG, PNG, atau WebP';
    throw new HttpError(400, `Format atau isi berkas tidak didukung. Gunakan berkas ${formatText} yang valid.`);
  }
  return file;
};

// Validasi berkas foto profil terpisah (JPG/PNG/WebP valid, bukan 0 byte, dalam batas ukuran).
const validateProfilePhotoFile = (file) => {
  if (!file || !file.buffer) {
    throw new HttpError(400, 'Berkas foto profil wajib diunggah.');
  }
  if (file.size <= 0) {
    throw new HttpError(400, 'Berkas foto profil tidak boleh kosong.');
  }
  if (file.size > env.maxAvatarSizeBytes) {
    throw new HttpError(413, 'Ukuran foto profil melebihi batas maksimal 2 MB.');
  }
  if (!file.detectedMime || !PHOTO_MIMES.includes(file.detectedMime)) {
    throw new HttpError(400, 'Foto profil harus berupa gambar JPG, PNG, atau WebP yang valid.');
  }
  return file;
};

// Validasi format UUID untuk parameter route (mis. :id dokumen).
const validateUuidParam = (value, label = 'ID') => {
  const id = typeof value === 'string' ? value.trim() : '';
  if (!UUID_REGEX.test(id)) {
    throw new HttpError(400, `Format ${label} tidak valid.`);
  }
  return id;
};

module.exports = {
  validateDocumentKind,
  validateDocumentFile,
  validateProfilePhotoFile,
  validateUuidParam,
};
