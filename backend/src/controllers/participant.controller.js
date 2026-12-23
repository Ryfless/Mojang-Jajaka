// Handler HTTP untuk Portal Peserta (workspace terisolasi dan hasil seleksi).
// Dipanggil oleh: src/routes/participant.routes.js; memakai: src/services/participant.service.js.
const participantService = require('../services/participant.service');

// Kembalikan seluruh data workspace milik peserta yang sedang login.
const getWorkspace = async (req, res) => {
  const result = await participantService.getParticipantWorkspace(req.user.id);
  res.status(200).json(result);
};

// Kembalikan hasil seleksi dan informasi lanjutan (hanya setelah waktu rilis tiba).
const getSelectionResult = async (req, res) => {
  const result = await participantService.getSelectionResult(req.user.id);
  res.status(200).json(result);
};

module.exports = { getWorkspace, getSelectionResult };
