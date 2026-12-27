// Definisi rute publik/terproteksi untuk template resmi dan akses berkas via signed URL.
// Memakai: auth.middleware.js, document.controller.js; dimount di: src/app.js, dibaca: src/config/swagger.js.
const { Router } = require('express');
const { authenticate } = require('../middlewares/auth.middleware');
const docCtrl = require('../controllers/document.controller');

const router = Router();

/**
 * @openapi
 * /api/templates:
 *   get:
 *     tags: [Documents & Templates]
 *     summary: Ambil daftar 3 template unduhan resmi (Surat Izin, Formulir, Template CV)
 *     responses:
 *       200:
 *         description: Daftar template unduhan resmi
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 templates:
 *                   type: array
 *                   items: { $ref: '#/components/schemas/TemplateItem' }
 */
// Sediakan daftar 3 template PDF resmi untuk diunduh peserta.
router.get('/templates', docCtrl.getTemplates);

/**
 * @openapi
 * /api/documents/signed-download:
 *   get:
 *     tags: [Documents & Templates]
 *     summary: Unduh berkas dari private local storage menggunakan token HMAC sementara
 *     parameters:
 *       - in: query
 *         name: token
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Konten berkas privat }
 *       403: { description: Token tidak valid atau telah kedaluwarsa }
 *       404: { description: Berkas tidak ditemukan }
 */
// Daftarkan sebelum /:id/signed-url agar path literal tidak tertukar sebagai parameter :id.
router.get('/documents/signed-download', docCtrl.downloadSignedLocal);

/**
 * @openapi
 * /api/documents/{id}/signed-url:
 *   get:
 *     tags: [Documents & Templates]
 *     summary: Minta signed URL akses sementara (<= 5 menit) untuk dokumen privat
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Signed URL sementara berhasil dibuat
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/SignedUrlResponse' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { description: Dokumen tidak ditemukan }
 */
// Verifikasi kepemilikan atau peran panitia lalu kembalikan signed URL <= 5 menit.
router.get('/documents/:id/signed-url', authenticate, docCtrl.getSignedUrl);

module.exports = router;
