// Middleware autentikasi JWT, validasi sesi aktif/idle timeout, dan otorisasi peran (RBAC).
// Memakai: jsonwebtoken, src/config/{env,db}.js, src/utils/httpError.js; dipakai oleh: src/routes/auth.routes.js dan rute terproteksi lainnya.
const jwt = require('jsonwebtoken');

const env = require('../config/env');
const db = require('../config/db');
const HttpError = require('../utils/httpError');

// Ambil token JWT dari header Authorization Bearer atau cookie moka_access_token jika ada.
const extractBearerToken = (req) => {
  const authHeader = req?.headers?.authorization || '';
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const cookieHeader = req?.headers?.cookie || '';
  if (typeof cookieHeader === 'string' && cookieHeader) {
    const pair = cookieHeader
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('moka_access_token='));
    if (pair) {
      const value = pair.slice('moka_access_token='.length).trim();
      if (value) return decodeURIComponent(value);
    }
  }

  return null;
};

// Verifikasi token JWT, cek sesi di user_sessions, terapkan idle timeout CMS, lalu isi req.user.
const authenticate = async (req, res, next) => {
  const token = extractBearerToken(req);
  if (!token) {
    throw new HttpError(401, 'Autentikasi diperlukan. Silakan login terlebih dahulu.');
  }

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new HttpError(401, 'Token autentikasi tidak valid atau telah kedaluwarsa.');
  }

  if (!payload?.sub || !payload?.jti) {
    throw new HttpError(401, 'Token autentikasi tidak valid atau telah kedaluwarsa.');
  }

  const { rows } = await db.query(
    `SELECT s.id AS session_id, s.last_activity_at, s.expires_at, s.revoked_at,
            u.id, u.name, u.email, u.role, u.email_verified_at
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.user_id = $2
     LIMIT 1`,
    [payload.jti, payload.sub],
  );
  const row = rows[0];
  if (!row || row.revoked_at || new Date(row.expires_at) <= new Date()) {
    throw new HttpError(401, 'Sesi telah berakhir atau dicabut. Silakan login kembali.');
  }

  if (row.role === 'committee') {
    const idleMs = Date.now() - Date.parse(row.last_activity_at);
    if (idleMs > env.cmsSessionIdleMinutes * 60 * 1000) {
      await db.query('UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1', [row.session_id]);
      throw new HttpError(
        401,
        'Sesi panitia berakhir karena tidak aktif terlalu lama. Silakan login kembali.',
      );
    }
  }

  await db.query('UPDATE user_sessions SET last_activity_at = NOW() WHERE id = $1', [row.session_id]);

  req.user = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    emailVerifiedAt: row.email_verified_at,
    sessionId: row.session_id,
  };
  return next();
};

// Factory middleware RBAC untuk membatasi endpoint hanya bagi peran yang diizinkan.
const requireRole =
  (...allowedRoles) =>
  (req, res, next) => {
    if (!req.user) {
      throw new HttpError(401, 'Autentikasi diperlukan. Silakan login terlebih dahulu.');
    }
    if (!allowedRoles.includes(req.user.role)) {
      throw new HttpError(403, 'Anda tidak memiliki hak akses untuk fitur ini.');
    }
    return next();
  };

module.exports = {
  extractBearerToken,
  authenticate,
  requireRole,
  requireParticipant: requireRole('participant'),
  requireCommittee: requireRole('committee'),
};
