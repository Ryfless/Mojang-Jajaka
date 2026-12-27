// Mengelola connection pool PostgreSQL dan helper transaksi.
// Memakai: src/config/env.js; dipakai oleh: src/server.js dan src/services/auth.service.js.
const { Pool } = require('pg');
const env = require('./env');

// Inisialisasi pool koneksi ke database PostgreSQL/Supabase.
const pool = new Pool({
  connectionString: env.databaseUrl,
  ssl: env.databaseSsl ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30000,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected pool error:', err.message);
});

// Jalankan satu query SQL langsung melalui pool.
const query = (text, params) => pool.query(text, params);

/** Jalankan beberapa query dalam satu transaksi. */
const withTransaction = async (fn) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

module.exports = { pool, query, withTransaction };
