// Validasi dan normalisasi input formulir pendaftaran peserta (alur langkah 01 & kirim langkah 03).
// Memakai: src/utils/httpError.js, src/utils/inputGuard.js, src/constants/moka.constants.js; dipakai oleh: src/controllers/application.controller.js.
const HttpError = require('../utils/httpError');
const {
  BOGOR_DISTRICTS,
  EDUCATION_CATEGORIES,
  normalizeDistrictName,
  computeAgeYears,
} = require('../constants/moka.constants');
const {
  LIMITS,
  minHeightForCategory,
  PERSON_NAME_REGEX,
  PHONE_ID_REGEX,
  INTEGER_STRING_REGEX,
  WEIGHT_REGEX,
  detectUnsafeText,
} = require('../utils/inputGuard');

// Rapikan input string dan pangkas spasi berlebih.
const cleanText = (value) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '');

// Cek apakah string YYYY-MM-DD merupakan tanggal kalender nyata (bukan mis. 2004-02-31).
const isValidCalendarDate = (dateStr) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return false;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

// Cek apakah nilai dianggap kosong (undefined, null, atau string kosong).
const isEmpty = (value) => value === undefined || value === null || (typeof value === 'string' && !value.trim());

// Validasi data draft formulir pendaftaran; tiap field boleh kosong saat simpan bertahap, namun wajib valid bila diisi.
const validateSaveApplication = (body = {}) => {
  const errors = {};

  const fullName = isEmpty(body.fullName) ? null : cleanText(body.fullName);
  if (fullName !== null) {
    if (fullName.length < LIMITS.NAME_MIN || fullName.length > LIMITS.NAME_MAX) {
      errors.fullName = `Nama lengkap harus ${LIMITS.NAME_MIN}–${LIMITS.NAME_MAX} karakter`;
    } else if (!PERSON_NAME_REGEX.test(fullName)) {
      errors.fullName = 'Nama lengkap hanya boleh berisi huruf dan tanda baca nama yang wajar';
    }
  }

  const phone = isEmpty(body.phone) ? null : typeof body.phone === 'string' ? body.phone.trim() : String(body.phone);
  if (phone !== null && !PHONE_ID_REGEX.test(phone)) {
    errors.phone = 'Nomor telepon harus diawali 08 dan terdiri dari 10–15 digit angka';
  }

  const category = isEmpty(body.category) ? null : cleanText(body.category);
  if (category !== null && !['Mojang', 'Jajaka'].includes(category)) {
    errors.category = 'Pilih kategori Mojang atau Jajaka';
  }

  let birthDate = null;
  if (!isEmpty(body.birthDate)) {
    const rawDate = cleanText(body.birthDate);
    if (!isValidCalendarDate(rawDate)) {
      errors.birthDate = 'Format tanggal lahir tidak valid (gunakan YYYY-MM-DD)';
    } else {
      const age = computeAgeYears(rawDate);
      if (age === null || age < 17 || age > 24) {
        errors.birthDate = 'Usia peserta harus berada dalam rentang 17–24 tahun';
      } else {
        birthDate = rawDate;
      }
    }
  }

  let height = null;
  if (!isEmpty(body.height)) {
    if (!category && !errors.category) {
      errors.category = 'Pilih kategori Mojang atau Jajaka terlebih dahulu';
    }
    const minH = minHeightForCategory(category);
    const rawHeight = String(body.height).trim();
    const num = Number(rawHeight);
    if (
      !INTEGER_STRING_REGEX.test(rawHeight) ||
      rawHeight.length > 3 ||
      !Number.isInteger(num) ||
      num < minH ||
      num > LIMITS.HEIGHT_MAX
    ) {
      errors.height = category
        ? `Tinggi badan kategori ${category} wajib ${minH}–${LIMITS.HEIGHT_MAX} cm`
        : `Tinggi badan wajib ${LIMITS.HEIGHT_MIN_MOJANG}–${LIMITS.HEIGHT_MAX} cm (pilih kategori terlebih dahulu)`;
    } else {
      height = num;
    }
  }

  let weight = null;
  if (!isEmpty(body.weight)) {
    const rawWeight = String(body.weight).trim();
    const num = Number(rawWeight);
    if (
      !WEIGHT_REGEX.test(rawWeight) ||
      !Number.isFinite(num) ||
      num < LIMITS.WEIGHT_MIN ||
      num > LIMITS.WEIGHT_MAX
    ) {
      errors.weight = `Berat badan harus berada antara ${LIMITS.WEIGHT_MIN}–${LIMITS.WEIGHT_MAX} kg (maks. 1 angka desimal)`;
    } else {
      weight = Math.round(num * 10) / 10;
    }
  }

  let district = null;
  if (!isEmpty(body.district)) {
    const rawDistrict = typeof body.district === 'string' ? body.district.trim() : '';
    const unsafeDistrict = rawDistrict ? detectUnsafeText(rawDistrict, { multiline: false }) : null;
    if (rawDistrict.length > LIMITS.DISTRICT_MAX || unsafeDistrict) {
      errors.district = `Kecamatan tidak valid${unsafeDistrict ? ` (${unsafeDistrict})` : ''}`;
    } else {
      const normalized = normalizeDistrictName(rawDistrict);
      if (!normalized) {
        errors.district = `Kecamatan harus salah satu dari ${BOGOR_DISTRICTS.length} kecamatan Kabupaten Bogor`;
      } else {
        district = normalized;
      }
    }
  }

  let education = null;
  if (!isEmpty(body.education)) {
    const rawEdu = typeof body.education === 'string' ? body.education.trim().replace(/\s+/g, ' ') : '';
    const unsafeEdu = rawEdu ? detectUnsafeText(rawEdu, { multiline: false }) : null;
    if (rawEdu.length > LIMITS.EDUCATION_MAX || unsafeEdu) {
      errors.education = `Pendidikan/aktivitas tidak valid${unsafeEdu ? ` (${unsafeEdu})` : ''}`;
    } else {
      const matched = EDUCATION_CATEGORIES.find((cat) => cat.toLowerCase() === rawEdu.toLowerCase());
      if (!matched) {
        errors.education = `Pendidikan/aktivitas harus salah satu dari ${EDUCATION_CATEGORIES.length} kategori resmi`;
      } else {
        education = matched;
      }
    }
  }

  let address = null;
  if (!isEmpty(body.address)) {
    const rawAddress = typeof body.address === 'string' ? body.address.trim() : '';
    const unsafeAddress = detectUnsafeText(rawAddress, { multiline: true });
    if (rawAddress.length > LIMITS.ADDRESS_MAX) {
      errors.address = `Alamat maksimal ${LIMITS.ADDRESS_MAX} karakter`;
    } else if (unsafeAddress) {
      errors.address = `Alamat ${unsafeAddress}`;
    } else {
      address = rawAddress;
    }
  }

  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Validasi formulir gagal', errors);
  }

  // Advisory dinonaktifkan karena batas minimum 165/170 cm kini ditegakkan langsung.
  const heightAdvisory = null;

  return {
    fullName,
    phone,
    category,
    birthDate,
    height,
    weight,
    district,
    education,
    address,
    eligibility: body.eligibility === true,
    heightAdvisory,
  };
};

// Validasi konfirmasi deklarasi sebelum pendaftaran peserta dikunci & dikirim.
const validateSubmitApplication = (body = {}) => {
  if (body.declaration !== true) {
    throw new HttpError(400, 'Validasi pengiriman gagal', {
      declaration: 'Anda wajib mencentang deklarasi konfirmasi sebelum mengirim pendaftaran.',
    });
  }
  return { declaration: true };
};

module.exports = { isValidCalendarDate, validateSaveApplication, validateSubmitApplication };
