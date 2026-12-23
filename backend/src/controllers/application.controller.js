// Handler HTTP untuk endpoint pendaftaran peserta (wizard langkah 01 & 03).
// Dipanggil oleh: src/routes/participant.routes.js; memakai: application.validator.js dan application.service.js.
const v = require('../validators/application.validator');
const applicationService = require('../services/application.service');

// Ambil data draft/status pendaftaran milik peserta yang sedang login.
const getApplication = async (req, res) => {
  const result = await applicationService.getOwnApplication(req.user.id);
  res.status(200).json(result);
};

// Simpan atau perbarui draft formulir pendaftaran peserta.
const saveApplication = async (req, res) => {
  const { heightAdvisory, ...fields } = v.validateSaveApplication(req.body);
  const { application } = await applicationService.saveDraftApplication(req.user.id, fields);
  res.status(200).json({
    message: 'Draft pendaftaran berhasil disimpan.',
    application,
    heightAdvisory,
  });
};

// Kirim dan kunci permanen pendaftaran peserta setelah seluruh syarat lengkap.
const submitApplication = async (req, res) => {
  v.validateSubmitApplication(req.body);
  const { application } = await applicationService.submitApplication(req.user.id);
  res.status(200).json({
    message: 'Pendaftaran berhasil dikirim dan dikunci untuk pemeriksaan panitia.',
    application,
  });
};

module.exports = { getApplication, saveApplication, submitApplication };
