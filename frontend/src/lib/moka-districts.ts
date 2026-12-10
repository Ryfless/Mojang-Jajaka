export const BOGOR_DISTRICTS = [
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
] as const

export type BogorDistrict = (typeof BOGOR_DISTRICTS)[number]

export const EDUCATION_CATEGORIES = [
  'Pelajar SMA / SMK / MA',
  'Mahasiswa D3 / D4 / S1',
  'Mahasiswa Pascasarjana (S2 / S3)',
  'Karyawan / Pegawai',
  'Wiraswasta / Wirausaha',
  'Profesional / Kreator',
  'Lainnya',
] as const

export type EducationCategory = (typeof EDUCATION_CATEGORIES)[number]

const DISTRICT_LOOKUP = new Map<string, BogorDistrict>(
  BOGOR_DISTRICTS.map((name) => [name.toLowerCase().replace(/[^a-z0-9]/g, ''), name]),
)

export function normalizeDistrictName(raw?: string | null): BogorDistrict | null {
  if (!raw) return null
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^kecamatan\s+/i, '')
    .replace(/^kec\.?\s+/i, '')
    .replace(/[^a-z0-9]/g, '')
  if (!cleaned) return null
  return DISTRICT_LOOKUP.get(cleaned) ?? null
}

export function classifyEducation(raw?: string | null): EducationCategory {
  if (!raw || !raw.trim()) return 'Lainnya'
  const trimmed = raw.trim()
  const exact = EDUCATION_CATEGORIES.find(
    (category) => category.toLowerCase() === trimmed.toLowerCase(),
  )
  if (exact) return exact

  const lower = trimmed.toLowerCase()
  if (/(pascasarjana|\bs2\b|\bs3\b|magister|doktor)/.test(lower)) {
    return 'Mahasiswa Pascasarjana (S2 / S3)'
  }
  if (/(mahasiswa|mahasiswi|\bd3\b|\bd4\b|\bs1\b|kuliah|sarjana|diploma|universitas|institut|politeknik)/.test(lower)) {
    return 'Mahasiswa D3 / D4 / S1'
  }
  if (/(pelajar|siswa|siswi|\bsma\b|\bsmk\b|\bma\b|sekolah menengah)/.test(lower)) {
    return 'Pelajar SMA / SMK / MA'
  }
  if (/(wiraswasta|wirausaha|pengusaha|bisnis|umkm|owner)/.test(lower)) {
    return 'Wiraswasta / Wirausaha'
  }
  if (/(karyawan|pegawai|staff|staf|asn|pns|bumn|pekerja)/.test(lower)) {
    return 'Karyawan / Pegawai'
  }
  if (/(kreator|seniman|penggiat|freelance|profesional|desainer|jurnalis|guru|dosen)/.test(lower)) {
    return 'Profesional / Kreator'
  }
  return 'Lainnya'
}
