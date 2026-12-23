// Definisi rute /api/committee/* (khusus peran committee) dan anotasi OpenAPI/Swagger.
// Memakai: auth.middleware.js, upload.middleware.js, {committee,schedule,extra}.controller.js; dimount di: src/app.js.
const { Router } = require('express');
const { authenticate, requireCommittee } = require('../middlewares/auth.middleware');
const { parseSingleFileUpload } = require('../middlewares/upload.middleware');
const ctrl = require('../controllers/committee.controller');
const scheduleCtrl = require('../controllers/schedule.controller');
const extraCtrl = require('../controllers/extra.controller');

const uploadBranding = parseSingleFileUpload({ fieldName: 'file', maxBytes: 2 * 1024 * 1024, allowSvg: true });

const router = Router();

// Seluruh endpoint CMS Panitia wajib login (401) dan wajib berperan committee (403).
router.use(authenticate, requireCommittee);

/**
 * @openapi
 * /api/committee/workspace:
 *   get:
 *     tags: [Committee / CMS Panitia]
 *     summary: Ambil seluruh data workspace CMS Panitia
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Payload workspace panitia (aplikasi, dokumen, riwayat, jadwal, settings) }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Ambil seluruh data workspace CMS Panitia.
router.get('/workspace', ctrl.getWorkspace);

/**
 * @openapi
 * /api/committee/dashboard:
 *   get:
 *     tags: [Committee / CMS Panitia]
 *     summary: Ringkasan Dashboard Panitia (Jadwal Aktif, 4 metrik, distribusi, antrean pending, aktivitas)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Data ringkasan dashboard panitia
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/CommitteeDashboardResponse' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Ambil statistik ringkas & antrean pemeriksaan pending untuk Dashboard Panitia.
router.get('/dashboard', ctrl.getDashboard);

/**
 * @openapi
 * /api/committee/participants:
 *   get:
 *     tags: [Committee / CMS Panitia]
 *     summary: Direktori peserta dengan filter kategori, kelompok, status, review, pencarian, & paginasi
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: group
 *         schema: { type: string, enum: [all, accepted], default: all }
 *       - in: query
 *         name: category
 *         schema: { type: string, enum: [Mojang, Jajaka] }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [draft, pending, accepted, rejected] }
 *       - in: query
 *         name: review
 *         schema: { type: string, enum: [reviewed, unreviewed] }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 10 }
 *     responses:
 *       200: { description: Daftar peserta terfilter beserta metadata paginasi }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Ambil direktori peserta terfilter dan terpaginasi.
router.get('/participants', ctrl.listParticipants);

/**
 * @openapi
 * /api/committee/participants/{id}:
 *   get:
 *     tags: [Committee / CMS Panitia]
 *     summary: Ambil detail lengkap satu peserta beserta signed URL dokumen dan riwayat pemeriksaan
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Detail peserta }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { description: Pendaftaran tidak ditemukan }
 */
// Ambil detail lengkap satu pendaftaran peserta.
router.get('/participants/:id', ctrl.getParticipantDetail);

/**
 * @openapi
 * /api/committee/documents/{id}/review:
 *   patch:
 *     tags: [Committee / CMS Panitia]
 *     summary: Tinjau dokumen 1-klik (tandai 'received' & catat ke review_history tanpa duplikasi)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ReviewDocumentRequest' }
 *     responses:
 *       200: { description: Dokumen berhasil ditinjau }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { description: Dokumen tidak ditemukan }
 */
// Tandai dokumen sudah diperiksa secara idempotent.
router.patch('/documents/:id/review', ctrl.reviewDocument);

/**
 * @openapi
 * /api/committee/documents/{id}/physical-verify:
 *   patch:
 *     tags: [Committee / CMS Panitia]
 *     summary: Catat penerimaan dan verifikasi dokumen fisik peserta
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/PhysicalVerifyRequest' }
 *     responses:
 *       200: { description: Status verifikasi dokumen fisik tersimpan }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { description: Dokumen tidak ditemukan }
 */
// Catat verifikasi berkas fisik kapan saja tanpa batasan jadwal agenda.
router.patch('/documents/:id/physical-verify', ctrl.verifyPhysicalDocument);

/**
 * @openapi
 * /api/committee/applications/{id}/decision:
 *   patch:
 *     tags: [Committee / CMS Panitia]
 *     summary: Tetapkan keputusan administrasi final (accepted/rejected, tanpa opsi revisi)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/DecisionRequest' }
 *     responses:
 *       200: { description: Keputusan administrasi tersimpan & tercatat di review_history }
 *       400: { description: Syarat keputusan belum terpenuhi (5 berkas wajib / konfirmasi / alasan penolakan) }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { description: Pendaftaran tidak ditemukan }
 */
// Tetapkan keputusan final administrasi (Lolos / Tidak lolos).
router.patch('/applications/:id/decision', ctrl.decideApplication);

/**
 * @openapi
 * /api/committee/settings/schedule:
 *   put:
 *     tags: [Schedule, Timeline & Announcements]
 *     summary: Atur batas akhir pendaftaran, waktu pembukaan hasil (WIB), tautan WA, dan info panitia
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ScheduleSettingsRequest' }
 *     responses:
 *       200: { description: Pengaturan jadwal berhasil disimpan }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Perbarui batas waktu pendaftaran & rilis hasil seleksi (WIB) oleh panitia.
router.put('/settings/schedule', scheduleCtrl.updateScheduleSettings);

/**
 * @openapi
 * /api/committee/interviews:
 *   get:
 *     tags: [Schedule, Timeline & Announcements]
 *     summary: Ambil seluruh jadwal interview (draft, published, cancelled)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Daftar seluruh jadwal interview }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Daftar seluruh jadwal interview di CMS Panitia.
router.get('/interviews', scheduleCtrl.listInterviews);

/**
 * @openapi
 * /api/committee/interviews:
 *   post:
 *     tags: [Schedule, Timeline & Announcements]
 *     summary: Buat jadwal interview umum baru
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/InterviewRequest' }
 *     responses:
 *       201: { description: Jadwal interview dibuat }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Buat jadwal interview baru.
router.post('/interviews', scheduleCtrl.createInterview);

/**
 * @openapi
 * /api/committee/interviews/{id}:
 *   put:
 *     tags: [Schedule, Timeline & Announcements]
 *     summary: Ubah, publikasikan, atau batalkan jadwal interview
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/InterviewRequest' }
 *     responses:
 *       200: { description: Jadwal interview diperbarui }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { description: Jadwal interview tidak ditemukan }
 */
// Perbarui status atau detail jadwal interview.
router.put('/interviews/:id', scheduleCtrl.updateInterview);

/**
 * @openapi
 * /api/committee/timeline:
 *   get:
 *     tags: [Schedule, Timeline & Announcements]
 *     summary: Ambil seluruh item timeline (termasuk draft) untuk CMS Panitia
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Daftar seluruh item timeline }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Ambil seluruh timeline pendaftaran untuk pengelolaan panitia.
router.get('/timeline', scheduleCtrl.listCommitteeTimelines);

/**
 * @openapi
 * /api/committee/timeline:
 *   post:
 *     tags: [Schedule, Timeline & Announcements]
 *     summary: Tambah item timeline kegiatan baru
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/TimelineRequest' }
 *     responses:
 *       201: { description: Item timeline ditambahkan }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Tambah item timeline baru.
router.post('/timeline', scheduleCtrl.createTimeline);

/**
 * @openapi
 * /api/committee/timeline/{id}:
 *   put:
 *     tags: [Schedule, Timeline & Announcements]
 *     summary: Perbarui item timeline kegiatan
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/TimelineRequest' }
 *     responses:
 *       200: { description: Item timeline diperbarui }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { description: Item timeline tidak ditemukan }
 */
// Perbarui item timeline berdasarkan ID.
router.put('/timeline/:id', scheduleCtrl.updateTimeline);

/**
 * @openapi
 * /api/committee/timeline/{id}:
 *   delete:
 *     tags: [Schedule, Timeline & Announcements]
 *     summary: Hapus item timeline kegiatan
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Item timeline dihapus }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { description: Item timeline tidak ditemukan }
 */
// Hapus item timeline berdasarkan ID.
router.delete('/timeline/:id', scheduleCtrl.deleteTimeline);

/**
 * @openapi
 * /api/committee/announcements/publish:
 *   post:
 *     tags: [Schedule, Timeline & Announcements]
 *     summary: Publikasikan pengumuman dan kirim notifikasi email otomatis (tanpa WhatsApp API)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/PublishAnnouncementRequest' }
 *     responses:
 *       200: { description: Ringkasan publikasi & jumlah email terkirim/gagal }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Publikasikan pengumuman dan kirim email notifikasi ke peserta terkait.
router.post('/announcements/publish', scheduleCtrl.publishAnnouncement);

/**
 * @openapi
 * /api/committee/reports:
 *   get:
 *     tags: [Reports & Analytics]
 *     summary: Laporan & statistik real-time 40 kecamatan Kab. Bogor, usia 17–24, & 7 pendidikan
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [all, draft, pending, accepted, rejected], default: all }
 *     responses:
 *       200: { description: Ringkasan analitik siap pakai untuk grafik & ekspor Excel/PDF }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Sediakan agregasi laporan statistik real-time dengan filter status global.
router.get('/reports', extraCtrl.getReport);

/**
 * @openapi
 * /api/committee/settings/theme:
 *   put:
 *     tags: [Theme & Branding]
 *     summary: Perbarui palet warna tema (preset/5 hex), tahun periode, dan catatan pendaftaran
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ThemeUpdateRequest' }
 *     responses:
 *       200: { description: Pengaturan tema tersimpan }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Perbarui pengaturan tema dinamis oleh panitia.
router.put('/settings/theme', extraCtrl.updateTheme);

/**
 * @openapi
 * /api/committee/settings/branding/{kind}:
 *   post:
 *     tags: [Theme & Branding]
 *     summary: Unggah logo (PNG/JPG/WebP/SVG <= 150 KB) atau gambar cover (JPG/PNG/WebP)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: kind
 *         required: true
 *         schema: { type: string, enum: [logo, cover] }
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
 *       200: { description: Aset branding berhasil diperbarui }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       413: { description: Ukuran berkas melebihi batas }
 */
// Unggah logo atau cover dinamis dengan sanitasi SVG aman.
router.post('/settings/branding/:kind', uploadBranding, extraCtrl.uploadBranding);

/**
 * @openapi
 * /api/committee/settings/theme/reset:
 *   post:
 *     tags: [Theme & Branding]
 *     summary: Pulihkan seluruh tema, logo, cover, dan catatan periode ke nilai bawaan
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Tema dipulihkan ke default Burgundy Sunda }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Reset tema & identitas visual ke bawaan.
router.post('/settings/theme/reset', extraCtrl.resetTheme);

/**
 * @openapi
 * /api/committee/participants/{id}/ats-summary:
 *   get:
 *     tags: [Assistant, ATS & Retention]
 *     summary: Ambil ringkasan personal ATS read-only (tanpa skor/ranking otomatis) khusus panitia
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Ringkasan ATS read-only beserta label disclaimer }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { description: Pendaftaran tidak ditemukan }
 */
// Ambil ringkasan personal ATS read-only khusus panitia.
router.get('/participants/:id/ats-summary', extraCtrl.getAtsSummary);

/**
 * @openapi
 * /api/committee/participants/{id}/ats-summary/generate:
 *   post:
 *     tags: [Assistant, ATS & Retention]
 *     summary: Buat ulang ringkasan ATS (Gemini AI bila GEMINI_API_KEY aktif, atau fallback biodata)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Ringkasan ATS berhasil diperbarui (tetap tanpa skor/ranking) }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { description: Pendaftaran tidak ditemukan }
 */
// Buat ulang ringkasan personal ATS (dual-mode Gemini AI / fallback biodata).
router.post('/participants/:id/ats-summary/generate', extraCtrl.regenerateAtsSummary);

/**
 * @openapi
 * /api/committee/participants/{id}/ats-summary:
 *   put:
 *     tags: [Assistant, ATS & Retention]
 *     summary: Ditolak (405) — ringkasan ATS bersifat read-only
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       405: { description: Ringkasan ATS tidak dapat diubah }
 */
// Tolak perubahan PUT ringkasan ATS (FR-4.5.7).
router.put('/participants/:id/ats-summary', extraCtrl.rejectAtsMutation);

/**
 * @openapi
 * /api/committee/participants/{id}/ats-summary:
 *   patch:
 *     tags: [Assistant, ATS & Retention]
 *     summary: Ditolak (405) — ringkasan ATS bersifat read-only
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       405: { description: Ringkasan ATS tidak dapat diubah }
 */
// Tolak perubahan PATCH ringkasan ATS (FR-4.5.7).
router.patch('/participants/:id/ats-summary', extraCtrl.rejectAtsMutation);

/**
 * @openapi
 * /api/committee/retention/anonymize:
 *   post:
 *     tags: [Assistant, ATS & Retention]
 *     summary: Retensi & anonimisasi data pribadi peserta pasca-seleksi (UU PDP, default >= 180 hari)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/RetentionRequest' }
 *     responses:
 *       200: { description: Laporan simulasi (dryRun) atau hasil eksekusi anonimisasi }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
// Simulasi atau jalankan anonimisasi data pribadi peserta sesuai kebijakan retensi.
router.post('/retention/anonymize', extraCtrl.runRetention);

module.exports = router;
