// Middleware parser multipart/form-data native (Node.js v24) dan deteksi MIME via magic bytes.
// Memakai: src/utils/httpError.js; dipakai oleh: src/routes/participant.routes.js (serta upload branding Modul 8).
const HttpError = require('../utils/httpError');
const { LIMITS, validateSafeFilename } = require('../utils/inputGuard');

// Deteksi tipe MIME sebenarnya dari header biner file (magic bytes) serta sanitasi opsional SVG khusus logo.
const detectMimeFromBuffer = (buffer, { allowSvg = false } = {}) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;

  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (allowSvg) {
    const head = buffer.subarray(0, 512).toString('utf8');
    if (/^\s*(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b/i.test(head)) {
      const fullText = buffer.toString('utf8');
      if (/<script\b|javascript:|on[a-z]+\s*=/i.test(fullText)) {
        throw new HttpError(400, 'Berkas SVG mengandung skrip tidak aman dan ditolak.');
      }
      return 'image/svg+xml';
    }
  }
  return null;
};

// Baca stream request hingga batas byte maksimal agar upload berlebih segera ditolak (413).
const readRequestBuffer = (req, hardLimitBytes) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > hardLimitBytes) {
        aborted = true;
        req.resume();
        reject(new HttpError(413, 'Ukuran berkas melebihi batas maksimal yang diizinkan.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!aborted) resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });

// Factory middleware untuk mem-parsing 1 berkas multipart/form-data ke req.uploadedFile.
const parseSingleFileUpload = ({ fieldName = 'file', maxBytes = 5 * 1024 * 1024, allowSvg = false } = {}) => {
  const overheadBytes = 256 * 1024;

  return async (req, res, next) => {
    const contentType = String(req.headers['content-type'] || '');
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      throw new HttpError(400, 'Content-Type wajib berupa multipart/form-data.');
    }

    const rawBuffer = await readRequestBuffer(req, maxBytes + overheadBytes);
    let formData;
    try {
      formData = await new Response(rawBuffer, { headers: { 'content-type': contentType } }).formData();
    } catch {
      throw new HttpError(400, 'Format multipart/form-data tidak valid.');
    }

    const file = formData.get(fieldName);
    if (!file || typeof file.arrayBuffer !== 'function') {
      throw new HttpError(400, `Field berkas '${fieldName}' wajib disertakan.`);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length === 0) {
      throw new HttpError(400, 'Berkas tidak boleh kosong (0 byte).');
    }
    if (buffer.length > maxBytes) {
      const limitLabel =
        maxBytes >= 1024 * 1024
          ? `${Math.round((maxBytes / (1024 * 1024)) * 10) / 10} MB`
          : `${Math.round(maxBytes / 1024)} KB`;
      throw new HttpError(413, `Ukuran berkas melebihi batas maksimal ${limitLabel}.`);
    }

    const nameCheck = validateSafeFilename(String(file.name || 'upload'), LIMITS.FILENAME_MAX);
    if (!nameCheck.ok) {
      throw new HttpError(400, nameCheck.error);
    }
    const detectedMime = detectMimeFromBuffer(buffer, { allowSvg });
    req.uploadedFile = {
      originalName: nameCheck.value,
      declaredMime: file.type || '',
      mimeType: detectedMime || file.type || 'application/octet-stream',
      detectedMime,
      size: buffer.length,
      buffer,
    };
    return next();
  };
};

module.exports = { detectMimeFromBuffer, parseSingleFileUpload };
