// Entry point untuk cek koneksi DB dan menyalakan HTTP server.
// Memakai: src/config/env.js, src/app.js, dan src/config/db.js (dijalankan via package.json).
const env = require('./config/env');
const app = require('./app');
const adminApp = require('./admin-llm/adminApp');
const { pool } = require('./config/db');

// Uji koneksi PostgreSQL saat startup lalu jalankan server Express utama (+ dashboard LLM admin terpisah).
const start = async () => {
  try {
    await pool.query('SELECT 1');
    console.log('[db] Terhubung ke PostgreSQL');
  } catch (err) {
    console.error('[db] Gagal terhubung ke PostgreSQL:', err.message);
    process.exit(1);
  }

  const server = app.listen(env.port, () => {
    console.log(`[server] MOKA backend berjalan di ${env.appBaseUrl}`);
    console.log(`[server] Swagger UI: ${env.appBaseUrl}/api-docs`);
  });

  let adminServer = null;
  if (env.llmAdmin.enabled) {
    adminServer = adminApp.listen(env.llmAdmin.port, env.llmAdmin.host, () => {
      console.log(
        `[llm-admin] Dashboard konfigurasi LLM & RAG berjalan di http://${env.llmAdmin.host}:${env.llmAdmin.port}`,
      );
    });
  }

  // Tutup kedua HTTP server dan pool DB dengan rapi saat proses dihentikan.
  const closeServer = (srv) =>
    new Promise((resolve) => {
      if (!srv) return resolve();
      srv.close(() => resolve());
    });

  const shutdown = () => {
    Promise.all([closeServer(server), closeServer(adminServer)]).then(() =>
      pool.end().then(() => process.exit(0)),
    );
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

start();
