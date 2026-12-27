import * as XLSX from 'xlsx'
import { sanitizeExcelCell } from './input-guards'
import { statusLabels } from './moka'
import { classifyEducation, normalizeDistrictName } from './moka-districts'
import { computeAgeYears, type MokaReportSummary } from './moka-reports'

function formatIsoDate(value?: string | null): string {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '-'
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  })
}

function ownerEmail(owner: MokaReportSummary['filteredApplications'][number]['owner']): string {
  return typeof owner === 'object' && owner ? owner.email : '-'
}

function safeSheetRows(rows: Array<Array<string | number>>): Array<Array<string | number>> {
  return rows.map((row) => row.map((cell) => sanitizeExcelCell(cell)))
}

export function exportMokaReportExcel(report: MokaReportSummary, eventYear = '2026'): string {
  const wb = XLSX.utils.book_new()
  const filterLabel =
    report.statusFilter === 'all' ? 'Semua status' : statusLabels[report.statusFilter]
  const printedDate = formatIsoDate(new Date().toISOString())

  const summaryRows: Array<Array<string | number>> = [
    ['LAPORAN & STATISTIK SELEKSI MOKA KABUPATEN BOGOR', '', '', ''],
    ['Tahun Acara', eventYear, 'Tanggal Ekspor', printedDate],
    ['Cakupan Filter', filterLabel, 'Total Pendaftar', report.totalCount],
    ['Kecamatan Terwakili', `${report.representedDistrictCount} / 40`, 'Belum Terwakili', report.unrepresentedDistrictCount],
    [],
    ['KESEIMBANGAN MOJANG & JAJAKA', 'Mojang', 'Jajaka', 'Total'],
    ...report.categoryBalance.map((row) => [row.label, row.mojang, row.jajaka, row.total]),
    [],
    ['DEMOGRAFI USIA', 'Mojang', 'Jajaka', 'Total'],
    ...report.ageDistribution.map((row) => [row.label, row.mojang, row.jajaka, row.total]),
  ]

  const wsSummary = XLSX.utils.aoa_to_sheet(safeSheetRows(summaryRows))
  wsSummary['!cols'] = [{ wch: 36 }, { wch: 16 }, { wch: 18 }, { wch: 18 }]
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan')

  const topMax = report.topDistricts[0]?.total ?? 0
  const districtSheetRows: Array<Array<string | number>> = [
    ['No', 'Kecamatan', 'Mojang', 'Jajaka', 'Total', 'Lolos', 'Menunggu', 'Tidak Lolos', 'Draft', 'Keterangan'],
    ...report.districtRows.map((row, idx) => [
      idx + 1,
      row.name,
      row.mojang,
      row.jajaka,
      row.total,
      row.accepted,
      row.pending,
      row.rejected,
      row.draft,
      row.total === 0
        ? 'Belum terwakili'
        : row.total === topMax
          ? 'Terbanyak'
          : 'Terwakili',
    ]),
  ]
  const wsDistricts = XLSX.utils.aoa_to_sheet(safeSheetRows(districtSheetRows))
  wsDistricts['!cols'] = [
    { wch: 5 },
    { wch: 22 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 11 },
    { wch: 12 },
    { wch: 8 },
    { wch: 18 },
  ]
  XLSX.utils.book_append_sheet(wb, wsDistricts, 'Distribusi 40 Kecamatan')

  const participantRows: Array<Array<string | number>> = [
    [
      'No',
      'ID Pendaftaran',
      'Nama Lengkap',
      'Kategori',
      'Email',
      'Telepon',
      'Usia (th)',
      'Kecamatan',
      'Kategori Pendidikan',
      'Detail Pendidikan',
      'Tinggi (cm)',
      'Berat (kg)',
      'Status Administrasi',
      'Tanggal Kirim',
    ],
    ...report.filteredApplications.map((app, idx) => [
      idx + 1,
      app.id.slice(0, 8).toUpperCase(),
      app.fullName || 'Belum diisi',
      app.category || '-',
      ownerEmail(app.owner),
      app.phone || '-',
      computeAgeYears(app.birthDate) ?? '-',
      normalizeDistrictName(app.district) || app.district || '-',
      classifyEducation(app.education),
      app.education || '-',
      app.height ?? '-',
      app.weight ?? '-',
      statusLabels[app.status || 'draft'] || 'Draft',
      formatIsoDate(app.submittedAt),
    ]),
  ]
  const wsParticipants = XLSX.utils.aoa_to_sheet(safeSheetRows(participantRows))
  wsParticipants['!cols'] = [
    { wch: 5 },
    { wch: 14 },
    { wch: 26 },
    { wch: 10 },
    { wch: 26 },
    { wch: 16 },
    { wch: 10 },
    { wch: 18 },
    { wch: 26 },
    { wch: 28 },
    { wch: 12 },
    { wch: 11 },
    { wch: 20 },
    { wch: 18 },
  ]
  XLSX.utils.book_append_sheet(wb, wsParticipants, 'Data Peserta')

  const acceptedApps = report.filteredApplications.filter((app) => app.status === 'accepted')
  const acceptedRows: Array<Array<string | number>> = [
    ['No', 'ID Pendaftaran', 'Nama Lengkap', 'Kategori', 'Kecamatan', 'Telepon', 'Pendidikan', 'Paraf Hadir'],
    ...acceptedApps.map((app, idx) => [
      idx + 1,
      app.id.slice(0, 8).toUpperCase(),
      app.fullName || 'Belum diisi',
      app.category || '-',
      normalizeDistrictName(app.district) || app.district || '-',
      app.phone || '-',
      app.education || '-',
      '',
    ]),
  ]
  const wsAccepted = XLSX.utils.aoa_to_sheet(safeSheetRows(acceptedRows))
  wsAccepted['!cols'] = [
    { wch: 5 },
    { wch: 14 },
    { wch: 26 },
    { wch: 10 },
    { wch: 18 },
    { wch: 16 },
    { wch: 28 },
    { wch: 16 },
  ]
  XLSX.utils.book_append_sheet(wb, wsAccepted, 'Peserta Lolos')

  const dateStamp = new Date().toISOString().slice(0, 10)
  const fileName = `Laporan-MOKA-Kabupaten-Bogor-${dateStamp}.xlsx`
  XLSX.writeFile(wb, fileName)
  return fileName
}
