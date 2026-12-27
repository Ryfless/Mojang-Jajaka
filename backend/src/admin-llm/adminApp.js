// Aplikasi Express terpisah untuk dashboard khusus konfigurasi LLM & RAG chatbot (port default 4001).
const path = require('path');
const express = require('express');
const adminLlmRoutes = require('./adminLlm.routes');

const adminApp = express();

adminApp.disable('x-powered-by');
adminApp.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

adminApp.use(express.json({ limit: '2mb' }));

// Endpoint API admin.
adminApp.use('/admin-api', adminLlmRoutes);

// Health check cepat untuk port admin.
adminApp.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'moka-llm-admin' });
});

// Sajikan aset antarmuka dashboard statis.
adminApp.use(express.static(path.join(__dirname, 'public')));

// Handler 404 (kompatibel Express 5 tanpa wildcard '*').
adminApp.use((req, res) => {
  if (req.path.startsWith('/admin-api')) {
    return res.status(404).json({ success: false, message: 'Endpoint admin LLM tidak ditemukan.' });
  }
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Error handler JSON konsisten.
// eslint-disable-next-line no-unused-vars
adminApp.use((err, req, res, next) => {
  const status = Number(err.statusCode || err.status) || 500;
  if (status >= 500) {
    console.error('[llm-admin]', err.message);
  }
  return res.status(status).json({
    success: false,
    message: err.message || 'Terjadi kesalahan internal pada dashboard LLM.',
  });
});

module.exports = adminApp;
