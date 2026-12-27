// Handler HTTP untuk Laporan 40 Kecamatan, Tema/Branding, ATS Read-Only, FAQ Assistant, & Retensi UU PDP.
// Dipanggil oleh: src/routes/{public,committee}.routes.js; memakai: extra.validator.js, document.validator.js, report.service.js, extra.service.js.
const ev = require('../validators/extra.validator');
const { validateUuidParam } = require('../validators/document.validator');
const reportService = require('../services/report.service');
const extraService = require('../services/extra.service');
const HttpError = require('../utils/httpError');

// Kembalikan laporan & statistik 40 kecamatan dengan filter status global.
const getReport = async (req, res) => {
  const { status } = ev.validateReportQuery(req.query);
  res.status(200).json(await reportService.getCommitteeReport(status));
};

// Kembalikan konfigurasi tema aktif & 4 preset warna untuk halaman publik.
const getPublicTheme = async (req, res) => {
  res.status(200).json(await extraService.getPublicTheme());
};

// Simpan perubahan warna tema, preset, eventYear, atau catatan periode oleh panitia.
const updateTheme = async (req, res) => {
  const payload = ev.validateThemeBody(req.body);
  const result = await extraService.updateThemeSettings(req.user.id, payload);
  res.status(200).json({ message: 'Pengaturan tema berhasil disimpan.', ...result });
};

// Unggah aset logo atau cover login/register oleh panitia.
const uploadBranding = async (req, res) => {
  const kind = ev.validateBrandingKind(req.params.kind);
  const file = ev.validateBrandingFile(kind, req.uploadedFile);
  const result = await extraService.uploadBrandingAsset(req.user.id, kind, file);
  res.status(200).json({ message: `Aset ${kind} berhasil diperbarui.`, ...result });
};

// Reset seluruh pengaturan tema & identitas kembali ke bawaan.
const resetTheme = async (req, res) => {
  const result = await extraService.resetThemeSettings(req.user.id);
  res.status(200).json({ message: 'Pengaturan tema berhasil dikembalikan ke bawaan.', ...result });
};

// Ambil ringkasan personal ATS read-only (tanpa skor/ranking) untuk panitia.
const getAtsSummary = async (req, res) => {
  const id = validateUuidParam(req.params.id, 'ID pendaftaran');
  res.status(200).json(await extraService.getParticipantAtsSummary(id));
};

// Buat ulang ringkasan personal ATS (via Gemini AI bila GEMINI_API_KEY aktif, atau fallback biodata).
const regenerateAtsSummary = async (req, res) => {
  const id = validateUuidParam(req.params.id, 'ID pendaftaran');
  res.status(200).json(await extraService.getParticipantAtsSummary(id, { forceRegenerate: true }));
};

// Tolak 100% permintaan perubahan ringkasan ATS karena bersifat read-only (FR-4.5.7).
const rejectAtsMutation = (req, res) => {
  throw new HttpError(405, 'Ringkasan profil bersifat baca saja dan tidak dapat diubah melalui CMS.');
};

// Kembalikan daftar FAQ aktif, saran pertanyaan cepat, dan Contact Person resmi.
const getPublicFaq = async (req, res) => {
  res.status(200).json(await extraService.getPublicFaq());
};

// Jawab pertanyaan ke MOKA Assistant berbasis FAQ dengan guardrail kebijakan.
const askAssistant = async (req, res) => {
  const { question } = ev.validateAssistantQuestion(req.body);
  res.status(200).json(await extraService.askAssistant(question));
};

// Jalankan simulasi (dryRun) atau eksekusi anonimisasi data pribadi pasca-periode (NFR-5.2.4).
const runRetention = async (req, res) => {
  const payload = ev.validateRetentionBody(req.body);
  res.status(200).json(await extraService.runDataRetention(payload));
};

module.exports = {
  getReport,
  getPublicTheme,
  updateTheme,
  uploadBranding,
  resetTheme,
  getAtsSummary,
  regenerateAtsSummary,
  rejectAtsMutation,
  getPublicFaq,
  askAssistant,
  runRetention,
};
