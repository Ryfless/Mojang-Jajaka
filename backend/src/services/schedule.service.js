// Logika bisnis pengaturan jadwal/batas waktu WIB, CRUD interview & timeline, serta publikasi pengumuman email.
// Dipanggil oleh: src/controllers/schedule.controller.js; memakai: db.js, env.js, httpError.js, policy.js, mokaMapper.js, mailer.js.
const crypto = require('crypto');

const db = require('../config/db');
const env = require('../config/env');
const HttpError = require('../utils/httpError');
const { getSystemSettings, isRegistrationClosed, isSelectionOpen } = require('../utils/policy');
const { mapInterview, mapSettings, mapTimeline } = require('../utils/mokaMapper');
const { sendAnnouncementEmail } = require('../utils/mailer');

// Format waktu menjadi string ISO 8601 dengan zona waktu Indonesia Barat (+07:00).
const formatWibString = (date = new Date()) => {
  const shifted = new Date(date.getTime() + 7 * 3600000);
  return `${shifted.toISOString().slice(0, 19)}+07:00`;
};

// Ambil kebijakan waktu publik & sinkronisasi jam server WIB (tanpa membuka tautan grup WA privat).
const getPublicPolicy = async () => {
  const settings = await getSystemSettings();
  const now = new Date();
  return {
    settings: mapSettings(settings, { includeFollowUpSecrets: false }),
    registrationClosed: isRegistrationClosed(settings, now.getTime()),
    selectionOpen: isSelectionOpen(settings, now.getTime()),
    serverTime: now.toISOString(),
    serverTimeWib: formatWibString(now),
  };
};

// Perbarui batas akhir pendaftaran, waktu rilis hasil (WIB), tautan grup WA, dan info panitia.
const updateScheduleSettings = async (actorId, payload) => {
  const fieldMap = {
    registrationDeadline: 'registration_deadline',
    selectionReleaseAt: 'selection_release_at',
    whatsappGroupUrl: 'whatsapp_group_url',
    interviewRequirementsNote: 'interview_requirements_note',
    contactPersonName: 'contact_person_name',
    contactPersonInfo: 'contact_person_info',
  };

  const sets = [];
  const params = [];
  let idx = 1;
  for (const [camel, column] of Object.entries(fieldMap)) {
    if (Object.prototype.hasOwnProperty.call(payload, camel)) {
      sets.push(`${column} = $${idx}`);
      params.push(payload[camel]);
      idx += 1;
    }
  }
  sets.push(`updated_by = $${idx}`, 'updated_at = NOW()');
  params.push(actorId, 'moka-default');

  const { rows } = await db.query(
    `UPDATE settings SET ${sets.join(', ')} WHERE id = $${idx + 1} RETURNING *`,
    params,
  );
  if (!rows[0]) throw new HttpError(404, 'Konfigurasi settings default belum di-seed.');

  const now = new Date();
  return {
    settings: mapSettings(rows[0], { includeFollowUpSecrets: true }),
    registrationClosed: isRegistrationClosed(rows[0], now.getTime()),
    selectionOpen: isSelectionOpen(rows[0], now.getTime()),
    serverTime: now.toISOString(),
    serverTimeWib: formatWibString(now),
  };
};

// Ambil seluruh jadwal interview untuk CMS Panitia (draft, published, cancelled).
const listInterviews = async () => {
  const { rows } = await db.query('SELECT * FROM interviews ORDER BY date ASC');
  return { interviews: rows.map((row) => mapInterview(row)) };
};

// Buat jadwal interview umum baru oleh panitia.
const createInterview = async (actorId, data) => {
  const { rows } = await db.query(
    `INSERT INTO interviews (
       id, participant_id, date, location, session_label, link, note,
       attendance_rules, status, created_by, created_at, updated_at
     )
     VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
     RETURNING *`,
    [
      crypto.randomUUID(),
      data.date,
      data.location,
      data.sessionLabel,
      data.link,
      data.note,
      data.attendanceRules,
      data.status,
      actorId,
    ],
  );
  return { interview: mapInterview(rows[0]) };
};

// Perbarui atau batalkan jadwal interview yang sudah ada.
const updateInterview = async (interviewId, data) => {
  const { rows } = await db.query(
    `UPDATE interviews
     SET date = $1, location = $2, session_label = $3, link = $4,
         note = $5, attendance_rules = $6, status = $7, updated_at = NOW()
     WHERE id = $8
     RETURNING *`,
    [
      data.date,
      data.location,
      data.sessionLabel,
      data.link,
      data.note,
      data.attendanceRules,
      data.status,
      interviewId,
    ],
  );
  if (!rows[0]) throw new HttpError(404, 'Jadwal interview tidak ditemukan.');
  return { interview: mapInterview(rows[0]) };
};

// Ambil daftar timeline (publik hanya melihat item is_published = TRUE).
const listTimelines = async ({ includeUnpublished = false } = {}) => {
  const sql = includeUnpublished
    ? 'SELECT * FROM timelines ORDER BY sort_order ASC, start_date ASC NULLS LAST, created_at ASC'
    : 'SELECT * FROM timelines WHERE is_published = TRUE ORDER BY sort_order ASC, start_date ASC NULLS LAST, created_at ASC';
  const { rows } = await db.query(sql);
  return { timelines: rows.map(mapTimeline) };
};

// Tambah item timeline kegiatan baru oleh panitia.
const createTimeline = async (actorId, data) => {
  const { rows } = await db.query(
    `INSERT INTO timelines (id, title, description, start_date, end_date, sort_order, is_published, created_by, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
     RETURNING *`,
    [
      crypto.randomUUID(),
      data.title,
      data.description,
      data.startDate,
      data.endDate,
      data.sortOrder,
      data.isPublished,
      actorId,
    ],
  );
  return { timeline: mapTimeline(rows[0]) };
};

// Perbarui item timeline kegiatan yang sudah ada.
const updateTimeline = async (timelineId, data) => {
  const { rows } = await db.query(
    `UPDATE timelines
     SET title = $1, description = $2, start_date = $3, end_date = $4,
         sort_order = $5, is_published = $6, updated_at = NOW()
     WHERE id = $7
     RETURNING *`,
    [data.title, data.description, data.startDate, data.endDate, data.sortOrder, data.isPublished, timelineId],
  );
  if (!rows[0]) throw new HttpError(404, 'Item timeline tidak ditemukan.');
  return { timeline: mapTimeline(rows[0]) };
};

// Hapus item timeline berdasarkan ID.
const deleteTimeline = async (timelineId) => {
  const { rows } = await db.query('DELETE FROM timelines WHERE id = $1 RETURNING id', [timelineId]);
  if (!rows[0]) throw new HttpError(404, 'Item timeline tidak ditemukan.');
  return { deletedId: rows[0].id };
};

// Publikasikan pengumuman dan picu pengiriman notifikasi email ke peserta sasaran (tanpa WhatsApp API).
const publishAnnouncement = async (actorId, { title, message, targetStatus, publishSelectionNow }) => {
  const statusListMap = {
    decided: ['accepted', 'rejected'],
    accepted: ['accepted'],
    rejected: ['rejected'],
    all_submitted: ['pending', 'accepted', 'rejected'],
  };
  const targetStatuses = statusListMap[targetStatus] || ['accepted', 'rejected'];

  const { rows: settingRows } = await db.query(
    `UPDATE settings
     SET announcements_published_at = NOW(),
         selection_release_at = CASE
           WHEN $1 THEN COALESCE(LEAST(selection_release_at, NOW()), NOW())
           ELSE selection_release_at
         END,
         updated_by = $2,
         updated_at = NOW()
     WHERE id = 'moka-default'
     RETURNING announcements_published_at, selection_release_at`,
    [publishSelectionNow, actorId],
  );

  const { rows: recipients } = await db.query(
    `SELECT DISTINCT u.email, COALESCE(NULLIF(a.full_name, ''), u.name) AS name
     FROM applications a
     JOIN users u ON u.id = a.owner_id
     WHERE a.status = ANY($1::text[]) AND u.email_verified_at IS NOT NULL`,
    [targetStatuses],
  );

  const results = await Promise.allSettled(
    recipients.map((r) =>
      sendAnnouncementEmail({
        to: r.email,
        name: r.name,
        title,
        message,
        portalUrl: env.appBaseUrl,
      }),
    ),
  );

  const sentCount = results.filter((r) => r.status === 'fulfilled').length;
  const failedCount = results.length - sentCount;

  return {
    publishedAt: settingRows[0]?.announcements_published_at || new Date().toISOString(),
    selectionReleaseAt: settingRows[0]?.selection_release_at || null,
    targetStatuses,
    totalRecipients: recipients.length,
    sentCount,
    failedCount,
  };
};

module.exports = {
  formatWibString,
  getPublicPolicy,
  updateScheduleSettings,
  listInterviews,
  createInterview,
  updateInterview,
  listTimelines,
  createTimeline,
  updateTimeline,
  deleteTimeline,
  publishAnnouncement,
};
