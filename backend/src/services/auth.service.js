// Logika bisnis inti User Management (DB, bcrypt, JWT, token/OTP, email); dipanggil oleh: src/controllers/auth.controller.js.
// Memakai: src/config/{env,db}.js, src/utils/{httpError,crypto,mailer}.js, serta tabel di db/schema.sql.
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const env = require('../config/env');
const db = require('../config/db');
const HttpError = require('../utils/httpError');
const { generateToken, sha256, generateOtp, hashOtp, safeEqual } = require('../utils/crypto');
const { sendVerificationEmail, sendOtpEmail } = require('../utils/mailer');

const BCRYPT_ROUNDS = 12;
const INVALID_CREDENTIALS = 'Email atau kata sandi salah';
const INVALID_OTP = 'Kode OTP tidak valid atau sudah kedaluwarsa';
// Hash dummy agar waktu respons login tetap konsisten walau email tidak terdaftar.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', BCRYPT_ROUNDS);

// Ringkas data user untuk respons API tanpa field sensitif seperti password_hash.
const toPublicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

// Cari satu baris user berdasarkan email (bisa memakai client transaksi atau pool default).
const findUserByEmail = async (email, client = db) => {
  const { rows } = await client.query('SELECT * FROM users WHERE email = $1 LIMIT 1', [email]);
  return rows[0] || null;
};

// Ubah format durasi JWT (mis. '1d', '12h', '30m', '3600s') menjadi milidetik.
const parseDurationMs = (value, fallbackMs) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value * 1000;
  const match = /^(\d+)\s*([smhd]?)$/i.exec(String(value || '').trim());
  if (!match) return fallbackMs;
  const amount = Number.parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  const factor = { s: 1000, m: 60000, h: 3600000, d: 86400000, '': 1000 }[unit];
  return amount * factor;
};

// Tolak registrasi baru jika registration_deadline pada tabel settings sudah lewat (abaikan jika tabel belum ada).
const checkRegistrationOpen = async () => {
  let rows;
  try {
    ({ rows } = await db.query('SELECT registration_deadline FROM settings LIMIT 1'));
  } catch (err) {
    if (err.code === '42P01') return;
    throw err;
  }
  const deadline = rows[0]?.registration_deadline;
  if (deadline && Date.parse(deadline) <= Date.now()) {
    throw new HttpError(403, 'Batas akhir pendaftaran telah berakhir. Pendaftaran peserta baru sudah ditutup.');
  }
};

/** Batalkan token lama, buat token baru, lalu kirim direct link verifikasi. */
const issueVerificationLink = async (user) => {
  const tokenId = crypto.randomUUID();
  const rawToken = generateToken(32);
  await db.withTransaction(async (client) => {
    await client.query(
      'UPDATE email_verification_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
      [user.id],
    );
    await client.query(
      `INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, $3, NOW() + make_interval(mins => $4), NOW())`,
      [tokenId, user.id, sha256(rawToken), env.emailVerificationExpiresMinutes],
    );
  });

  const link = `${env.appBaseUrl}/api/auth/verify-email?token=${rawToken}`;
  await sendVerificationEmail({
    to: user.email,
    name: user.name,
    link,
    expiresMinutes: env.emailVerificationExpiresMinutes,
    idempotencyKey: `verify-email/${tokenId}`,
  });
};

// Daftarkan user baru dengan password ter-hash lalu kirim link verifikasi ke email.
const register = async ({ name, email, password }) => {
  await checkRegistrationOpen();
  if (await findUserByEmail(email)) {
    throw new HttpError(409, 'Email sudah terdaftar', { email: 'Email sudah terdaftar' });
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  let user;
  try {
    const { rows } = await db.query(
      `INSERT INTO users (id, name, email, password_hash, role, email_verified_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'participant', NULL, NOW(), NOW())
       RETURNING id, name, email, role`,
      [crypto.randomUUID(), name, email, passwordHash],
    );
    user = rows[0];
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'Email sudah terdaftar', { email: 'Email sudah terdaftar' });
    throw err;
  }

  try {
    await issueVerificationLink(user);
  } catch (err) {
    console.error('[register] Gagal mengirim email verifikasi:', err.message);
    return { user, emailSent: false };
  }
  return { user, emailSent: true };
};

// Verifikasi email menggunakan token mentah sekali pakai dan aktifkan akun user.
const verifyEmail = async ({ token }) => {
  return db.withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT id, user_id FROM email_verification_tokens
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       FOR UPDATE`,
      [sha256(token)],
    );
    const record = rows[0];
    if (!record) throw new HttpError(400, 'Link verifikasi tidak valid, sudah digunakan, atau sudah kedaluwarsa');

    await client.query('UPDATE email_verification_tokens SET used_at = NOW() WHERE id = $1', [record.id]);
    const { rows: users } = await client.query(
      `UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW()), updated_at = NOW()
       WHERE id = $1 RETURNING id, name, email, role`,
      [record.user_id],
    );
    return users[0];
  });
};

// Kirim ulang link verifikasi jika akun terdaftar dan email belum terverifikasi.
const resendVerification = async ({ email }) => {
  const user = await findUserByEmail(email);
  // Respons generik untuk mencegah email enumeration; hanya kirim bila akun ada & belum terverifikasi.
  if (user && !user.email_verified_at) {
    await issueVerificationLink(user);
  }
};

// Cocokkan kredensial, pastikan email sudah terverifikasi, lalu terbitkan JWT.
const login = async ({ email, password }) => {
  const user = await findUserByEmail(email);
  const valid = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !valid) throw new HttpError(401, INVALID_CREDENTIALS);

  if (!user.email_verified_at) {
    throw new HttpError(
      403,
      'Email belum diverifikasi. Silakan klik link verifikasi yang telah dikirim ke email Anda terlebih dahulu.',
    );
  }

  const publicUser = toPublicUser(user);
  const sessionId = crypto.randomUUID();
  const maxAgeMs = parseDurationMs(env.jwtExpiresIn, 86400000);
  const expiresAt = new Date(Date.now() + maxAgeMs);
  await db.query(
    `INSERT INTO user_sessions (id, user_id, role, last_activity_at, expires_at, created_at)
     VALUES ($1, $2, $3, NOW(), $4, NOW())`,
    [sessionId, user.id, user.role, expiresAt],
  );

  const accessToken = jwt.sign(
    { sub: user.id, jti: sessionId, email: user.email, role: user.role },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn },
  );
  return { accessToken, tokenType: 'Bearer', expiresIn: env.jwtExpiresIn, maxAgeMs, user: publicUser };
};

// Cabut sesi aktif di tabel user_sessions saat pengguna logout.
const logout = async (sessionId) => {
  await db.query('UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, NOW()) WHERE id = $1', [sessionId]);
};

// Ambil data profil akun aktif dari database tanpa field sensitif.
const getMe = async (userId) => {
  const { rows } = await db.query(
    'SELECT id, name, email, role, email_verified_at FROM users WHERE id = $1 LIMIT 1',
    [userId],
  );
  const user = rows[0];
  if (!user) throw new HttpError(404, 'Akun pengguna tidak ditemukan.');
  return { ...toPublicUser(user), emailVerifiedAt: user.email_verified_at };
};

// Buat OTP 6 digit baru (dengan cek masa blokir & jeda resend) lalu kirim ke email user terverifikasi.
const forgotPassword = async ({ email }) => {
  const user = await findUserByEmail(email);
  if (!user || !user.email_verified_at) return; // respons tetap generik

  const { rows: latestRows } = await db.query(
    `SELECT created_at, used_at, locked_until FROM password_reset_otps
     WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [user.id],
  );
  const latest = latestRows[0];
  if (latest) {
    if (latest.locked_until && new Date(latest.locked_until) > new Date()) {
      throw new HttpError(429, 'Terlalu banyak percobaan OTP gagal. Silakan coba lagi setelah masa blokir berakhir.');
    }
    const elapsedMs = Date.now() - Date.parse(latest.created_at);
    const cooldownMs = env.otpResendCooldownSeconds * 1000;
    if (!latest.used_at && elapsedMs < cooldownMs) {
      const remainingSec = Math.ceil((cooldownMs - elapsedMs) / 1000);
      throw new HttpError(429, `Tunggu ${remainingSec} detik sebelum mengirim ulang kode OTP.`);
    }
  }

  const otpId = crypto.randomUUID();
  const otp = generateOtp();
  await db.withTransaction(async (client) => {
    await client.query('UPDATE password_reset_otps SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [
      user.id,
    ]);
    await client.query(
      `INSERT INTO password_reset_otps (id, user_id, otp_hash, attempts, expires_at, created_at)
       VALUES ($1, $2, $3, 0, NOW() + make_interval(mins => $4), NOW())`,
      [otpId, user.id, hashOtp(otp), env.otpExpiresMinutes],
    );
  });

  await sendOtpEmail({
    to: user.email,
    name: user.name,
    otp,
    expiresMinutes: env.otpExpiresMinutes,
    idempotencyKey: `reset-otp/${otpId}`,
  });
};

/** Ambil OTP aktif terbaru milik user (terkunci FOR UPDATE di dalam transaksi). */
const getActiveOtp = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT * FROM password_reset_otps
     WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()
     ORDER BY created_at DESC LIMIT 1
     FOR UPDATE`,
    [userId],
  );
  return rows[0] || null;
};

/**
 * Cocokkan OTP. Jika salah, naikkan attempts (dan kunci OTP bila melewati batas).
 * Mengembalikan record OTP jika cocok, atau melempar HttpError.
 */
const matchOtp = async (client, userId, otp) => {
  const record = await getActiveOtp(client, userId);
  if (!record) return { error: new HttpError(400, INVALID_OTP) };

  if (record.locked_until && new Date(record.locked_until) > new Date()) {
    return {
      error: new HttpError(
        429,
        'Percobaan OTP diblokir sementara karena terlalu banyak percobaan gagal. Silakan coba lagi nanti.',
      ),
    };
  }

  if (record.attempts >= env.otpMaxAttempts) {
    return {
      error: new HttpError(
        429,
        `Percobaan OTP melebihi batas. Akun OTP diblokir selama ${env.otpLockMinutes} menit.`,
      ),
    };
  }

  if (!safeEqual(hashOtp(otp), record.otp_hash)) {
    const attempts = record.attempts + 1;
    if (attempts >= env.otpMaxAttempts) {
      await client.query(
        `UPDATE password_reset_otps
         SET attempts = $1, locked_until = NOW() + make_interval(mins => $2)
         WHERE id = $3`,
        [attempts, env.otpLockMinutes, record.id],
      );
      return {
        error: new HttpError(
          429,
          `Percobaan OTP melebihi batas. Akun OTP diblokir selama ${env.otpLockMinutes} menit.`,
        ),
      };
    }

    await client.query('UPDATE password_reset_otps SET attempts = $1 WHERE id = $2', [attempts, record.id]);
    const remaining = Math.max(env.otpMaxAttempts - attempts, 0);
    return { error: new HttpError(400, `${INVALID_OTP}. Sisa percobaan: ${remaining}`) };
  }

  return { record };
};

// Verifikasi OTP pengguna, simpan hash resetToken sementara, lalu kembalikan resetToken mentah.
// Transaksi harus COMMIT walau OTP salah agar increment attempts tersimpan, error dilempar setelah transaksi.
const verifyOtp = async ({ email, otp }) => {
  const user = await findUserByEmail(email);
  if (!user) throw new HttpError(400, INVALID_OTP);

  const rawResetToken = generateToken(32);
  const result = await db.withTransaction(async (client) => {
    const { record, error } = await matchOtp(client, user.id, otp);
    if (error) return { error };
    await client.query(
      `UPDATE password_reset_otps
       SET verified_at = COALESCE(verified_at, NOW()), reset_token_hash = $1
       WHERE id = $2`,
      [sha256(rawResetToken), record.id],
    );
    return { resetToken: rawResetToken };
  });
  if (result.error) throw result.error;
  return { resetToken: result.resetToken };
};

// Perbarui password user memakai OTP atau resetToken yang terverifikasi, lalu cabut seluruh sesi lama.
const resetPassword = async ({ email, otp, resetToken, newPassword }) => {
  const user = await findUserByEmail(email);
  if (!user) throw new HttpError(400, INVALID_OTP);

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  const result = await db.withTransaction(async (client) => {
    if (resetToken) {
      const record = await getActiveOtp(client, user.id);
      if (
        !record ||
        !record.verified_at ||
        !record.reset_token_hash ||
        !safeEqual(sha256(resetToken), record.reset_token_hash)
      ) {
        return { error: new HttpError(400, 'Token reset kata sandi tidak valid atau sudah kedaluwarsa.') };
      }
    } else {
      const { record, error } = await matchOtp(client, user.id, otp);
      if (error) return { error };
      if (!record.verified_at) {
        return { error: new HttpError(400, 'Kode OTP belum diverifikasi. Silakan verifikasi OTP terlebih dahulu.') };
      }
    }

    await client.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
      passwordHash,
      user.id,
    ]);
    await client.query('UPDATE password_reset_otps SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [
      user.id,
    ]);
    await client.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
      user.id,
    ]);
    return {};
  });
  if (result.error) throw result.error;
};

module.exports = {
  register,
  verifyEmail,
  resendVerification,
  login,
  logout,
  getMe,
  forgotPassword,
  verifyOtp,
  resetPassword,
};
