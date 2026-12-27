// Driver private object storage dual-mode (Supabase Private Storage atau fallback disk privat lokal + HMAC signed URL).
// Memakai: fs/promises, path, crypto, src/config/env.js, src/utils/{crypto,httpError}.js; dipakai oleh: src/services/document.service.js.
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const env = require('../config/env');
const { safeEqual } = require('./crypto');
const HttpError = require('./httpError');

const LOCAL_STORAGE_ROOT = path.resolve(__dirname, '../../storage/private');

// Cek apakah kredensial Supabase Storage REST API sudah dikonfigurasi di .env.
const isSupabaseStorageEnabled = () => Boolean(env.supabase.url && env.supabase.serviceRoleKey);

// Encode path objek per segmen agar aman dipakai pada URL Supabase Storage API.
const encodeStoragePath = (storagePath) =>
  String(storagePath)
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');

// Pastikan path lokal berada di dalam backend/storage/private untuk mencegah path traversal.
const safeLocalPath = (bucket, storagePath) => {
  const safeBucket = path.basename(String(bucket || env.supabase.storageBucket));
  const resolved = path.resolve(LOCAL_STORAGE_ROOT, safeBucket, String(storagePath || ''));
  const rootPrefix = path.resolve(LOCAL_STORAGE_ROOT) + path.sep;
  if (!resolved.startsWith(rootPrefix)) {
    throw new HttpError(403, 'Akses path berkas tidak diizinkan.');
  }
  return resolved;
};

// Tandatangani string payload token download menggunakan HMAC-SHA256.
const signPayload = (encodedPayload) =>
  crypto.createHmac('sha256', env.jwtSecret).update(encodedPayload).digest('base64url');

// Unggah buffer berkas ke Supabase Private Storage atau ke disk privat lokal.
const uploadObject = async ({ bucket = env.supabase.storageBucket, storagePath, buffer, mimeType }) => {
  if (isSupabaseStorageEnabled()) {
    const url = `${env.supabase.url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeStoragePath(storagePath)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.supabase.serviceRoleKey}`,
        apikey: env.supabase.serviceRoleKey,
        'Content-Type': mimeType || 'application/octet-stream',
        'x-upsert': 'true',
      },
      body: buffer,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('[storage] Gagal unggah ke Supabase:', res.status, detail);
      throw new HttpError(502, 'Gagal menyimpan berkas ke penyimpanan privat.');
    }
    return { bucket, storagePath, provider: 'supabase' };
  }

  const filePath = safeLocalPath(bucket, storagePath);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, buffer);
  return { bucket, storagePath, provider: 'local' };
};

// Hapus berkas dari storage privat (abaikan error jika berkas memang sudah tidak ada).
const deleteObject = async ({ bucket = env.supabase.storageBucket, storagePath }) => {
  if (!storagePath) return;
  if (isSupabaseStorageEnabled()) {
    const url = `${env.supabase.url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeStoragePath(storagePath)}`;
    await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${env.supabase.serviceRoleKey}`,
        apikey: env.supabase.serviceRoleKey,
      },
      signal: AbortSignal.timeout(10000),
    }).catch(() => {});
    return;
  }

  const filePath = safeLocalPath(bucket, storagePath);
  await fs.unlink(filePath).catch(() => {});
};

// Buat signed URL akses sementara dengan masa berlaku dibatasi ketat <= 300 detik (5 menit).
const createSignedUrl = async ({
  bucket = env.supabase.storageBucket,
  storagePath,
  filename,
  mimeType,
  expiresInSeconds,
}) => {
  const ttl = Math.min(Math.max(Number(expiresInSeconds) || env.signedUrlExpiresSeconds, 30), 300);
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();

  if (isSupabaseStorageEnabled()) {
    const url = `${env.supabase.url}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${encodeStoragePath(storagePath)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.supabase.serviceRoleKey}`,
        apikey: env.supabase.serviceRoleKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: ttl }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      throw new HttpError(502, 'Gagal membuat tautan berkas sementara.');
    }
    const data = await res.json();
    const signedPath = data.signedURL || data.signedUrl || '';
    const fullUrl = signedPath.startsWith('http') ? signedPath : `${env.supabase.url}/storage/v1${signedPath}`;
    return { url: fullUrl, expiresAt, expiresInSeconds: ttl };
  }

  const payload = {
    bucket,
    storagePath,
    filename: filename || path.basename(storagePath),
    mimeType: mimeType || 'application/octet-stream',
    exp: Date.now() + ttl * 1000,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signPayload(encodedPayload);
  const token = `${encodedPayload}.${signature}`;
  return {
    url: `${env.appBaseUrl}/api/documents/signed-download?token=${encodeURIComponent(token)}`,
    expiresAt,
    expiresInSeconds: ttl,
  };
};

// Verifikasi token HMAC signed-download lokal dan baca buffer berkas privat jika masih berlaku.
const verifySignedDownloadToken = async (token) => {
  if (!token || typeof token !== 'string') {
    throw new HttpError(403, 'Tautan berkas tidak valid atau sudah kedaluwarsa.');
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    throw new HttpError(403, 'Tautan berkas tidak valid atau sudah kedaluwarsa.');
  }
  const [encodedPayload, signature] = parts;
  const expected = signPayload(encodedPayload);
  if (!safeEqual(signature, expected)) {
    throw new HttpError(403, 'Tautan berkas tidak valid atau sudah kedaluwarsa.');
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    throw new HttpError(403, 'Tautan berkas tidak valid atau sudah kedaluwarsa.');
  }

  if (!payload?.storagePath || !payload?.exp || Date.now() > Number(payload.exp)) {
    throw new HttpError(403, 'Tautan berkas telah kedaluwarsa. Minta tautan baru.');
  }

  const filePath = safeLocalPath(payload.bucket, payload.storagePath);
  let buffer;
  try {
    buffer = await fs.readFile(filePath);
  } catch {
    throw new HttpError(404, 'Berkas tidak ditemukan di penyimpanan privat.');
  }
  return {
    buffer,
    mimeType: payload.mimeType || 'application/octet-stream',
    filename: payload.filename || path.basename(payload.storagePath),
  };
};

// Baca isi buffer berkas dari private storage (Supabase atau disk privat lokal) untuk pemrosesan server (mis. ATS AI).
const readObjectBuffer = async ({ bucket = env.supabase.storageBucket, storagePath }) => {
  if (!storagePath) return null;
  if (isSupabaseStorageEnabled()) {
    const url = `${env.supabase.url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeStoragePath(storagePath)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${env.supabase.serviceRoleKey}`,
        apikey: env.supabase.serviceRoleKey,
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  }

  const filePath = safeLocalPath(bucket, storagePath);
  try {
    return await fs.readFile(filePath);
  } catch {
    return null;
  }
};

module.exports = {
  isSupabaseStorageEnabled,
  uploadObject,
  deleteObject,
  readObjectBuffer,
  createSignedUrl,
  verifySignedDownloadToken,
};
