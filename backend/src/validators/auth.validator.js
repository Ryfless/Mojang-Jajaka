// Validasi dan normalisasi seluruh input request autentikasi.
// Memakai: src/utils/httpError.js; dipakai oleh: src/controllers/auth.controller.js.
const HttpError = require('../utils/httpError');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PASSWORD_MIN = 8;

// Pastikan nilai bertipe string agar aman diproses lebih lanjut.
const str = (v) => (typeof v === 'string' ? v : '');
// Rapikan spasi dan ubah email menjadi huruf kecil untuk konsistensi DB.
const normalizeEmail = (v) => str(v).trim().toLowerCase();

// Lempar HttpError 400 jika objek errors memiliki minimal satu field bermasalah.
const throwIfErrors = (errors) => {
  if (Object.keys(errors).length) throw new HttpError(400, 'Validasi gagal', errors);
};

// Validasi keberadaan, panjang maksimal, dan format dasar alamat email.
const checkEmail = (email, errors) => {
  if (!email) errors.email = 'Email wajib diisi';
  else if (email.length > 254 || !EMAIL_REGEX.test(email)) errors.email = 'Format email tidak valid';
};

/** Minimal 8 karakter, mengandung huruf besar, huruf kecil, dan angka. */
const checkPassword = (field, password, confirm, errors) => {
  if (!password) errors[field] = 'Kata sandi wajib diisi';
  else if (password.length < PASSWORD_MIN) errors[field] = `Kata sandi minimal ${PASSWORD_MIN} karakter`;
  else if (password.length > 72) errors[field] = 'Kata sandi maksimal 72 karakter';
  else if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password))
    errors[field] = 'Kata sandi harus mengandung huruf besar, huruf kecil, dan angka';

  if (!confirm) errors.confirmPassword = 'Konfirmasi kata sandi wajib diisi';
  else if (password !== confirm) errors.confirmPassword = 'Konfirmasi kata sandi tidak cocok';
};

// Validasi input body pendaftaran (nama, email, password, konfirmasi, dan token reCAPTCHA).
const validateRegister = (body = {}) => {
  const name = str(body.name).trim().replace(/\s+/g, ' ');
  const email = normalizeEmail(body.email);
  const password = str(body.password);
  const confirmPassword = str(body.confirmPassword);
  const errors = {};

  if (!name) errors.name = 'Nama wajib diisi';
  else if (name.length < 3 || name.length > 150) errors.name = 'Nama harus 3-150 karakter';
  checkEmail(email, errors);
  checkPassword('password', password, confirmPassword, errors);
  throwIfErrors(errors);

  return { name, email, password, recaptchaToken: body.recaptchaToken };
};

// Validasi input body yang hanya membutuhkan email dan token reCAPTCHA.
const validateEmailOnly = (body = {}) => {
  const email = normalizeEmail(body.email);
  const errors = {};
  checkEmail(email, errors);
  throwIfErrors(errors);
  return { email, recaptchaToken: body.recaptchaToken };
};

// Validasi input body login (email, password tidak kosong, dan token reCAPTCHA).
const validateLogin = (body = {}) => {
  const email = normalizeEmail(body.email);
  const password = str(body.password);
  const errors = {};
  checkEmail(email, errors);
  if (!password) errors.password = 'Kata sandi wajib diisi';
  throwIfErrors(errors);
  return { email, password, recaptchaToken: body.recaptchaToken };
};

// Validasi bahwa kode OTP terisi dan tepat 6 digit angka.
const checkOtp = (otp, errors) => {
  if (!otp) errors.otp = 'Kode OTP wajib diisi';
  else if (!/^\d{6}$/.test(otp)) errors.otp = 'Kode OTP harus 6 digit angka';
};

// Validasi input body untuk pengecekan OTP reset kata sandi.
const validateVerifyOtp = (body = {}) => {
  const email = normalizeEmail(body.email);
  const otp = str(body.otp).trim();
  const errors = {};
  checkEmail(email, errors);
  checkOtp(otp, errors);
  throwIfErrors(errors);
  return { email, otp };
};

// Validasi input body untuk simpan kata sandi baru memakai OTP atau resetToken.
const validateResetPassword = (body = {}) => {
  const email = normalizeEmail(body.email);
  const otp = str(body.otp).trim();
  const resetToken = str(body.resetToken).trim();
  const newPassword = str(body.newPassword || body.password);
  const confirmPassword = str(body.confirmPassword);
  const errors = {};
  checkEmail(email, errors);

  if (!otp && !resetToken) {
    errors.otp = 'Kode OTP atau resetToken wajib diisi';
  } else if (otp) {
    checkOtp(otp, errors);
  } else if (resetToken.length < 16 || resetToken.length > 128) {
    errors.resetToken = 'Format resetToken tidak valid';
  }

  checkPassword('newPassword', newPassword, confirmPassword, errors);
  throwIfErrors(errors);
  return { email, otp: otp || null, resetToken: resetToken || null, newPassword };
};

// Validasi format token verifikasi email 64 karakter hex dari parameter query URL.
const validateVerifyEmailToken = (query = {}) => {
  const token = str(query.token).trim();
  if (!/^[a-f0-9]{64}$/i.test(token)) {
    throw new HttpError(400, 'Link verifikasi tidak valid atau sudah kedaluwarsa');
  }
  return { token };
};

module.exports = {
  validateRegister,
  validateEmailOnly,
  validateLogin,
  validateVerifyOtp,
  validateResetPassword,
  validateVerifyEmailToken,
};
