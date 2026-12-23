// Handler HTTP untuk 10 endpoint autentikasi & sesi; dipanggil oleh: src/routes/auth.routes.js.
// Memanggil: src/config/env.js, src/utils/{httpError,recaptcha}.js, src/validators/auth.validator.js, dan src/services/auth.service.js.
const env = require('../config/env');
const HttpError = require('../utils/httpError');
const authService = require('../services/auth.service');
const { verifyRecaptcha } = require('../utils/recaptcha');
const v = require('../validators/auth.validator');

// Susun opsi cookie HttpOnly aman untuk sesi JWT (NFR-5.3.6).
const cookieOptions = (maxAge) => ({
  httpOnly: true,
  sameSite: env.cookieSameSite,
  secure: env.cookieSecure,
  path: '/',
  ...(maxAge ? { maxAge } : {}),
});

// Samarkan bagian lokal alamat email untuk tampilan UI verifikasi OTP.
const maskEmail = (email) => {
  const [local = '', domain = ''] = String(email || '').split('@');
  if (!domain) return email;
  const maskedLocal =
    local.length > 2 ? `${local[0]}***${local[local.length - 1]}` : `${local[0] || '*'}***`;
  return `${maskedLocal}@${domain}`;
};

// Tangani registrasi akun peserta, verifikasi reCAPTCHA, dan kirim email aktivasi.
const register = async (req, res) => {
  const input = v.validateRegister(req.body);
  await verifyRecaptcha(input.recaptchaToken, req.ip);
  const { user, emailSent } = await authService.register(input);

  res.status(201).json({
    message: emailSent
      ? 'Registrasi berhasil. Silakan cek kotak masuk email Anda dan klik link verifikasi untuk mengaktifkan akun.'
      : 'Registrasi berhasil, namun email verifikasi gagal dikirim. Silakan gunakan fitur kirim ulang link verifikasi.',
    user,
  });
};

// Tangani verifikasi email melalui query token direct link.
const verifyEmail = async (req, res) => {
  const input = v.validateVerifyEmailToken(req.query);
  const user = await authService.verifyEmail(input);
  res.status(200).json({ message: 'Email berhasil diverifikasi. Akun Anda siap digunakan untuk login.', user });
};

// Tangani permintaan kirim ulang link verifikasi setelah lolos reCAPTCHA.
const resendVerification = async (req, res) => {
  const input = v.validateEmailOnly(req.body);
  await verifyRecaptcha(input.recaptchaToken, req.ip);
  await authService.resendVerification(input);
  res.status(200).json({
    message: 'Jika email terdaftar dan belum terverifikasi, link verifikasi baru telah dikirim.',
  });
};

// Tangani proses login pengguna beserta verifikasi reCAPTCHA dan setel cookie HttpOnly.
const login = async (req, res) => {
  const input = v.validateLogin(req.body);
  await verifyRecaptcha(input.recaptchaToken, req.ip);
  const { maxAgeMs, ...result } = await authService.login(input);
  res.cookie('moka_access_token', result.accessToken, cookieOptions(maxAgeMs));
  res.status(200).json({ message: 'Login berhasil', ...result });
};

// Tangani permintaan lupa kata sandi dan kirim OTP tanpa membocorkan status email terdaftar.
const forgotPassword = async (req, res) => {
  const input = v.validateEmailOnly(req.body);
  await verifyRecaptcha(input.recaptchaToken, req.ip);
  try {
    await authService.forgotPassword(input);
  } catch (err) {
    if (err instanceof HttpError && err.status === 429) throw err;
    // Jangan bocorkan kegagalan internal yang bisa mengindikasikan email terdaftar.
    console.error('[forgot-password]', err.message);
  }
  const now = Date.now();
  res.status(200).json({
    message: 'Jika email terdaftar, kode OTP telah dikirim.',
    email: input.email,
    maskedEmail: maskEmail(input.email),
    expiresAt: new Date(now + env.otpExpiresMinutes * 60000).toISOString(),
    resendAvailableAt: new Date(now + env.otpResendCooldownSeconds * 1000).toISOString(),
    expiresInMinutes: env.otpExpiresMinutes,
    resendCooldownSeconds: env.otpResendCooldownSeconds,
  });
};

// Tangani validasi kode OTP 6 digit dan kembalikan resetToken sementara.
const verifyOtp = async (req, res) => {
  const input = v.validateVerifyOtp(req.body);
  const { resetToken } = await authService.verifyOtp(input);
  res.status(200).json({
    message: 'Kode OTP valid. Silakan atur kata sandi baru.',
    verified: true,
    resetToken,
  });
};

// Tangani pembaruan kata sandi baru menggunakan OTP atau resetToken yang valid.
const resetPassword = async (req, res) => {
  const input = v.validateResetPassword(req.body);
  await authService.resetPassword(input);
  res.status(200).json({ message: 'Kata sandi berhasil diperbarui. Silakan login dengan kata sandi baru.' });
};

// Kembalikan profil ringkas pengguna yang sedang login dari sesi aktif.
const me = async (req, res) => {
  const user = await authService.getMe(req.user.id);
  res.status(200).json({ user });
};

// Cabut sesi JWT aktif pengguna di server dan hapus cookie HttpOnly agar token tidak bisa dipakai ulang.
const logout = async (req, res) => {
  await authService.logout(req.user.sessionId);
  res.clearCookie('moka_access_token', cookieOptions());
  res.status(200).json({ message: 'Logout berhasil. Sesi telah dicabut.' });
};

// Endpoint uji RBAC khusus peran panitia (committee).
const committeeCheck = async (req, res) => {
  res.status(200).json({ message: 'Akses CMS Panitia diizinkan', user: req.user });
};

module.exports = {
  register,
  verifyEmail,
  resendVerification,
  login,
  forgotPassword,
  verifyOtp,
  resetPassword,
  me,
  logout,
  committeeCheck,
};
