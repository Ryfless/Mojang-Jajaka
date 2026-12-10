import type { Application, ApplicationStatus } from '@/types/moka'
import {
  BOGOR_DISTRICTS,
  EDUCATION_CATEGORIES,
  classifyEducation,
  normalizeDistrictName,
  type BogorDistrict,
  type EducationCategory,
} from './moka-districts'

export type ReportStatusFilter = 'all' | ApplicationStatus

export interface DistrictReportRow {
  name: BogorDistrict
  total: number
  mojang: number
  jajaka: number
  accepted: number
  pending: number
  rejected: number
  draft: number
}

export interface CategoryStageRow {
  key: 'total' | ApplicationStatus
  label: string
  total: number
  mojang: number
  jajaka: number
  mojangPct: number
  jajakaPct: number
}

export interface AgeDistributionRow {
  key: string
  label: string
  total: number
  mojang: number
  jajaka: number
}

export interface EducationDistributionRow {
  category: EducationCategory
  total: number
  mojang: number
  jajaka: number
  pct: number
}

export interface MokaReportSummary {
  statusFilter: ReportStatusFilter
  filteredApplications: Application[]
  totalCount: number
  mojangCount: number
  jajakaCount: number
  unassignedCategoryCount: number
  mojangPct: number
  jajakaPct: number
  districtRows: DistrictReportRow[]
  topDistricts: DistrictReportRow[]
  lowestActiveDistricts: DistrictReportRow[]
  emptyDistricts: DistrictReportRow[]
  representedDistrictCount: number
  unrepresentedDistrictCount: number
  unmappedDistrictCount: number
  categoryBalance: CategoryStageRow[]
  ageDistribution: AgeDistributionRow[]
  averageAge: number | null
  educationDistribution: EducationDistributionRow[]
}

export function computeAgeYears(birthDate?: string | null, referenceDate = new Date()): number | null {
  if (!birthDate) return null
  const parsed = new Date(birthDate)
  if (Number.isNaN(parsed.getTime())) return null
  let age = referenceDate.getFullYear() - parsed.getFullYear()
  const monthDiff = referenceDate.getMonth() - parsed.getMonth()
  if (monthDiff < 0 || (monthDiff === 0 && referenceDate.getDate() < parsed.getDate())) {
    age -= 1
  }
  return age >= 0 && age <= 100 ? age : null
}

function percentage(part: number, whole: number): number {
  if (!whole) return 0
  return Math.round((part / whole) * 100)
}

export function buildMokaReport(
  applications: Application[],
  statusFilter: ReportStatusFilter = 'all',
  referenceDate = new Date(),
): MokaReportSummary {
  const filteredApplications =
    statusFilter === 'all'
      ? applications
      : applications.filter((item) => (item.status || 'draft') === statusFilter)

  const totalCount = filteredApplications.length
  const mojangCount = filteredApplications.filter((item) => item.category === 'Mojang').length
  const jajakaCount = filteredApplications.filter((item) => item.category === 'Jajaka').length
  const unassignedCategoryCount = totalCount - mojangCount - jajakaCount

  const districtMap = new Map<BogorDistrict, DistrictReportRow>(
    BOGOR_DISTRICTS.map((name) => [
      name,
      {
        name,
        total: 0,
        mojang: 0,
        jajaka: 0,
        accepted: 0,
        pending: 0,
        rejected: 0,
        draft: 0,
      },
    ]),
  )

  let unmappedDistrictCount = 0

  for (const app of filteredApplications) {
    const district = normalizeDistrictName(app.district)
    if (!district) {
      unmappedDistrictCount += 1
      continue
    }
    const row = districtMap.get(district)!
    row.total += 1
    if (app.category === 'Mojang') row.mojang += 1
    if (app.category === 'Jajaka') row.jajaka += 1
    const st = app.status || 'draft'
    if (st === 'accepted') row.accepted += 1
    else if (st === 'pending') row.pending += 1
    else if (st === 'rejected') row.rejected += 1
    else row.draft += 1
  }

  const districtRows = Array.from(districtMap.values()).sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total
    return a.name.localeCompare(b.name, 'id')
  })

  const activeDistricts = districtRows.filter((row) => row.total > 0)
  const emptyDistricts = districtRows.filter((row) => row.total === 0)
  const maxDistrictCount = activeDistricts[0]?.total ?? 0
  const minActiveCount = activeDistricts.length
    ? activeDistricts[activeDistricts.length - 1].total
    : 0

  const topDistricts =
    maxDistrictCount > 0 ? activeDistricts.filter((row) => row.total === maxDistrictCount) : []
  const lowestActiveDistricts =
    minActiveCount > 0 ? activeDistricts.filter((row) => row.total === minActiveCount) : []

  const stageSpecs: Array<{ key: 'total' | ApplicationStatus; label: string }> = [
    { key: 'total', label: 'Total pendaftar' },
    { key: 'accepted', label: 'Lolos administrasi' },
    { key: 'pending', label: 'Menunggu verifikasi' },
    { key: 'rejected', label: 'Tidak lolos' },
    { key: 'draft', label: 'Draft' },
  ]

  const categoryBalance: CategoryStageRow[] = stageSpecs.map((stage) => {
    const subset =
      stage.key === 'total'
        ? filteredApplications
        : filteredApplications.filter((item) => (item.status || 'draft') === stage.key)
    const mojang = subset.filter((item) => item.category === 'Mojang').length
    const jajaka = subset.filter((item) => item.category === 'Jajaka').length
    const total = subset.length
    return {
      key: stage.key,
      label: stage.label,
      total,
      mojang,
      jajaka,
      mojangPct: percentage(mojang, total),
      jajakaPct: percentage(jajaka, total),
    }
  })

  const ageBuckets: AgeDistributionRow[] = [
    ...Array.from({ length: 8 }, (_, idx) => {
      const age = 17 + idx
      return { key: String(age), label: `${age} th`, total: 0, mojang: 0, jajaka: 0 }
    }),
    { key: 'other', label: 'Di luar 17-24', total: 0, mojang: 0, jajaka: 0 },
    { key: 'unknown', label: 'Belum diisi', total: 0, mojang: 0, jajaka: 0 },
  ]
  const ageMap = new Map(ageBuckets.map((row) => [row.key, row]))
  let ageSum = 0
  let ageValidCount = 0

  for (const app of filteredApplications) {
    const age = computeAgeYears(app.birthDate, referenceDate)
    let bucketKey = 'unknown'
    if (age !== null) {
      ageSum += age
      ageValidCount += 1
      bucketKey = age >= 17 && age <= 24 ? String(age) : 'other'
    }
    const row = ageMap.get(bucketKey)!
    row.total += 1
    if (app.category === 'Mojang') row.mojang += 1
    if (app.category === 'Jajaka') row.jajaka += 1
  }

  const ageDistribution = ageBuckets.filter((row) => {
    if (row.key === 'other' || row.key === 'unknown') return row.total > 0
    return true
  })

  const eduMap = new Map<EducationCategory, EducationDistributionRow>(
    EDUCATION_CATEGORIES.map((category) => [
      category,
      { category, total: 0, mojang: 0, jajaka: 0, pct: 0 },
    ]),
  )

  for (const app of filteredApplications) {
    const category = classifyEducation(app.education)
    const row = eduMap.get(category)!
    row.total += 1
    if (app.category === 'Mojang') row.mojang += 1
    if (app.category === 'Jajaka') row.jajaka += 1
  }

  const educationDistribution = Array.from(eduMap.values())
    .map((row) => ({ ...row, pct: percentage(row.total, totalCount) }))
    .sort((a, b) => b.total - a.total)

  return {
    statusFilter,
    filteredApplications,
    totalCount,
    mojangCount,
    jajakaCount,
    unassignedCategoryCount,
    mojangPct: percentage(mojangCount, totalCount),
    jajakaPct: percentage(jajakaCount, totalCount),
    districtRows,
    topDistricts,
    lowestActiveDistricts,
    emptyDistricts,
    representedDistrictCount: activeDistricts.length,
    unrepresentedDistrictCount: emptyDistricts.length,
    unmappedDistrictCount,
    categoryBalance,
    ageDistribution,
    averageAge: ageValidCount ? Math.round((ageSum / ageValidCount) * 10) / 10 : null,
    educationDistribution,
  }
}
