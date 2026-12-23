// Validasi dan normalisasi input formulir pendaftaran peserta (wizard langkah 01 & kirim langkah 03).
// Memakai: src/utils/httpError.js, src/constants/moka.constants.js; dipakai oleh: src/controllers/application.controller.js.
const HttpError = require('../utils/httpError');
const {
  BOGOR_DISTRICTS,
  EDUCATION_CATEGORIES,
  normalizeDistrictName,
  computeAgeYears,
} = require('../constants/moka.constants');

const PHONE_REGEX = /^[+\d\s()-]{8,40}$/;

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
  if (fullName !== null && fullName.length > 150) {
    errors.fullName = 'Nama lengkap maksimal 150 karakter';
  }

  const phone = isEmpty(body.phone) ? null : cleanText(body.phone);
  if (phone !== null) {
    const digits = phone.replace(/\D/g, '');
    if (phone.length > 40 || !PHONE_REGEX.test(phone) || digits.length < 8) {
      errors.phone = 'Format nomor telepon tidak valid (minimal 8 digit)';
    }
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
    const num = Number(body.height);
    if (!Number.isInteger(num) || num < 1 || num > 300) {
      errors.height = 'Tinggi badan harus bilangan bulat antara 1–300 cm';
    } else {
      height = num;
    }
  }

  let weight = null;
  if (!isEmpty(body.weight)) {
    const num = Number(body.weight);
    if (!Number.isFinite(num) || num < 25 || num > 250) {
      errors.weight = 'Berat badan harus berada antara 25–250 kg';
    } else {
      weight = Math.round(num * 10) / 10;
    }
  }

  let district = null;
  if (!isEmpty(body.district)) {
    const normalized = normalizeDistrictName(body.district);
    if (!normalized) {
      errors.district = `Kecamatan harus salah satu dari ${BOGOR_DISTRICTS.length} kecamatan Kabupaten Bogor`;
    } else {
      district = normalized;
    }
  }

  let education = null;
  if (!isEmpty(body.education)) {
    const rawEdu = cleanText(body.education);
    const matched = EDUCATION_CATEGORIES.find((cat) => cat.toLowerCase() === rawEdu.toLowerCase());
    if (!matched) {
      errors.education = `Pendidikan/aktivitas harus salah satu dari ${EDUCATION_CATEGORIES.length} kategori resmi`;
    } else {
      education = matched;
    }
  }

  const address = isEmpty(body.address) ? null : typeof body.address === 'string' ? body.address.trim() : '';
  if (address !== null && address.length > 1000) {
    errors.address = 'Alamat maksimal 1000 karakter';
  }

  if (Object.keys(errors).length) {
    throw new HttpError(400, 'Validasi formulir gagal', errors);
  }

  // Beri petunjuk tinggi minimum sesuai kategori tanpa memblokir penyimpanan draft.
  let heightAdvisory = null;
  if (category === 'Mojang' && height !== null && height < 165) {
    heightAdvisory = 'Petunjuk: tinggi minimum kategori Mojang adalah 165 cm.';
  } else if (category === 'Jajaka' && height !== null && height < 170) {
    heightAdvisory = 'Petunjuk: tinggi minimum kategori Jajaka adalah 170 cm.';
  }

  return {
    fullName,
    phone,
    category,
    birthDate,
    height,
    weight,
    district,
    education,
    address: address || null,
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
