// Definisi rute /api/participant/* (khusus peran participant) dan anotasi OpenAPI/Swagger.
// Memakai: auth.middleware.js, upload.middleware.js, env.js, {application,document,participant}.controller.js; dimount di: src/app.js.
const { Router } = require('express');
const env = require('../config/env');
const { authenticate, requireParticipant } = require('../middlewares/auth.middleware');
const { parseSingleFileUpload } = require('../middlewares/upload.middleware');
const appCtrl = require('../controllers/application.controller');
const docCtrl = require('../controllers/document.controller');
const participantCtrl = require('../controllers/participant.controller');

const router = Router();
const uploadDoc = parseSingleFileUpload({ fieldName: 'file', maxBytes: env.maxDocumentSizeBytes });
const uploadAvatar = parseSingleFileUpload({ fieldName: 'file', maxBytes: env.maxAvatarSizeBytes });

// Seluruh endpoint /api/participant/* wajib login (401) dan wajib berperan participant (403).
router.use(authenticate, requireParticipant);

/**
 * @openapi
 * /api/participant/application:
 *   get:
 *     tags: [Participant / Pendaftaran]
 *     summary: Ambil data formulir pendaftaran milik peserta aktif beserta status penguncian
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Data pendaftaran, status deadline, dan ringkasan 5 dokumen wajib
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ApplicationResponse' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Ambil draft atau data pendaftaran terkunci milik peserta aktif.
router.get('/application', appCtrl.getApplication);

/**
 * @openapi
 * /api/participant/application:
 *   put:
 *     tags: [Participant / Pendaftaran]
 *     summary: Simpan atau perbarui draft formulir pendaftaran peserta (langkah 01)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/SaveApplicationRequest' }
 *     responses:
 *       200:
 *         description: Draft berhasil disimpan
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message: { type: string }
 *                 application: { $ref: '#/components/schemas/Application' }
 *                 heightAdvisory: { type: string, nullable: true }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { description: Bukan peserta, sudah terkirim (read-only), atau melewati batas pendaftaran }
 */
// Simpan bertahap draft formulir pendaftaran selama status masih draft dan belum melewati deadline.
router.put('/application', appCtrl.saveApplication);

/**
 * @openapi
 * /api/participant/application/submit:
 *   post:
 *     tags: [Participant / Pendaftaran]
 *     summary: Kirim dan kunci permanen pendaftaran (status draft -> pending, read-only)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/SubmitApplicationRequest' }
 *     responses:
 *       200:
 *         description: Pendaftaran berhasil dikirim dan dikunci
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message: { type: string }
 *                 application: { $ref: '#/components/schemas/Application' }
 *       400: { description: Data/checklist/5 dokumen wajib belum lengkap atau deklarasi belum dicentang }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { description: Bukan peserta atau batas akhir pendaftaran telah lewat }
 *       409: { description: Pendaftaran sudah dikirim sebelumnya }
 */
// Kirim akhir dan kunci permanen pendaftaran peserta.
router.post('/application/submit', appCtrl.submitApplication);

/**
 * @openapi
 * /api/participant/documents:
 *   get:
 *     tags: [Documents & Templates]
 *     summary: Ambil versi terbaru dokumen milik peserta aktif beserta signed URL sementara
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Daftar dokumen terbaru dan ringkasan kelengkapan 5 dokumen wajib
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Daftar seluruh dokumen terbaru milik peserta aktif.
router.get('/documents', docCtrl.listOwnDocuments);

/**
 * @openapi
 * /api/participant/documents/{kind}:
 *   post:
 *     tags: [Documents & Templates]
 *     summary: Unggah atau ganti berkas dokumen (5 slot wajib + 1 sertifikat opsional, maks. 5 MB)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: kind
 *         required: true
 *         schema:
 *           type: string
 *           enum: [portrait, fullBody, closeUp, identity, cv, certificate]
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [file]
 *             properties:
 *               file: { type: string, format: binary }
 *     responses:
 *       201:
 *         description: Dokumen berhasil diunggah ke private storage
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { description: Bukan peserta, sudah terkirim (read-only), atau melewati batas pendaftaran }
 *       413: { description: Ukuran berkas melebihi batas 5 MB }
 */
// Unggah dokumen peserta (versioning otomatis & audit log review_history).
router.post('/documents/:kind', uploadDoc, docCtrl.uploadDocument);

/**
 * @openapi
 * /api/participant/profile-photo:
 *   get:
 *     tags: [Documents & Templates]
 *     summary: Ambil foto profil kustom peserta dan URL fallback pas foto 4x6 resmi
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Data foto profil peserta }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Ambil foto profil kustom peserta (terpisah dari pas foto 4x6).
router.get('/profile-photo', docCtrl.getProfilePhoto);

/**
 * @openapi
 * /api/participant/profile-photo:
 *   post:
 *     tags: [Documents & Templates]
 *     summary: Unggah atau ganti foto profil peserta (JPG/PNG/WebP maks. 2 MB, terpisah dari pas foto 4x6)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [file]
 *             properties:
 *               file: { type: string, format: binary }
 *     responses:
 *       200: { description: Foto profil berhasil diperbarui }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       413: { description: Ukuran berkas melebihi batas 2 MB }
 */
// Unggah foto profil peserta tanpa mengubah dokumen pas foto 4x6 resmi.
router.post('/profile-photo', uploadAvatar, docCtrl.uploadProfilePhoto);

/**
 * @openapi
 * /api/participant/profile-photo:
 *   delete:
 *     tags: [Documents & Templates]
 *     summary: Reset foto profil kustom ke pas foto default (tidak menghapus pas foto 4x6 resmi)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Foto profil berhasil direset }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Reset foto profil kustom peserta tanpa menyentuh tabel documents.
router.delete('/profile-photo', docCtrl.deleteProfilePhoto);

/**
 * @openapi
 * /api/participant/workspace:
 *   get:
 *     tags: [Participant / Portal]
 *     summary: Ambil payload workspace lengkap peserta (terisolasi ketat sesuai owner aktif)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Workspace peserta beserta dokumen, riwayat, timeline, progres 5 berkas, dan settings
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ParticipantWorkspaceResponse' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Ambil workspace peserta dengan isolasi ketat owner_id == req.user.id.
router.get('/workspace', participantCtrl.getWorkspace);

/**
 * @openapi
 * /api/participant/selection-result:
 *   get:
 *     tags: [Participant / Portal]
 *     summary: Buka hasil seleksi administrasi (hanya setelah selectionReleaseAt) & info lanjutan peserta lolos
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Hasil seleksi peserta beserta status firstView dan info lanjutan jika lolos
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/SelectionResultResponse' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { description: Hasil seleksi belum dibuka atau bukan peserta }
 *       409: { description: Keputusan administrasi masih diproses panitia }
 */
// Ambil hasil seleksi dan catat penanda pembukaan pertama untuk hitung mundur 3-2-1.
router.get('/selection-result', participantCtrl.getSelectionResult);

module.exports = router;
