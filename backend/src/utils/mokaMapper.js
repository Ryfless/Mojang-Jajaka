// Mapper baris PostgreSQL (snake_case) ke objek JSON API (camelCase) selaras dengan frontend/src/types/moka.ts.
// Memakai: src/constants/moka.constants.js; dipakai oleh: service modul 3–8.
const { resolveTheme } = require('../constants/moka.constants');

// Ubah Date atau string tanggal menjadi format 'YYYY-MM-DD' tanpa pergeseran zona waktu.
const formatDateOnly = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, '0');
    const d = String(value.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const str = String(value).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(str) ? str.slice(0, 10) : null;
};

// Konversi baris tabel applications menjadi kontrak objek Application untuk respons API.
const mapApplication = (row, owner = null) => {
  if (!row) return null;
  return {
    id: row.id,
    owner: owner || row.owner_id,
    fullName: row.full_name ?? null,
    phone: row.phone ?? null,
    category: row.category ?? null,
    birthDate: formatDateOnly(row.birth_date),
    height: row.height !== null && row.height !== undefined ? Number(row.height) : null,
    weight: row.weight !== null && row.weight !== undefined ? Number(row.weight) : null,
    education: row.education ?? null,
    district: row.district ?? null,
    address: row.address ?? null,
    eligibility: Boolean(row.eligibility),
    status: row.status ?? 'draft',
    lockedStatus: Boolean(row.locked_status),
    reviewNote: row.review_note ?? null,
    requirementsConfirmed: Boolean(row.requirements_confirmed),
    decidedByName: row.decided_by_name ?? null,
    decidedAt: row.decided_at ?? null,
    submittedAt: row.submitted_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
};

// Konversi baris tabel documents menjadi kontrak objek MokaDocument untuk respons API.
const mapDocument = (row, signedUrl = null) => {
  if (!row) return null;
  return {
    id: row.id,
    owner: row.owner_id,
    kind: row.kind,
    originalName: row.original_name ?? null,
    filename: row.filename ?? null,
    mimeType: row.mime_type ?? null,
    filesize: row.filesize !== null && row.filesize !== undefined ? Number(row.filesize) : null,
    url: signedUrl,
    reviewStatus: row.review_status ?? 'uploaded',
    physicalVerified: Boolean(row.physical_verified),
    physicalVerifiedByName: row.physical_verified_by_name ?? null,
    physicalVerifiedAt: row.physical_verified_at ?? null,
    reviewNote: row.review_note ?? null,
    previousVersion: row.previous_version_id ?? null,
    revisionNumber: row.revision_number ?? 1,
    reviewedByName: row.reviewed_by_name ?? null,
    reviewedAt: row.reviewed_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
};

// Konversi baris tabel profile_photos menjadi kontrak objek ProfilePhoto untuk respons API.
const mapProfilePhoto = (row, signedUrl = null) => {
  if (!row) return null;
  return {
    id: row.id,
    owner: row.owner_id,
    url: signedUrl || row.url || null,
    filename: row.filename ?? null,
    mimeType: row.mime_type ?? null,
    filesize: row.filesize !== null && row.filesize !== undefined ? Number(row.filesize) : null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
};

// Konversi baris tabel interviews menjadi kontrak objek Interview untuk respons API.
const mapInterview = (row, participant = null) => {
  if (!row) return null;
  return {
    id: row.id,
    participant: participant || row.participant_id || null,
    date: row.date ?? null,
    location: row.location ?? null,
    sessionLabel: row.session_label ?? null,
    link: row.link ?? null,
    note: row.note ?? null,
    attendanceRules: row.attendance_rules ?? null,
    status: row.status ?? 'draft',
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
};

// Konversi baris tabel review_history menjadi kontrak objek ReviewHistory untuk respons API.
const mapReviewHistory = (row) => {
  if (!row) return null;
  return {
    id: row.id,
    owner: row.owner_id,
    action: row.action,
    document: row.document_id ?? null,
    application: row.application_id ?? null,
    documentKind: row.document_kind ?? null,
    revisionNumber: row.revision_number ?? null,
    result: row.result ?? null,
    note: row.note ?? null,
    filename: row.filename ?? null,
    actorName: row.actor_name ?? null,
    recordedAt: row.recorded_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
};

// Konversi baris tabel settings menjadi objek MokaSetting; sembunyikan info lanjutan lolos bila belum berhak.
const mapSettings = (row, { includeFollowUpSecrets = true } = {}) => {
  if (!row) return null;
  return {
    id: row.id || 'moka-default',
    registrationNote: row.registration_note ?? null,
    parentPermissionTemplate: row.parent_permission_template ?? null,
    registrationFormTemplate: row.registration_form_template ?? null,
    cvTemplate: row.cv_template ?? null,
    registrationDeadline: row.registration_deadline ?? null,
    selectionReleaseAt: row.selection_release_at ?? null,
    uploadNote: row.upload_note ?? null,
    physicalNote: row.physical_note ?? null,
    whatsappGroupUrl: includeFollowUpSecrets ? (row.whatsapp_group_url ?? null) : null,
    interviewRequirementsNote: includeFollowUpSecrets ? (row.interview_requirements_note ?? null) : null,
    contactPersonName: row.contact_person_name ?? null,
    contactPersonInfo: row.contact_person_info ?? null,
    eventYear: row.event_year ?? '2026',
    theme: resolveTheme(row.theme),
    announcementsPublishedAt: row.announcements_published_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
};

// Konversi baris tabel timelines menjadi objek TimelineItem untuk respons API.
const mapTimeline = (row) => {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? null,
    startDate: row.start_date ?? null,
    endDate: row.end_date ?? null,
    sortOrder: row.sort_order ?? 0,
    isPublished: Boolean(row.is_published),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
};

module.exports = {
  formatDateOnly,
  mapApplication,
  mapDocument,
  mapProfilePhoto,
  mapInterview,
  mapReviewHistory,
  mapSettings,
  mapTimeline,
};
