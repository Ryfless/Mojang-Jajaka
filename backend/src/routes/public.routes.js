// Definisi rute publik sinkronisasi kebijakan waktu WIB, timeline, tema aktif, dan FAQ assistant.
// Memakai: {schedule,extra}.controller.js; dimount di: src/app.js, dibaca: src/config/swagger.js.
const { Router } = require('express');
const scheduleCtrl = require('../controllers/schedule.controller');
const extraCtrl = require('../controllers/extra.controller');

const router = Router();

/**
 * @openapi
 * /api/policy:
 *   get:
 *     tags: [Schedule, Timeline & Announcements]
 *     summary: Ambil kebijakan batas pendaftaran, jadwal rilis hasil, dan jam server WIB
 *     responses:
 *       200: { description: Kebijakan waktu aktif dan serverTimeWib }
 */
// Sediakan waktu server WIB & status buka/tutup pendaftaran untuk sinkronisasi frontend.
router.get('/policy', scheduleCtrl.getPublicPolicy);

/**
 * @openapi
 * /api/timeline:
 *   get:
 *     tags: [Schedule, Timeline & Announcements]
 *     summary: Ambil daftar timeline kegiatan pendaftaran yang dipublikasikan
 *     responses:
 *       200: { description: Daftar item timeline publik }
 */
// Sediakan daftar timeline kegiatan terpublikasi bagi peserta & halaman publik.
router.get('/timeline', scheduleCtrl.getPublicTimelines);

/**
 * @openapi
 * /api/settings/theme:
 *   get:
 *     tags: [Theme & Branding]
 *     summary: Ambil tema visual aktif, logo/cover, tahun periode, dan 4 preset warna
 *     responses:
 *       200: { description: Pengaturan tema publik }
 */
// Sediakan tema aktif & preset warna untuk halaman login, register, peserta, dan CMS.
router.get('/settings/theme', extraCtrl.getPublicTheme);

/**
 * @openapi
 * /api/faq:
 *   get:
 *     tags: [Assistant, ATS & Retention]
 *     summary: Ambil daftar FAQ resmi aktif, saran pertanyaan cepat, dan Contact Person panitia
 *     responses:
 *       200: { description: Daftar FAQ resmi dan Contact Person }
 */
// Sediakan basis pengetahuan FAQ resmi bagi widget MOKA Assistant.
router.get('/faq', extraCtrl.getPublicFaq);

/**
 * @openapi
 * /api/assistant/ask:
 *   post:
 *     tags: [Assistant, ATS & Retention]
 *     summary: Ajukan pertanyaan ke MOKA Assistant (pencocokan FAQ + guardrail status pribadi)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/AssistantAskRequest' }
 *     responses:
 *       200: { description: Jawaban FAQ atau pesan keterbatasan/pengalihan ke Contact Person }
 *       400: { $ref: '#/components/responses/BadRequest' }
 */
// Jawab pertanyaan berbasis FAQ dengan guardrail penolakan status kelulusan pribadi.
router.post('/assistant/ask', extraCtrl.askAssistant);

module.exports = router;
