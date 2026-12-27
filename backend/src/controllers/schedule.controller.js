// Handler HTTP untuk kebijakan waktu WIB publik, manajemen jadwal interview, timeline, dan pengumuman email.
// Dipanggil oleh: src/routes/{public,committee}.routes.js; memakai: schedule.validator.js, document.validator.js, schedule.service.js.
const sv = require('../validators/schedule.validator');
const { validateUuidParam } = require('../validators/document.validator');
const scheduleService = require('../services/schedule.service');

// Kembalikan waktu server WIB & kebijakan batas waktu untuk sinkronisasi publik.
const getPublicPolicy = async (req, res) => {
  res.status(200).json(await scheduleService.getPublicPolicy());
};

// Kembalikan daftar timeline kegiatan yang telah dipublikasikan.
const getPublicTimelines = async (req, res) => {
  res.status(200).json(await scheduleService.listTimelines({ includeUnpublished: false }));
};

// Perbarui batas akhir pendaftaran, waktu pembukaan hasil (WIB), tautan WA, dan contact person.
const updateScheduleSettings = async (req, res) => {
  const payload = sv.validateScheduleSettingsBody(req.body);
  const result = await scheduleService.updateScheduleSettings(req.user.id, payload);
  res.status(200).json({ message: 'Pengaturan jadwal dan batas waktu berhasil disimpan.', ...result });
};

// Kembalikan seluruh jadwal interview untuk CMS Panitia.
const listInterviews = async (req, res) => {
  res.status(200).json(await scheduleService.listInterviews());
};

// Tambah jadwal interview umum baru.
const createInterview = async (req, res) => {
  const data = sv.validateInterviewBody(req.body);
  const result = await scheduleService.createInterview(req.user.id, data);
  res.status(201).json({ message: 'Jadwal wawancara berhasil dibuat.', ...result });
};

// Perbarui atau batalkan jadwal interview yang sudah ada.
const updateInterview = async (req, res) => {
  const id = validateUuidParam(req.params.id, 'ID jadwal wawancara');
  const data = sv.validateInterviewBody(req.body);
  const result = await scheduleService.updateInterview(id, data);
  res.status(200).json({ message: 'Jadwal wawancara berhasil diperbarui.', ...result });
};

// Kembalikan seluruh item timeline (termasuk draft) untuk CMS Panitia.
const listCommitteeTimelines = async (req, res) => {
  res.status(200).json(await scheduleService.listTimelines({ includeUnpublished: true }));
};

// Tambah item timeline pendaftaran baru.
const createTimeline = async (req, res) => {
  const data = sv.validateTimelineBody(req.body);
  const result = await scheduleService.createTimeline(req.user.id, data);
  res.status(201).json({ message: 'Tahapan kegiatan berhasil ditambahkan.', ...result });
};

// Perbarui item timeline yang sudah ada.
const updateTimeline = async (req, res) => {
  const id = validateUuidParam(req.params.id, 'ID tahapan kegiatan');
  const data = sv.validateTimelineBody(req.body);
  const result = await scheduleService.updateTimeline(id, data);
  res.status(200).json({ message: 'Tahapan kegiatan berhasil diperbarui.', ...result });
};

// Hapus item timeline pendaftaran.
const deleteTimeline = async (req, res) => {
  const id = validateUuidParam(req.params.id, 'ID tahapan kegiatan');
  const result = await scheduleService.deleteTimeline(id);
  res.status(200).json({ message: 'Tahapan kegiatan berhasil dihapus.', ...result });
};

// Publikasikan pengumuman dan kirim notifikasi email otomatis ke peserta terkait.
const publishAnnouncement = async (req, res) => {
  const payload = sv.validatePublishAnnouncementBody(req.body);
  const result = await scheduleService.publishAnnouncement(req.user.id, payload);
  res.status(200).json({ message: 'Pengumuman berhasil dipublikasikan dan notifikasi email telah diproses.', ...result });
};

module.exports = {
  getPublicPolicy,
  getPublicTimelines,
  updateScheduleSettings,
  listInterviews,
  createInterview,
  updateInterview,
  listCommitteeTimelines,
  createTimeline,
  updateTimeline,
  deleteTimeline,
  publishAnnouncement,
};
