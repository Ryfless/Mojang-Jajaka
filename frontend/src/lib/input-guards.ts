import type { KeyboardEvent } from 'react'

export const FIELD_LIMITS = {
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
  CHAT_MAX: 250,
  SEARCH_MAX: 60,
  LOCATION_MAX: 150,
  URL_MAX: 200,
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
  THEME_YEAR_MIN: 2024,
  THEME_YEAR_MAX: 2035,
  THEME_NOTE_MAX: 250,
  RETENTION_MIN: 1,
  RETENTION_MAX: 3650,
  FILENAME_MAX: 100,
} as const

export const EMAIL_REGEX = /^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/
export const PASSWORD_CHARS_REGEX = /^[A-Za-z0-9!@#%^*_\-+=.?]+$/
export const PERSON_NAME_REGEX = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ\s.,'-]*$/
export const PHONE_ID_REGEX = /^08\d{8,13}$/
export const WEIGHT_REGEX = /^\d{2,3}(?:\.\d)?$/
export const YEAR_4_REGEX = /^\d{4}$/

// eslint-disable-next-line no-control-regex
const CTRL_MULTILINE_REGEX = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/
// eslint-disable-next-line no-control-regex
const CTRL_SINGLELINE_REGEX = /[\x00-\x1F\x7F]/
const HTML_XSS_REGEX = /<|>|javascript:|vbscript:|data:text\/html|\bon[a-z]{3,20}\s*=/i
const SHELL_META_REGEX = /`|\||\$\(|\$\{|&&|\|\||\.\.\/|\.\.\\/
const COMMAND_SQL_REGEX =
  /\bUNION\s+(?:ALL\s+)?SELECT\b|'\s*(?:OR|AND)\s+['\d]+\s*=\s*['\d]+|;\s*(?:DROP|DELETE|INSERT|UPDATE|ALTER|CREATE|TRUNCATE|EXEC|rm|sh|bash|cmd|powershell|pwsh|curl|wget)\b/i
// eslint-disable-next-line no-control-regex
const UNSAFE_URL_CHARS_REGEX = /[\s\x00-\x1F\x7F<>'"`|$\\;]/g
// eslint-disable-next-line no-control-regex
const UNSAFE_FILENAME_CHARS_REGEX = /[<>'"`$;|&\x00-\x1F\x7F]/

export function detectUnsafeText(
  value: string,
  options: { multiline?: boolean; allowLeadingSign?: boolean } = {},
): string | null {
  if (!value) return null
  const { multiline = false, allowLeadingSign = false } = options
  const ctrlRegex = multiline ? CTRL_MULTILINE_REGEX : CTRL_SINGLELINE_REGEX
  if (ctrlRegex.test(value)) {
    return multiline
      ? 'mengandung karakter kontrol yang tidak diizinkan'
      : 'mengandung karakter baris baru atau karakter kontrol yang tidak diizinkan'
  }
  if (HTML_XSS_REGEX.test(value)) {
    return 'mengandung tag HTML atau pola skrip yang tidak diizinkan'
  }
  if (SHELL_META_REGEX.test(value) || COMMAND_SQL_REGEX.test(value)) {
    return 'mengandung karakter atau pola perintah yang tidak diizinkan'
  }
  if (!allowLeadingSign && /^[=+@]/.test(value.trimStart())) {
    return 'tidak boleh diawali karakter formula (=, +, atau @)'
  }
  return null
}

export function validateSafeFilename(rawName: string, maxLen: number = FIELD_LIMITS.FILENAME_MAX): string | null {
  if (!rawName) return 'Nama berkas tidak valid.'
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1F\x7F]/.test(rawName)) {
    return 'Nama berkas mengandung karakter kontrol yang tidak diizinkan.'
  }
  const base = rawName.replace(/^.*[/\\]/, '').trim()
  if (!base) return 'Nama berkas tidak valid.'
  if (base.length > maxLen) return `Nama berkas maksimal ${maxLen} karakter.`
  if (base.includes('..') || UNSAFE_FILENAME_CHARS_REGEX.test(base)) {
    return 'Nama berkas mengandung karakter atau pola path yang tidak diizinkan.'
  }
  return null
}

export function sanitizeEmailInput(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9._+\-@]/g, '')
    .slice(0, FIELD_LIMITS.EMAIL_MAX)
}

export function sanitizePasswordInput(raw: string): string {
  return raw
    .replace(/[^A-Za-z0-9!@#%^*_\-+=.?]/g, '')
    .slice(0, FIELD_LIMITS.PASSWORD_MAX)
}

export function sanitizePersonNameInput(raw: string): string {
  if (!raw) return ''
  const filtered = raw
    .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ\s.,'-]/g, '')
    .replace(/^[^A-Za-zÀ-ÖØ-öø-ÿ]+/, '')
  return filtered.slice(0, FIELD_LIMITS.NAME_MAX)
}

export function sanitizeDigitsInput(raw: string, maxDigits: number): string {
  return raw.replace(/\D/g, '').slice(0, maxDigits)
}

export function sanitizeWeightInput(raw: string): string {
  const normalized = raw.replace(/,/g, '.').replace(/[^0-9.]/g, '')
  if (!normalized) return ''
  const dotIdx = normalized.indexOf('.')
  if (dotIdx === -1) {
    return normalized.slice(0, 3)
  }
  const intPart = normalized.slice(0, dotIdx).slice(0, 3)
  const decPart = normalized.slice(dotIdx + 1).replace(/\./g, '').slice(0, 1)
  return intPart ? `${intPart}.${decPart}` : `0.${decPart}`
}

export function sanitizeSafeTextInput(
  raw: string,
  maxLen: number,
  options: { multiline?: boolean } = {},
): string {
  const { multiline = false } = options
  const ctrlRegex = multiline
    ? /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g // eslint-disable-line no-control-regex
    : /[\x00-\x1F\x7F]/g // eslint-disable-line no-control-regex

  let next = raw
    .replace(ctrlRegex, '')
    .replace(/[<>`|]/g, '')
    .replace(/\$\(/g, '$')
    .replace(/\$\{/g, '$')

  if (!multiline) {
    next = next.replace(/^[=+@\s]+/, (match) => match.replace(/[=+@]/g, ''))
  }
  return next.slice(0, maxLen)
}

export function sanitizeUrlInput(raw: string, maxLen: number = FIELD_LIMITS.URL_MAX): string {
  return raw.replace(UNSAFE_URL_CHARS_REGEX, '').slice(0, maxLen)
}

export function blockInvalidIntegerKeys(event: KeyboardEvent<HTMLInputElement>): void {
  if (['e', 'E', '+', '-', '.', ','].includes(event.key)) {
    event.preventDefault()
  }
}

export function blockInvalidDecimalKeys(event: KeyboardEvent<HTMLInputElement>): void {
  if (['e', 'E', '+', '-'].includes(event.key)) {
    event.preventDefault()
  }
}

function toIsoDateUTC(year: number, monthIndex: number, day: number): string {
  return new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10)
}

// Rentang tanggal lahir valid untuk usia tepat 17–24 tahun (sinkron dengan computeAgeYears).
export function getBirthDateBounds(refIso?: string | number | Date): { min: string; max: string } {
  const ref = refIso ? new Date(refIso) : new Date()
  const safeRef = Number.isNaN(ref.getTime()) ? new Date() : ref
  const y = safeRef.getUTCFullYear()
  const m = safeRef.getUTCMonth()
  const d = safeRef.getUTCDate()
  return {
    min: toIsoDateUTC(y - 25, m, d + 1),
    max: toIsoDateUTC(y - 17, m, d),
  }
}

// Netralkan Excel formula injection pada sel bertipe string (pertahankan placeholder tunggal '-').
export function sanitizeExcelCell<T>(value: T): T {
  if (typeof value !== 'string' || !value || value === '-') return value
  if (/^[=+@\t\r]/.test(value) || value.startsWith('-')) {
    return `'${value}` as T
  }
  return value
}

export function getMinHeightForCategory(category: string): number {
  return category === 'Jajaka' ? FIELD_LIMITS.HEIGHT_MIN_JAJAKA : FIELD_LIMITS.HEIGHT_MIN_MOJANG
}

export type ProfileFieldKey =
  | 'category'
  | 'fullName'
  | 'phone'
  | 'birthDate'
  | 'height'
  | 'weight'
  | 'education'
  | 'district'
  | 'address'
  | 'eligibility'

export const PROFILE_FIELD_ORDER: readonly ProfileFieldKey[] = [
  'category',
  'fullName',
  'phone',
  'birthDate',
  'height',
  'weight',
  'education',
  'district',
  'address',
  'eligibility',
]

export interface ProfileValidationInput {
  category: string
  fullName: string
  phone: string
  birthDate: string
  height: string
  weight: string
  education: string
  district: string
  address: string
  eligibility: boolean
}

export function validateProfileField(
  key: ProfileFieldKey,
  profile: ProfileValidationInput,
  options: { requireFilled: boolean; birthBounds: { min: string; max: string } },
): { error: string; instant: boolean } {
  const { requireFilled, birthBounds } = options
  const ok = { error: '', instant: false }

  switch (key) {
    case 'category': {
      if (!profile.category || !['Mojang', 'Jajaka'].includes(profile.category)) {
        return {
          error: requireFilled ? 'Pilih kategori Mojang atau Jajaka terlebih dahulu.' : '',
          instant: false,
        }
      }
      return ok
    }
    case 'fullName': {
      const trimmed = profile.fullName.trim().replace(/\s+/g, ' ')
      if (!trimmed) {
        return { error: requireFilled ? 'Nama lengkap wajib diisi.' : '', instant: false }
      }
      if (!PERSON_NAME_REGEX.test(trimmed)) {
        return {
          error: 'Nama lengkap hanya boleh berisi huruf dan tanda baca nama yang wajar.',
          instant: true,
        }
      }
      if (trimmed.length < FIELD_LIMITS.NAME_MIN) {
        return {
          error: `Nama lengkap minimal ${FIELD_LIMITS.NAME_MIN} karakter.`,
          instant: false,
        }
      }
      if (trimmed.length > FIELD_LIMITS.NAME_MAX) {
        return {
          error: `Nama lengkap maksimal ${FIELD_LIMITS.NAME_MAX} karakter.`,
          instant: true,
        }
      }
      return ok
    }
    case 'phone': {
      const val = profile.phone.trim()
      if (!val) {
        return { error: requireFilled ? 'Nomor telepon wajib diisi.' : '', instant: false }
      }
      if (!val.startsWith('0') || (val.length >= 2 && !val.startsWith('08'))) {
        return { error: 'Nomor telepon harus diawali angka 08.', instant: true }
      }
      if (val.length < FIELD_LIMITS.PHONE_MIN) {
        return {
          error: `Nomor telepon minimal ${FIELD_LIMITS.PHONE_MIN} digit angka (10–15 digit).`,
          instant: false,
        }
      }
      if (!PHONE_ID_REGEX.test(val)) {
        return {
          error: 'Nomor telepon harus diawali 08 dan terdiri dari 10–15 digit angka.',
          instant: true,
        }
      }
      return ok
    }
    case 'birthDate': {
      const val = profile.birthDate.trim()
      if (!val) {
        return { error: requireFilled ? 'Tanggal lahir wajib diisi.' : '', instant: false }
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        return { error: 'Format tanggal lahir tidak valid.', instant: true }
      }
      if (val < birthBounds.min || val > birthBounds.max) {
        return { error: 'Usia peserta wajib berada dalam rentang 17–24 tahun.', instant: true }
      }
      return ok
    }
    case 'height': {
      const val = profile.height.trim()
      if (!val) {
        return { error: requireFilled ? 'Tinggi badan wajib diisi.' : '', instant: false }
      }
      if (!profile.category) {
        return {
          error: 'Pilih kategori Mojang atau Jajaka di atas terlebih dahulu.',
          instant: true,
        }
      }
      const minH = getMinHeightForCategory(profile.category)
      if (!/^\d+$/.test(val)) {
        return {
          error: `Tinggi badan harus berupa angka bulat (${minH}–${FIELD_LIMITS.HEIGHT_MAX} cm).`,
          instant: true,
        }
      }
      const num = Number(val)
      if (num > FIELD_LIMITS.HEIGHT_MAX) {
        return {
          error: `Tinggi badan maksimal ${FIELD_LIMITS.HEIGHT_MAX} cm.`,
          instant: true,
        }
      }
      if (!val.startsWith('1') && !val.startsWith('2')) {
        return {
          error: `Tinggi badan kategori ${profile.category} minimal ${minH} cm.`,
          instant: true,
        }
      }
      if (val.length >= 3 && num < minH) {
        return {
          error: `Tinggi badan kategori ${profile.category} tidak boleh kurang dari ${minH} cm.`,
          instant: true,
        }
      }
      if (num < minH) {
        return {
          error: `Tinggi badan kategori ${profile.category} wajib ${minH}–${FIELD_LIMITS.HEIGHT_MAX} cm.`,
          instant: false,
        }
      }
      return ok
    }
    case 'weight': {
      const val = profile.weight.trim()
      if (!val) {
        return { error: requireFilled ? 'Berat badan wajib diisi.' : '', instant: false }
      }
      const num = Number(val)
      const intPart = val.split('.')[0]
      if (val.startsWith('0')) {
        return {
          error: `Berat badan minimal ${FIELD_LIMITS.WEIGHT_MIN} kg.`,
          instant: true,
        }
      }
      if (!Number.isNaN(num) && num > FIELD_LIMITS.WEIGHT_MAX) {
        return {
          error: `Berat badan maksimal ${FIELD_LIMITS.WEIGHT_MAX} kg.`,
          instant: true,
        }
      }
      if (intPart.startsWith('2') && intPart.length >= 2 && num < FIELD_LIMITS.WEIGHT_MIN) {
        return {
          error: `Berat badan tidak boleh kurang dari ${FIELD_LIMITS.WEIGHT_MIN} kg (rentang ${FIELD_LIMITS.WEIGHT_MIN}–${FIELD_LIMITS.WEIGHT_MAX} kg).`,
          instant: true,
        }
      }
      if (val.endsWith('.') || !WEIGHT_REGEX.test(val)) {
        return {
          error: 'Isi angka berat badan yang lengkap (contoh: 58 atau 58.5).',
          instant: false,
        }
      }
      if (num < FIELD_LIMITS.WEIGHT_MIN) {
        return {
          error: `Berat badan tidak boleh kurang dari ${FIELD_LIMITS.WEIGHT_MIN} kg (rentang ${FIELD_LIMITS.WEIGHT_MIN}–${FIELD_LIMITS.WEIGHT_MAX} kg).`,
          instant: false,
        }
      }
      return ok
    }
    case 'education': {
      if (!profile.education.trim()) {
        return {
          error: requireFilled ? 'Pilih pendidikan atau aktivitas saat ini.' : '',
          instant: false,
        }
      }
      return ok
    }
    case 'district': {
      if (!profile.district.trim()) {
        return {
          error: requireFilled ? 'Pilih kecamatan domisili di Kabupaten Bogor.' : '',
          instant: false,
        }
      }
      return ok
    }
    case 'address': {
      const trimmed = profile.address.trim()
      if (!trimmed) {
        return { error: requireFilled ? 'Alamat domisili wajib diisi.' : '', instant: false }
      }
      const unsafe = detectUnsafeText(trimmed, { multiline: true })
      if (unsafe) {
        return { error: `Alamat ${unsafe}.`, instant: true }
      }
      if (trimmed.length < 5) {
        return { error: 'Alamat domisili minimal 5 karakter.', instant: false }
      }
      if (trimmed.length > FIELD_LIMITS.ADDRESS_MAX) {
        return {
          error: `Alamat domisili maksimal ${FIELD_LIMITS.ADDRESS_MAX} karakter.`,
          instant: true,
        }
      }
      return ok
    }
    case 'eligibility': {
      if (!profile.eligibility && requireFilled) {
        return {
          error: 'Centang persetujuan persyaratan pendaftaran sebelum melanjutkan.',
          instant: false,
        }
      }
      return ok
    }
  }
}
