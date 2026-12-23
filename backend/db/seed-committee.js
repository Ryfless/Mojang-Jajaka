// Script seed idempotent untuk membuat akun awal Panitia/Admin (role 'committee').
// Memakai: bcrypt, crypto, src/config/db.js; dijalankan via `npm run seed:committee`.
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { pool } = require('../src/config/db');

// Baca konfigurasi akun panitia dari env atau gunakan nilai default lokal.
const COMMITTEE_EMAIL = (process.env.SEED_COMMITTEE_EMAIL || 'panitia@moka.local').trim().toLowerCase();
const COMMITTEE_PASSWORD = process.env.SEED_COMMITTEE_PASSWORD || 'PanitiaMoka2026!';
const COMMITTEE_NAME = (process.env.SEED_COMMITTEE_NAME || 'Panitia MOKA Kabupaten Bogor').trim();
const BCRYPT_ROUNDS = 12;

// Sisipkan akun panitia jika email belum terdaftar, tanpa menimpa akun existing.
const seedCommittee = async () => {
  const passwordHash = await bcrypt.hash(COMMITTEE_PASSWORD, BCRYPT_ROUNDS);
  const { rowCount } = await pool.query(
    `INSERT INTO users (id, name, email, password_hash, role, email_verified_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'committee', NOW(), NOW(), NOW())
     ON CONFLICT (email) DO NOTHING`,
    [crypto.randomUUID(), COMMITTEE_NAME, COMMITTEE_EMAIL, passwordHash],
  );

  if (rowCount > 0) {
    console.log(`[seed] Akun panitia dibuat: ${COMMITTEE_EMAIL}`);
  } else {
    console.log(`[seed] Akun panitia sudah terdaftar: ${COMMITTEE_EMAIL}`);
  }
};

seedCommittee()
  .catch((err) => {
    console.error('[seed] Gagal membuat akun panitia:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
