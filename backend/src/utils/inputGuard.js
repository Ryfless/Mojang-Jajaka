// Utilitas terpusat untuk batas panjang/nominal field dan proteksi anti-injection backend.
// Dipakai oleh: src/validators/*.js dan src/middlewares/upload.middleware.js.

const LIMITS = Object.freeze({
  EMAIL_MAX: 50,
  PASSWORD_MIN: 8,
  PASSWORD_MAX: 50,
  NAME_MIN: 3,
  NAME_MAX: 60,
  PHONE_MIN: 10,
  PHONE_MAX: 15,
  HEIGHT_MIN: 165,
  HEIGHT_MIN_MOJANG: 165,
  HEIGHT_MIN_JAJAKA: 170,
  HEIGHT_MAX: 220,
  WEIGHT_MIN: 30,
  WEIGHT_MAX: 180,
  ADDRESS_MAX: 250,
  DISTRICT_MAX: 150,
  EDUCATION_MAX: 200,
  CHAT_MAX: 250,
  SEARCH_MAX: 60,
  PAGE_MIN: 1,
  PAGE_MAX: 10000,
  LOCATION_MAX: 150,
  URL_MAX: 200,
  SESSION_LABEL_MAX: 80,
  CP_NAME_MAX: 80,
  CP_INFO_MAX: 200,
  INTERVIEW_REQ_MAX: 800,
  NOTE_MAX: 500,
  TIMELINE_TITLE_MAX: 80,
  TIMELINE_DESC_MAX: 300,
  SORT_ORDER_MIN: 1,
  SORT_ORDER_MAX: 50,
  EMAIL_SUBJECT_MAX: 120,
  EMAIL_BODY_MAX: 1500,
  THEME_PRESET_MAX: 40,
  THEME_YEAR_MIN: 2024,
  THEME_YEAR_MAX: 2035,
  THEME_NOTE_MAX: 250,
  RETENTION_MIN: 1,
  RETENTION_MAX: 3650,
  FILENAME_MAX: 100,
});

const EMAIL_REGEX = /^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const PASSWORD_CHARS_REGEX = /^[A-Za-z0-9!@#%^*_\-+=.?]+$/;
const PERSON_NAME_REGEX = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ\s.,'-]*$/;
const PHONE_ID_REGEX = /^08\d{8,13}$/;
const INTEGER_STRING_REGEX = /^\d+$/;
const WEIGHT_REGEX = /^\d{2,3}(?:\.\d)?$/;
const PRESET_ID_REGEX = /^[a-z0-9-]{1,40}$/;
const YEAR_4_REGEX = /^\d{4}$/;

// eslint-disable-next-line no-control-regex
const CTRL_MULTILINE_REGEX = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;
// eslint-disable-next-line no-control-regex
const CTRL_SINGLELINE_REGEX = /[\x00-\x1F\x7F]/;

const HTML_XSS_REGEX = /<|>|javascript:|vbscript:|data:text\/html|\bon[a-z]{3,20}\s*=/i;
const SHELL_META_REGEX = /`|\||\$\(|\$\{|&&|\|\||\.\.\/|\.\.\\/;
const COMMAND_SQL_REGEX =
  /\bUNION\s+(?:ALL\s+)?SELECT\b|'\s*(?:OR|AND)\s+['\d]+\s*=\s*['\d]+|;\s*(?:DROP|DELETE|INSERT|UPDATE|ALTER|CREATE|TRUNCATE|EXEC|rm|sh|bash|cmd|powershell|pwsh|curl|wget)\b/i;
const UNSAFE_URL_CHARS_REGEX = /[\s\x00-\x1F\x7F<>'"`|$\\;]/; // eslint-disable-line no-control-regex
const UNSAFE_FILENAME_CHARS_REGEX = /[<>'"`$;|&\x00-\x1F\x7F]/; // eslint-disable-line no-control-regex

// Deteksi payload berbahaya (karakter kontrol, HTML/XSS, command/shell, SQLi, atau formula spreadsheet).
const detectUnsafeText = (value, { multiline = false, allowLeadingSign = false } = {}) => {
  if (typeof value !== 'string' || !value) return null;

  const ctrlRegex = multiline ? CTRL_MULTILINE_REGEX : CTRL_SINGLELINE_REGEX;
  if (ctrlRegex.test(value)) {
    return multiline
      ? 'mengandung karakter kontrol yang tidak diizinkan'
      : 'mengandung karakter baris baru atau karakter kontrol yang tidak diizinkan';
  }
  if (HTML_XSS_REGEX.test(value)) {
    return 'mengandung tag HTML atau pola skrip yang tidak diizinkan';
  }
  if (SHELL_META_REGEX.test(value) || COMMAND_SQL_REGEX.test(value)) {
    return 'mengandung karakter atau pola perintah yang tidak diizinkan';
  }
  if (!allowLeadingSign && /^[=+@]/.test(value.trimStart())) {
    return 'tidak boleh diawali karakter formula (=, +, atau @)';
  }
  return null;
};

// Validasi URL http/https aman dengan batas panjang maksimal dan bebas karakter injeksi.
const validateSafeUrl = (value, maxLen = LIMITS.URL_MAX) => {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
    return { ok: true, value: null };
  }
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return { ok: true, value: null };
  if (raw.length > maxLen) {
    return { ok: false, error: `Tautan maksimal ${maxLen} karakter` };
  }
  if (UNSAFE_URL_CHARS_REGEX.test(raw)) {
    return { ok: false, error: 'Tautan mengandung spasi atau karakter tidak aman' };
  }
  if (!/^https?:\/\/\S+$/i.test(raw)) {
    return { ok: false, error: 'Gunakan tautan yang diawali http:// atau https://' };
  }
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
      return { ok: false, error: 'Format tautan URL tidak valid' };
    }
  } catch {
    return { ok: false, error: 'Format tautan URL tidak valid' };
  }
  return { ok: true, value: raw };
};

// Validasi dan ambil basename nama berkas unggahan (maks. 100 karakter, bebas path traversal & karakter perintah).
const validateSafeFilename = (rawName, maxLen = LIMITS.FILENAME_MAX) => {
  const input = typeof rawName === 'string' ? rawName : '';
  if (/[\x00-\x1F\x7F]/.test(input)) { // eslint-disable-line no-control-regex
    return { ok: false, error: 'Nama berkas mengandung karakter kontrol yang tidak diizinkan.' };
  }
  const base = input.replace(/^.*[/\\]/, '').trim();
  if (!base) {
    return { ok: false, error: 'Nama berkas tidak valid.' };
  }
  if (base.length > maxLen) {
    return { ok: false, error: `Nama berkas maksimal ${maxLen} karakter.` };
  }
  if (base.includes('..') || UNSAFE_FILENAME_CHARS_REGEX.test(base)) {
    return { ok: false, error: 'Nama berkas mengandung karakter atau pola path yang tidak diizinkan.' };
  }
  return { ok: true, value: base };
};

const minHeightForCategory = (category) =>
  category === 'Jajaka' ? LIMITS.HEIGHT_MIN_JAJAKA : LIMITS.HEIGHT_MIN_MOJANG;

module.exports = {
  LIMITS,
  minHeightForCategory,
  EMAIL_REGEX,
  PASSWORD_CHARS_REGEX,
  PERSON_NAME_REGEX,
  PHONE_ID_REGEX,
  INTEGER_STRING_REGEX,
  WEIGHT_REGEX,
  PRESET_ID_REGEX,
  YEAR_4_REGEX,
  detectUnsafeText,
  validateSafeUrl,
  validateSafeFilename,
};
