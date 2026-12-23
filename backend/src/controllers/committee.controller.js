// Handler HTTP untuk CMS Panitia (workspace, dashboard, direktori, tinjau dokumen, verifikasi fisik, keputusan).
// Dipanggil oleh: src/routes/committee.routes.js; memakai: committee.validator.js, document.validator.js, committee.service.js.
const cv = require('../validators/committee.validator');
const { validateUuidParam } = require('../validators/document.validator');
const committeeService = require('../services/committee.service');

// Kembalikan seluruh data workspace CMS Panitia.
const getWorkspace = async (req, res) => {
  const result = await committeeService.getCommitteeWorkspace(req.user);
  res.status(200).json(result);
};

// Kembalikan metrik dashboard, jadwal aktif, distribusi status, antrean pending, dan aktivitas terbaru.
const getDashboard = async (req, res) => {
  const result = await committeeService.getDashboard();
  res.status(200).json(result);
};

// Kembalikan daftar direktori peserta terfilter dan terpaginasi.
const listParticipants = async (req, res) => {
  const query = cv.validateDirectoryQuery(req.query);
  const result = await committeeService.listParticipants(query);
  res.status(200).json(result);
};

// Kembalikan detail lengkap satu pendaftaran peserta beserta signed URL dokumennya.
const getParticipantDetail = async (req, res) => {
  const id = validateUuidParam(req.params.id, 'ID pendaftaran');
  const result = await committeeService.getParticipantDetail(id);
  res.status(200).json(result);
};

// Tandai satu dokumen telah ditinjau (1-klik, idempotent tanpa duplikasi audit log).
const reviewDocument = async (req, res) => {
  const id = validateUuidParam(req.params.id, 'ID dokumen');
  const input = cv.validateReviewDocumentBody(req.body);
  const result = await committeeService.reviewDocumentOneClick(id, req.user, input);
  res.status(200).json({
    message: result.alreadyReviewed
      ? 'Dokumen sudah pernah ditinjau sebelumnya.'
      : 'Dokumen berhasil ditandai sudah diperiksa.',
    ...result,
  });
};

// Catat status verifikasi dokumen fisik peserta.
const verifyPhysicalDocument = async (req, res) => {
  const id = validateUuidParam(req.params.id, 'ID dokumen');
  const input = cv.validatePhysicalVerifyBody(req.body);
  const result = await committeeService.verifyPhysicalDocument(id, req.user, input);
  res.status(200).json({
    message: input.verified
      ? 'Dokumen fisik berhasil ditandai terverifikasi.'
      : 'Status verifikasi dokumen fisik dibatalkan.',
    ...result,
  });
};

// Tetapkan keputusan final administrasi (Lolos / Tidak lolos).
const decideApplication = async (req, res) => {
  const id = validateUuidParam(req.params.id, 'ID pendaftaran');
  const input = cv.validateDecisionBody(req.body);
  const result = await committeeService.decideApplication(id, req.user, input);
  res.status(200).json({
    message:
      input.status === 'accepted'
        ? 'Peserta ditetapkan Lolos administrasi.'
        : 'Peserta ditetapkan Tidak lolos administrasi.',
    ...result,
  });
};

module.exports = {
  getWorkspace,
  getDashboard,
  listParticipants,
  getParticipantDetail,
  reviewDocument,
  verifyPhysicalDocument,
  decideApplication,
};
