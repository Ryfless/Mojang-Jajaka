// Handler HTTP untuk endpoint dokumen, signed URL, template resmi, dan foto profil peserta.
// Dipanggil oleh: src/routes/{participant,document}.routes.js; memakai: document.validator.js, document.service.js, storage.js.
const v = require('../validators/document.validator');
const documentService = require('../services/document.service');
const storage = require('../utils/storage');

// Kembalikan 3 template unduhan resmi (Surat Izin, Formulir, Template CV).
const getTemplates = async (req, res) => {
  const result = await documentService.getTemplates();
  res.status(200).json(result);
};

// Ambil daftar versi terbaru dokumen milik peserta yang sedang login.
const listOwnDocuments = async (req, res) => {
  const result = await documentService.listOwnDocuments(req.user.id);
  res.status(200).json(result);
};

// Unggah satu dokumen peserta berdasarkan parameter :kind.
const uploadDocument = async (req, res) => {
  const kind = v.validateDocumentKind(req.params.kind);
  const file = v.validateDocumentFile(kind, req.uploadedFile);
  const result = await documentService.uploadParticipantDocument(req.user.id, req.user.name, kind, file);
  res.status(201).json({
    message: 'Dokumen berhasil diunggah ke penyimpanan privat.',
    ...result,
  });
};

// Kembalikan signed URL sementara (<= 5 menit) untuk dokumen yang berhak diakses peminta.
const getSignedUrl = async (req, res) => {
  const id = v.validateUuidParam(req.params.id, 'ID dokumen');
  const result = await documentService.getDocumentSignedUrl(id, req.user);
  res.status(200).json(result);
};

// Layani unduhan berkas dari disk privat lokal memakai token HMAC signed-download.
const downloadSignedLocal = async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const file = await storage.verifySignedDownloadToken(token);
  const safeName = String(file.filename || 'document').replace(/[\r\n"]/g, '_');
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.status(200).send(file.buffer);
};

// Ambil data foto profil kustom peserta beserta URL fallback pas foto 4x6.
const getProfilePhoto = async (req, res) => {
  const result = await documentService.getOwnProfilePhoto(req.user.id);
  res.status(200).json(result);
};

// Unggah atau perbarui foto profil peserta (terpisah dari pas foto 4x6 resmi).
const uploadProfilePhoto = async (req, res) => {
  const file = v.validateProfilePhotoFile(req.uploadedFile);
  const result = await documentService.uploadProfilePhoto(req.user.id, file);
  res.status(200).json({
    message: 'Foto profil berhasil diperbarui.',
    ...result,
  });
};

// Hapus foto profil kustom dan kembalikan tampilan ke pas foto default.
const deleteProfilePhoto = async (req, res) => {
  await documentService.deleteProfilePhoto(req.user.id);
  res.status(200).json({ message: 'Foto profil berhasil direset ke bawaan.' });
};

module.exports = {
  getTemplates,
  listOwnDocuments,
  uploadDocument,
  getSignedUrl,
  downloadSignedLocal,
  getProfilePhoto,
  uploadProfilePhoto,
  deleteProfilePhoto,
};
