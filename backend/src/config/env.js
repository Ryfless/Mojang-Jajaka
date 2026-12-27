// Memuat dan memvalidasi variabel lingkungan dari backend/.env.
// Dipakai oleh: src/app.js, src/server.js, src/config/{db,swagger}.js, src/services/{auth,document}.service.js, src/middlewares/{auth.middleware,errorHandler}.js, dan src/utils/{crypto,mailer,recaptcha,storage,gemini}.js.
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

// Pastikan seluruh variabel lingkungan wajib sudah terisi sebelum server jalan.
const required = ['DATABASE_URL', 'JWT_SECRET', 'RECAPTCHA_SECRET_KEY'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  throw new Error(`Environment variable wajib belum diisi: ${missing.join(', ')}`);
}
if (!(process.env.RESEND_API_KEY || '').trim()) {
  console.warn(
    '[mail] Peringatan: RESEND_API_KEY belum diisi di backend/.env. Pengiriman email nyata via Resend belum aktif.',
  );
}

// Ubah nilai string env menjadi integer dengan nilai default jika tidak valid.
const toInt = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isNaN(n) ? fallback : n;
};

module.exports = {
  port: toInt(process.env.PORT, 4000),
  appBaseUrl: (process.env.APP_BASE_URL || 'http://localhost:4000').replace(/\/$/, ''),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL,
  databaseSsl: process.env.DATABASE_SSL !== 'false',
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  recaptchaSecretKey: process.env.RECAPTCHA_SECRET_KEY,
  recaptchaMinScore: Number.parseFloat(process.env.RECAPTCHA_MIN_SCORE || '0.5'),
  resendApiKey: (process.env.RESEND_API_KEY || '').trim(),
  mailFrom: process.env.MAIL_FROM || 'MOKA Kabupaten Bogor <onboarding@resend.dev>',
  frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, ''),
  emailVerificationExpiresMinutes: toInt(process.env.EMAIL_VERIFICATION_EXPIRES_MINUTES, 60),
  otpExpiresMinutes: toInt(process.env.OTP_EXPIRES_MINUTES, 5),
  otpMaxAttempts: toInt(process.env.OTP_MAX_ATTEMPTS, 5),
  otpResendCooldownSeconds: toInt(process.env.OTP_RESEND_COOLDOWN_SECONDS, 60),
  otpLockMinutes: toInt(process.env.OTP_LOCK_MINUTES, 15),
  cmsSessionIdleMinutes: toInt(process.env.CMS_SESSION_IDLE_MINUTES, 30),
  // Konfigurasi private object storage (opsional Supabase Storage; fallback ke disk privat lokal).
  supabase: {
    url: (process.env.SUPABASE_URL || '').replace(/\/$/, ''),
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    storageBucket: process.env.SUPABASE_STORAGE_BUCKET || 'moka-documents',
  },
  // Pastikan masa berlaku signed URL selalu dalam rentang aman 30–300 detik (<= 5 menit sesuai NFR-5.3.4).
  signedUrlExpiresSeconds: Math.min(Math.max(toInt(process.env.SIGNED_URL_EXPIRES_SECONDS, 300), 30), 300),
  maxDocumentSizeBytes: toInt(process.env.MAX_DOCUMENT_SIZE_BYTES, 5 * 1024 * 1024),
  maxAvatarSizeBytes: toInt(process.env.MAX_AVATAR_SIZE_BYTES, 2 * 1024 * 1024),
  // Pengaturan CORS credentials & cookie HttpOnly (NFR-5.3.6).
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  cookieSameSite: process.env.COOKIE_SAME_SITE || 'lax',
  cookieSecure:
    process.env.COOKIE_SECURE === 'true' ||
    (process.env.COOKIE_SECURE !== 'false' && (process.env.NODE_ENV || 'development') === 'production'),
  // Pengaturan Gemini AI opsional untuk ATS CV & Chatbot FAQ (timeout <= 30 detik sesuai NFR-5.1.4).
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    chatModel: process.env.GEMINI_CHAT_MODEL || 'gemini-2.5-flash-lite',
    timeoutMs: Math.min(Math.max(toInt(process.env.ATS_TIMEOUT_MS, 25000), 3000), 30000),
    chatTimeoutMs: Math.min(Math.max(toInt(process.env.CHAT_TIMEOUT_MS, 15000), 3000), 30000),
  },
  // Pengaturan dashboard admin khusus konfigurasi LLM & RAG chatbot (port backend terpisah).
  llmAdmin: {
    enabled: process.env.LLM_ADMIN_ENABLED !== 'false',
    port: toInt(process.env.LLM_ADMIN_PORT, 4001),
    host: process.env.LLM_ADMIN_HOST || '127.0.0.1',
    password: process.env.LLM_ADMIN_PASSWORD || '',
    sessionTtlHours: Math.min(Math.max(toInt(process.env.LLM_ADMIN_SESSION_HOURS, 12), 1), 168),
    encryptionKey: process.env.LLM_ENCRYPTION_KEY || '',
    maxRagPdfBytes: Math.min(
      Math.max(toInt(process.env.MAX_RAG_PDF_SIZE_BYTES, 15 * 1024 * 1024), 1024 * 1024),
      50 * 1024 * 1024,
    ),
  },
};
