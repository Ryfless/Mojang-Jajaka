// Konstanta domain & helper tunggal MOKA (selaras dengan frontend/src/lib/{moka,moka-districts,theme}.ts).
// Dipakai oleh: validator, service, laporan, dan pengaturan tema pada Modul 3–8.

// Daftar resmi 40 kecamatan di Kabupaten Bogor.
const BOGOR_DISTRICTS = Object.freeze([
  'Babakan Madang',
  'Bojonggede',
  'Caringin',
  'Cariu',
  'Ciampea',
  'Ciawi',
  'Cibinong',
  'Cibungbulang',
  'Cigombong',
  'Cigudeg',
  'Cijeruk',
  'Cileungsi',
  'Ciomas',
  'Cisarua',
  'Ciseeng',
  'Citeureup',
  'Dramaga',
  'Gunung Putri',
  'Gunung Sindur',
  'Jasinga',
  'Jonggol',
  'Kemang',
  'Klapanunggal',
  'Leuwiliang',
  'Leuwisadeng',
  'Megamendung',
  'Nanggung',
  'Pamijahan',
  'Parung',
  'Parung Panjang',
  'Rancabungur',
  'Rumpin',
  'Sukajaya',
  'Sukamakmur',
  'Sukaraja',
  'Tajurhalang',
  'Tamansari',
  'Tanjungsari',
  'Tenjo',
  'Tenjolaya',
]);

// Daftar 7 kategori pendidikan/aktivitas peserta untuk formulir dan laporan statistik.
const EDUCATION_CATEGORIES = Object.freeze([
  'Pelajar SMA / SMK / MA',
  'Mahasiswa D3 / D4 / S1',
  'Mahasiswa Pascasarjana (S2 / S3)',
  'Karyawan / Pegawai',
  'Wiraswasta / Wirausaha',
  'Profesional / Kreator',
  'Lainnya',
]);

// Lookup normalisasi nama kecamatan tanpa spasi/tanda baca.
const DISTRICT_LOOKUP = new Map(
  BOGOR_DISTRICTS.map((name) => [name.toLowerCase().replace(/[^a-z0-9]/g, ''), name]),
);

// Normalisasi teks kecamatan (mis. 'Kec. Cibinong') menjadi nama resmi dari 40 kecamatan.
const normalizeDistrictName = (raw) => {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^kecamatan\s+/i, '')
    .replace(/^kec\.?\s+/i, '')
    .replace(/[^a-z0-9]/g, '');
  if (!cleaned) return null;
  return DISTRICT_LOOKUP.get(cleaned) || null;
};

// Kelompokkan input pendidikan bebas menjadi salah satu dari 7 kategori resmi.
const classifyEducation = (raw) => {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return 'Lainnya';
  const trimmed = raw.trim();
  const exact = EDUCATION_CATEGORIES.find((cat) => cat.toLowerCase() === trimmed.toLowerCase());
  if (exact) return exact;

  const lower = trimmed.toLowerCase();
  if (/(pascasarjana|\bs2\b|\bs3\b|magister|doktor)/.test(lower)) {
    return 'Mahasiswa Pascasarjana (S2 / S3)';
  }
  if (/(mahasiswa|mahasiswi|\bd3\b|\bd4\b|\bs1\b|kuliah|sarjana|diploma|universitas|institut|politeknik)/.test(lower)) {
    return 'Mahasiswa D3 / D4 / S1';
  }
  if (/(pelajar|siswa|siswi|\bsma\b|\bsmk\b|\bma\b|sekolah menengah)/.test(lower)) {
    return 'Pelajar SMA / SMK / MA';
  }
  if (/(wiraswasta|wirausaha|pengusaha|bisnis|umkm|owner)/.test(lower)) {
    return 'Wiraswasta / Wirausaha';
  }
  if (/(karyawan|pegawai|staff|staf|asn|pns|bumn|pekerja)/.test(lower)) {
    return 'Karyawan / Pegawai';
  }
  if (/(kreator|seniman|penggiat|freelance|profesional|desainer|jurnalis|guru|dosen)/.test(lower)) {
    return 'Profesional / Kreator';
  }
  return 'Lainnya';
};

// 6 jenis slot unggah dokumen (5 wajib + 1 opsional sertifikat).
const UPLOAD_DOCUMENT_KINDS = Object.freeze([
  'portrait',
  'fullBody',
  'closeUp',
  'identity',
  'cv',
  'certificate',
]);

// 5 jenis dokumen wajib untuk submit pendaftaran & verifikasi keputusan Lolos.
const REQUIRED_DOCUMENT_KINDS = Object.freeze([
  'portrait',
  'fullBody',
  'closeUp',
  'identity',
  'cv',
]);

// Daftar 3 template unduhan resmi (default fallback bila belum diubah di settings).
const DOWNLOAD_TEMPLATES = Object.freeze([
  {
    key: 'parentPermission',
    name: 'Surat izin orang tua',
    description: 'Unduh dokumen contoh untuk referensi. Tidak perlu diunggah kembali.',
    defaultUrl: '/templates/surat-izin-orang-tua-dummy.pdf',
    settingsField: 'parent_permission_template',
    uploadRequired: false,
  },
  {
    key: 'registrationForm',
    name: 'Formulir pendaftaran',
    description: 'Unduh dokumen contoh untuk referensi. Tidak perlu diunggah kembali.',
    defaultUrl: '/templates/formulir-pendaftaran-dummy.pdf',
    settingsField: 'registration_form_template',
    uploadRequired: false,
  },
  {
    key: 'cv',
    name: 'Template CV',
    description: 'Unduh template CV terlebih dahulu bila belum memiliki format, isi riwayat diri, lalu unggah kembali.',
    defaultUrl: '/templates/template-cv-dummy.pdf',
    settingsField: 'cv_template',
    uploadRequired: true,
  },
]);

// Konfigurasi tema bawaan portal MOKA.
const DEFAULT_THEME = Object.freeze({
  presetId: 'burgundy-sunda',
  brand: '#810b38',
  cocoa: '#541a1a',
  canvas: '#f1e2d1',
  paper: '#fbf6f0',
  accent: '#dcc3aa',
  logoUrl: '/images/logo-moka.png',
  coverUrl: '/images/Cover.png',
  eventYear: '2026',
});

// 4 preset palet warna resmi yang tersedia pada CMS Panitia.
const THEME_PRESETS = Object.freeze([
  {
    id: 'burgundy-sunda',
    name: 'Burgundy Sunda (Bawaan)',
    description: 'Palet seremonial merah marun, krem hangat, dan cokelat cocoa.',
    brand: '#810b38',
    cocoa: '#541a1a',
    canvas: '#f1e2d1',
    paper: '#fbf6f0',
    accent: '#dcc3aa',
  },
  {
    id: 'zamrud-bogor',
    name: 'Zamrud Pajajaran',
    description: 'Nuansa hijau rimbun Kebun Raya dengan latar gading lembut.',
    brand: '#1b5e43',
    cocoa: '#173329',
    canvas: '#eaece4',
    paper: '#f8faf6',
    accent: '#c5d1bf',
  },
  {
    id: 'biru-keraton',
    name: 'Nila Pakuan',
    description: 'Biru indigo elegan berpadu krem keperakan yang tenang.',
    brand: '#1f4b78',
    cocoa: '#19293e',
    canvas: '#e8edf2',
    paper: '#f7f9fc',
    accent: '#c3cfdd',
  },
  {
    id: 'soga-klasik',
    name: 'Soga Batik Klasik',
    description: 'Cokelat soga hangat dan emas kuno bernuansa tradisional.',
    brand: '#8f4719',
    cocoa: '#3d2417',
    canvas: '#f2e8dc',
    paper: '#fcf8f3',
    accent: '#dcc3a5',
  },
]);

// Pastikan warna hex berbentuk #rrggbb atau kembalikan nilai fallback.
const normalizeHex = (value, fallback) => {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : fallback;
};

// Pastikan URL gambar hanya berupa path lokal aman, https/http, atau data:image/.
const sanitizeImageUrl = (url, fallback) => {
  if (typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  return /^(?:\/(?!\/)|https?:\/\/|data:image\/)/.test(trimmed) ? trimmed : fallback;
};

// Gabungkan tema parsial dengan nilai default agar seluruh properti tema selalu lengkap & valid.
const resolveTheme = (partial = {}) => {
  const input = partial && typeof partial === 'object' ? partial : {};
  return {
    presetId: typeof input.presetId === 'string' && input.presetId.trim() ? input.presetId.trim() : DEFAULT_THEME.presetId,
    brand: normalizeHex(input.brand, DEFAULT_THEME.brand),
    cocoa: normalizeHex(input.cocoa, DEFAULT_THEME.cocoa),
    canvas: normalizeHex(input.canvas, DEFAULT_THEME.canvas),
    paper: normalizeHex(input.paper, DEFAULT_THEME.paper),
    accent: normalizeHex(input.accent, DEFAULT_THEME.accent),
    logoUrl: sanitizeImageUrl(input.logoUrl, DEFAULT_THEME.logoUrl),
    coverUrl: sanitizeImageUrl(input.coverUrl, DEFAULT_THEME.coverUrl),
    eventYear: (typeof input.eventYear === 'string' ? input.eventYear.trim().slice(0, 16) : '') || DEFAULT_THEME.eventYear,
  };
};

// Hitung usia dalam tahun penuh berdasarkan tanggal lahir (YYYY-MM-DD) terhadap refDate.
const computeAgeYears = (birthDate, refDate = new Date()) => {
  if (!birthDate) return null;
  const parsed = birthDate instanceof Date ? birthDate : new Date(`${String(birthDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;

  let age = refDate.getUTCFullYear() - parsed.getUTCFullYear();
  const monthDiff = refDate.getUTCMonth() - parsed.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && refDate.getUTCDate() < parsed.getUTCDate())) {
    age -= 1;
  }
  return age;
};

module.exports = {
  BOGOR_DISTRICTS,
  EDUCATION_CATEGORIES,
  normalizeDistrictName,
  classifyEducation,
  UPLOAD_DOCUMENT_KINDS,
  REQUIRED_DOCUMENT_KINDS,
  DOWNLOAD_TEMPLATES,
  DEFAULT_THEME,
  THEME_PRESETS,
  resolveTheme,
  computeAgeYears,
};
