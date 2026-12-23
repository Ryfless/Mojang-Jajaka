// Logika agregasi Laporan & Statistik 40 kecamatan Kab. Bogor (selaras frontend/src/lib/moka-reports.ts).
// Dipanggil oleh: src/controllers/extra.controller.js; memakai: db.js, mokaMapper.js, moka.constants.js.
const db = require('../config/db');
const { mapApplication } = require('../utils/mokaMapper');
const {
  BOGOR_DISTRICTS,
  EDUCATION_CATEGORIES,
  normalizeDistrictName,
  classifyEducation,
  computeAgeYears,
} = require('../constants/moka.constants');

// Hitung persentase bulat aman dari pembagian nol.
const percentage = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

// Hitung ringkasan laporan lengkap (keseimbangan Mojang/Jajaka, usia 17-24, 7 pendidikan, 40 kecamatan).
const buildMokaReport = (applications = [], statusFilter = 'all', referenceDate = new Date()) => {
  const filteredApplications =
    statusFilter === 'all'
      ? applications
      : applications.filter((item) => (item.status || 'draft') === statusFilter);

  const totalCount = filteredApplications.length;
  const mojangCount = filteredApplications.filter((item) => item.category === 'Mojang').length;
  const jajakaCount = filteredApplications.filter((item) => item.category === 'Jajaka').length;
  const unassignedCategoryCount = totalCount - mojangCount - jajakaCount;

  const districtMap = new Map(
    BOGOR_DISTRICTS.map((name) => [
      name,
      { name, total: 0, mojang: 0, jajaka: 0, accepted: 0, pending: 0, rejected: 0, draft: 0 },
    ]),
  );

  let unmappedDistrictCount = 0;
  for (const app of filteredApplications) {
    const district = normalizeDistrictName(app.district);
    if (!district) {
      unmappedDistrictCount += 1;
      continue;
    }
    const row = districtMap.get(district);
    row.total += 1;
    if (app.category === 'Mojang') row.mojang += 1;
    if (app.category === 'Jajaka') row.jajaka += 1;
    const st = app.status || 'draft';
    if (row[st] !== undefined) row[st] += 1;
  }

  const districtRows = Array.from(districtMap.values()).sort((a, b) =>
    b.total !== a.total ? b.total - a.total : a.name.localeCompare(b.name, 'id'),
  );
  const activeDistricts = districtRows.filter((row) => row.total > 0);
  const emptyDistricts = districtRows.filter((row) => row.total === 0);
  const maxDistrictCount = activeDistricts[0]?.total ?? 0;
  const minActiveCount = activeDistricts.length ? activeDistricts[activeDistricts.length - 1].total : 0;

  const stageSpecs = [
    { key: 'total', label: 'Total pendaftar' },
    { key: 'accepted', label: 'Lolos administrasi' },
    { key: 'pending', label: 'Menunggu verifikasi' },
    { key: 'rejected', label: 'Tidak lolos' },
    { key: 'draft', label: 'Draft' },
  ];
  const categoryBalance = stageSpecs.map((stage) => {
    const subset =
      stage.key === 'total'
        ? filteredApplications
        : filteredApplications.filter((item) => (item.status || 'draft') === stage.key);
    const mojang = subset.filter((item) => item.category === 'Mojang').length;
    const jajaka = subset.filter((item) => item.category === 'Jajaka').length;
    return {
      key: stage.key,
      label: stage.label,
      total: subset.length,
      mojang,
      jajaka,
      mojangPct: percentage(mojang, subset.length),
      jajakaPct: percentage(jajaka, subset.length),
    };
  });

  const ageBuckets = [
    ...Array.from({ length: 8 }, (_, idx) => {
      const age = 17 + idx;
      return { key: String(age), label: `${age} th`, total: 0, mojang: 0, jajaka: 0 };
    }),
    { key: 'other', label: 'Di luar 17-24', total: 0, mojang: 0, jajaka: 0 },
    { key: 'unknown', label: 'Belum diisi', total: 0, mojang: 0, jajaka: 0 },
  ];
  const ageMap = new Map(ageBuckets.map((row) => [row.key, row]));
  let ageSum = 0;
  let ageValidCount = 0;

  for (const app of filteredApplications) {
    const age = computeAgeYears(app.birthDate, referenceDate);
    let bucketKey = 'unknown';
    if (age !== null && age >= 0 && age <= 100) {
      ageSum += age;
      ageValidCount += 1;
      bucketKey = age >= 17 && age <= 24 ? String(age) : 'other';
    }
    const row = ageMap.get(bucketKey);
    row.total += 1;
    if (app.category === 'Mojang') row.mojang += 1;
    if (app.category === 'Jajaka') row.jajaka += 1;
  }

  const ageDistribution = ageBuckets.filter((row) =>
    row.key === 'other' || row.key === 'unknown' ? row.total > 0 : true,
  );

  const eduMap = new Map(
    EDUCATION_CATEGORIES.map((category) => [category, { category, total: 0, mojang: 0, jajaka: 0, pct: 0 }]),
  );
  for (const app of filteredApplications) {
    const category = classifyEducation(app.education);
    const row = eduMap.get(category);
    row.total += 1;
    if (app.category === 'Mojang') row.mojang += 1;
    if (app.category === 'Jajaka') row.jajaka += 1;
  }
  const educationDistribution = Array.from(eduMap.values())
    .map((row) => ({ ...row, pct: percentage(row.total, totalCount) }))
    .sort((a, b) => b.total - a.total);

  return {
    statusFilter,
    totalCount,
    mojangCount,
    jajakaCount,
    unassignedCategoryCount,
    mojangPct: percentage(mojangCount, totalCount),
    jajakaPct: percentage(jajakaCount, totalCount),
    districtRows,
    topDistricts: maxDistrictCount > 0 ? activeDistricts.filter((r) => r.total === maxDistrictCount) : [],
    lowestActiveDistricts: minActiveCount > 0 ? activeDistricts.filter((r) => r.total === minActiveCount) : [],
    emptyDistricts,
    representedDistrictCount: activeDistricts.length,
    unrepresentedDistrictCount: emptyDistricts.length,
    unmappedDistrictCount,
    categoryBalance,
    ageDistribution,
    averageAge: ageValidCount ? Math.round((ageSum / ageValidCount) * 10) / 10 : null,
    educationDistribution,
    acceptedApplications: filteredApplications.filter((a) => a.status === 'accepted'),
  };
};

// Ambil data seluruh aplikasi dari database lalu bangun laporan statistik real-time untuk CMS/Export.
const getCommitteeReport = async (statusFilter = 'all') => {
  const { rows } = await db.query(
    `SELECT a.*, u.name AS owner_name, u.email AS owner_email, u.role AS owner_role
     FROM applications a
     JOIN users u ON u.id = a.owner_id
     ORDER BY a.submitted_at DESC NULLS LAST, a.updated_at DESC`,
  );
  const applications = rows.map((row) =>
    mapApplication(row, {
      id: row.owner_id,
      name: row.owner_name,
      email: row.owner_email,
      role: row.owner_role || 'participant',
    }),
  );
  const report = buildMokaReport(applications, statusFilter);
  return { ...report, generatedAt: new Date().toISOString() };
};

module.exports = { buildMokaReport, getCommitteeReport };
