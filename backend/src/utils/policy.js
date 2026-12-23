// Helper pembaca pengaturan kebijakan sistem dan status batas waktu (WIB/UTC).
// Memakai: src/config/db.js, src/constants/moka.constants.js; dipakai oleh: src/services/application.service.js dan modul 4–8.
const db = require('../config/db');
const { DEFAULT_THEME, DOWNLOAD_TEMPLATES } = require('../constants/moka.constants');

// Ambil baris settings utama ('moka-default') atau kembalikan fallback default jika belum tersedia.
const getSystemSettings = async (client = db) => {
  const { rows } = await client.query('SELECT * FROM settings WHERE id = $1 LIMIT 1', ['moka-default']);
  if (rows[0]) return rows[0];
  return {
    id: 'moka-default',
    registration_note: null,
    parent_permission_template: DOWNLOAD_TEMPLATES[0].defaultUrl,
    registration_form_template: DOWNLOAD_TEMPLATES[1].defaultUrl,
    cv_template: DOWNLOAD_TEMPLATES[2].defaultUrl,
    registration_deadline: null,
    selection_release_at: null,
    upload_note: null,
    physical_note: null,
    whatsapp_group_url: null,
    interview_requirements_note: null,
    contact_person_name: null,
    contact_person_info: null,
    event_year: DEFAULT_THEME.eventYear,
    theme: { ...DEFAULT_THEME },
    announcements_published_at: null,
    updated_at: null,
  };
};

// Cek apakah batas akhir pendaftaran sudah lewat terhadap waktu sekarang.
const isRegistrationClosed = (settings, now = Date.now()) => {
  const deadline = settings?.registration_deadline ? Date.parse(settings.registration_deadline) : NaN;
  return Number.isFinite(deadline) && now >= deadline;
};

// Cek apakah waktu pembukaan hasil seleksi sudah tiba terhadap waktu sekarang.
const isSelectionOpen = (settings, now = Date.now()) => {
  const release = settings?.selection_release_at ? Date.parse(settings.selection_release_at) : NaN;
  return Number.isFinite(release) && now >= release;
};

module.exports = { getSystemSettings, isRegistrationClosed, isSelectionOpen };
