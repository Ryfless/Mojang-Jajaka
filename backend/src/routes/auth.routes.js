// Definisi 10 rute /api/auth/*, pemasangan rate limiter & auth/RBAC middleware, serta anotasi Swagger.
// Memakai: src/controllers/auth.controller.js, src/middlewares/{rateLimiters,auth.middleware}.js; dimount di: src/app.js, dibaca: src/config/swagger.js.
const { Router } = require('express');
const c = require('../controllers/auth.controller');
const rl = require('../middlewares/rateLimiters');
const { authenticate, requireCommittee } = require('../middlewares/auth.middleware');

const router = Router();

// Terapkan rate limiter umum ke seluruh endpoint /api/auth.
router.use(rl.authLimiter);

/**
 * @openapi
 * /api/auth/register:
 *   post:
 *     tags: [Auth / User Management]
 *     summary: Registrasi akun peserta + reCAPTCHA + kirim direct link verifikasi email
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/RegisterRequest' }
 *     responses:
 *       201:
 *         description: Registrasi berhasil, link verifikasi dikirim ke email
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message: { type: string }
 *                 user: { $ref: '#/components/schemas/User' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       403: { description: Verifikasi reCAPTCHA gagal }
 *       409: { description: Email sudah terdaftar }
 *       429: { $ref: '#/components/responses/TooManyRequests' }
 */
// Daftarkan akun peserta baru dengan rate limit registrasi.
router.post('/register', rl.registerLimiter, c.register);

/**
 * @openapi
 * /api/auth/verify-email:
 *   get:
 *     tags: [Auth / User Management]
 *     summary: Verifikasi email melalui direct link (token sekali pakai)
 *     parameters:
 *       - in: query
 *         name: token
 *         required: true
 *         schema: { type: string }
 *         description: Token mentah dari link di email
 *     responses:
 *       200:
 *         description: Email berhasil diverifikasi
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message: { type: string }
 *                 user: { $ref: '#/components/schemas/User' }
 *       400: { description: Token tidak valid, sudah dipakai, atau kedaluwarsa }
 *       429: { $ref: '#/components/responses/TooManyRequests' }
 */
// Verifikasi email menggunakan token dari direct link.
router.get('/verify-email', c.verifyEmail);

/**
 * @openapi
 * /api/auth/resend-verification:
 *   post:
 *     tags: [Auth / User Management]
 *     summary: Kirim ulang direct link verifikasi email (token lama dibatalkan)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/EmailRecaptchaRequest' }
 *     responses:
 *       200:
 *         description: Respons generik (link dikirim bila akun ada & belum terverifikasi)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MessageResponse' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       403: { description: Verifikasi reCAPTCHA gagal }
 *       429: { $ref: '#/components/responses/TooManyRequests' }
 */
// Kirim ulang email verifikasi dengan pembatasan frekuensi kirim email.
router.post('/resend-verification', rl.emailLimiter, c.resendVerification);

/**
 * @openapi
 * /api/auth/login:
 *   post:
 *     tags: [Auth / User Management]
 *     summary: Login + reCAPTCHA (email wajib sudah terverifikasi)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/LoginRequest' }
 *     responses:
 *       200:
 *         description: Login berhasil, mengembalikan JWT dan data user
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/LoginResponse' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { description: Email atau kata sandi salah }
 *       403: { description: Email belum diverifikasi / reCAPTCHA gagal }
 *       429: { $ref: '#/components/responses/TooManyRequests' }
 */
// Autentikasi login pengguna dengan pembatasan percobaan brute force.
router.post('/login', rl.loginLimiter, c.login);

/**
 * @openapi
 * /api/auth/forgot-password:
 *   post:
 *     tags: [Auth / User Management]
 *     summary: Minta kode OTP 6 digit untuk reset kata sandi
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/EmailRecaptchaRequest' }
 *     responses:
 *       200:
 *         description: Respons generik (OTP dikirim bila email terdaftar & terverifikasi)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MessageResponse' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       403: { description: Verifikasi reCAPTCHA gagal }
 *       429: { description: Terlalu banyak permintaan / cooldown resend 60 detik / OTP sedang diblokir }
 */
// Kirim OTP reset password ke email dengan pembatasan frekuensi kirim email.
router.post('/forgot-password', rl.emailLimiter, c.forgotPassword);

/**
 * @openapi
 * /api/auth/verify-otp:
 *   post:
 *     tags: [Auth / User Management]
 *     summary: Verifikasi kode OTP reset kata sandi (maks. 5 percobaan, blokir 15 menit)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/VerifyOtpRequest' }
 *     responses:
 *       200:
 *         description: OTP valid, mengembalikan resetToken sementara
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/VerifyOtpResponse' }
 *       400: { description: OTP salah / kedaluwarsa }
 *       429: { description: Percobaan OTP melebihi batas (diblokir sementara) }
 */
// Validasi kode OTP 6 digit dengan pembatasan percobaan OTP.
router.post('/verify-otp', rl.otpLimiter, c.verifyOtp);

/**
 * @openapi
 * /api/auth/reset-password:
 *   post:
 *     tags: [Auth / User Management]
 *     summary: Atur kata sandi baru menggunakan OTP atau resetToken yang sudah diverifikasi
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ResetPasswordRequest' }
 *     responses:
 *       200:
 *         description: Kata sandi berhasil diperbarui dan seluruh sesi lama dicabut
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MessageResponse' }
 *       400: { description: Validasi gagal / OTP atau resetToken tidak valid, belum diverifikasi, atau sudah dipakai }
 *       429: { description: Percobaan OTP melebihi batas }
 */
// Perbarui kata sandi dengan OTP/resetToken terverifikasi dan pembatasan percobaan OTP.
router.post('/reset-password', rl.otpLimiter, c.resetPassword);

/**
 * @openapi
 * /api/auth/me:
 *   get:
 *     tags: [Auth / User Management]
 *     summary: Ambil profil pengguna dari sesi JWT aktif
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Profil pengguna aktif
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MeResponse' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 */
// Ambil profil pengguna yang sedang terautentikasi.
router.get('/me', authenticate, c.me);

/**
 * @openapi
 * /api/auth/logout:
 *   post:
 *     tags: [Auth / User Management]
 *     summary: Logout dan cabut sesi JWT aktif di server
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Logout berhasil
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MessageResponse' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 */
// Cabut sesi aktif pengguna saat logout.
router.post('/logout', authenticate, c.logout);

/**
 * @openapi
 * /api/auth/committee-check:
 *   get:
 *     tags: [Auth / User Management]
 *     summary: Uji otorisasi RBAC khusus peran panitia (committee)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Akses CMS Panitia diizinkan
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MeResponse' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Verifikasi akses khusus peran committee (uji RBAC).
router.get('/committee-check', authenticate, requireCommittee, c.committeeCheck);

module.exports = router;
