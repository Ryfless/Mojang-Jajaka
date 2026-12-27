// Middleware autentikasi khusus dashboard admin LLM & RAG (port 4001) memakai password di .env dan cookie HttpOnly.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const HttpError = require('../utils/httpError');

const ADMIN_COOKIE_NAME = 'moka_llm_admin_token';
const TOKEN_PURPOSE = 'llm_admin';

// Parse header Cookie menjadi objek sederhana tanpa dependensi cookie-parser.
const parseCookies = (cookieHeader = '') => {
  const result = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
};

// Ambil token sesi admin dari cookie HttpOnly atau header Authorization Bearer.
const extractAdminToken = (req) => {
  const auth = String(req.headers.authorization || '');
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[ADMIN_COOKIE_NAME] || '';
};

// Bandingkan password dengan timingSafeEqual memakai digest SHA-256 (panjang selalu 32 byte).
const verifyAdminPassword = (submitted) => {
  const configured = env.llmAdmin.password;
  if (!configured) return false;
  const a = crypto.createHash('sha256').update(String(submitted || ''), 'utf8').digest();
  const b = crypto.createHash('sha256').update(String(configured), 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
};

// Verifikasi JWT admin masih valid dan memiliki purpose llm_admin.
const isRequestAuthenticated = (req) => {
  const token = extractAdminToken(req);
  if (!token) return false;
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    return payload && payload.purpose === TOKEN_PURPOSE;
  } catch {
    return false;
  }
};

// Pembatas percobaan login untuk mencegah brute-force password admin.
const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Terlalu banyak percobaan login. Silakan coba lagi dalam 15 menit.',
  },
});

// Handler POST /admin-api/auth/login.
const handleAdminLogin = (req, res) => {
  if (!env.llmAdmin.password) {
    throw new HttpError(
      503,
      'LLM_ADMIN_PASSWORD belum diatur di backend/.env. Isi variabel tersebut lalu restart server.',
    );
  }
  const password = req.body?.password;
  if (!password || !verifyAdminPassword(password)) {
    throw new HttpError(401, 'Password admin LLM tidak valid.');
  }

  const expiresInHours = env.llmAdmin.sessionTtlHours;
  const token = jwt.sign({ purpose: TOKEN_PURPOSE }, env.jwtSecret, {
    expiresIn: `${expiresInHours}h`,
  });

  const cookieParts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Strict',
    `Max-Age=${expiresInHours * 3600}`,
  ];
  res.setHeader('Set-Cookie', cookieParts.join('; '));
  return res.json({ success: true, authenticated: true, expiresInHours });
};

// Handler POST /admin-api/auth/logout.
const handleAdminLogout = (req, res) => {
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0`,
  );
  return res.json({ success: true, authenticated: false });
};

// Handler GET /admin-api/auth/me.
const handleAdminMe = (req, res) => {
  return res.json({
    success: true,
    authenticated: isRequestAuthenticated(req),
    passwordConfigured: Boolean(env.llmAdmin.password),
    port: env.llmAdmin.port,
    host: env.llmAdmin.host,
  });
};

// Middleware proteksi seluruh endpoint /admin-api/* selain autentikasi.
const requireAdminAuth = (req, res, next) => {
  if (!isRequestAuthenticated(req)) {
    throw new HttpError(401, 'Sesi dashboard admin tidak valid atau telah berakhir. Silakan login kembali.');
  }
  return next();
};

module.exports = {
  ADMIN_COOKIE_NAME,
  loginRateLimiter,
  handleAdminLogin,
  handleAdminLogout,
  handleAdminMe,
  requireAdminAuth,
};
