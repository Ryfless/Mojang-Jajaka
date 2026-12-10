import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  MapPin,
  Search,
  Users,
  X,
} from 'lucide-react'
import { statusLabels } from '@/lib/moka'
import { exportMokaReportExcel } from '@/lib/moka-export'
import { buildMokaReport, type ReportStatusFilter } from '@/lib/moka-reports'
import { PageTitle } from './participant'
import { dateLabel, type WorkspaceData } from './types'
import { Button, Input, Panel, Select, Text } from './ui'

type DistrictViewMode = 'all' | 'active' | 'empty'

export default function CommitteeReports({
  data,
  notify,
}: {
  data: WorkspaceData
  notify: (message: string) => void
}) {
  const [statusFilter, setStatusFilter] = useState<ReportStatusFilter>('all')
  const [districtView, setDistrictView] = useState<DistrictViewMode>('all')
  const [districtSearch, setDistrictSearch] = useState('')
  const [showAllEmptyNames, setShowAllEmptyNames] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportingExcel, setExportingExcel] = useState(false)
  const exportRef = useRef<HTMLDivElement>(null)

  const eventYear = data.settings.theme?.eventYear || data.settings.eventYear || '2026'
  const report = useMemo(
    () => buildMokaReport(data.applications, statusFilter),
    [data.applications, statusFilter],
  )

  useEffect(() => {
    if (!exportOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(event.target as Node)) {
        setExportOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [exportOpen])

  const visibleDistricts = useMemo(() => {
    const q = districtSearch.trim().toLowerCase()
    return report.districtRows.filter((row) => {
      if (districtView === 'active' && row.total === 0) return false
      if (districtView === 'empty' && row.total > 0) return false
      if (q && !row.name.toLowerCase().includes(q)) return false
      return true
    })
  }, [report.districtRows, districtView, districtSearch])

  const maxDistrictCount = Math.max(1, report.districtRows[0]?.total ?? 1)
  const maxStageCount = Math.max(
    1,
    ...report.categoryBalance.filter((row) => row.key !== 'total').map((row) => row.total),
  )
  const maxAgeCount = Math.max(1, ...report.ageDistribution.map((row) => row.total))
  const maxEduCount = Math.max(1, ...report.educationDistribution.map((row) => row.total))

  const filterLabel =
    statusFilter === 'all' ? 'Semua status pendaftaran' : statusLabels[statusFilter]

  function handleExportExcel() {
    setExportingExcel(true)
    try {
      const fileName = exportMokaReportExcel(report, eventYear)
      setExportOpen(false)
      notify(`Laporan Excel berhasil diunduh (${fileName}).`)
    } catch (e) {
      notify((e as Error).message || 'Gagal mengekspor file Excel.')
    } finally {
      setExportingExcel(false)
    }
  }

  function handleExportPdf() {
    setExportOpen(false)
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        window.print()
      }, 120)
    })
  }

  const topDistrictLabel = report.topDistricts.length
    ? report.topDistricts.length <= 2
      ? report.topDistricts.map((d) => d.name).join(', ')
      : `${report.topDistricts[0].name} (+${report.topDistricts.length - 1} lainnya)`
    : 'Belum ada pendaftar'

  const lowestDistrictLabel = report.lowestActiveDistricts.length
    ? report.lowestActiveDistricts.length <= 2
      ? report.lowestActiveDistricts.map((d) => d.name).join(', ')
      : `${report.lowestActiveDistricts[0].name} (+${report.lowestActiveDistricts.length - 1} lainnya)`
    : 'Belum ada pendaftar'

  return (
    <div className="report-print-root">
      <div className="mb-6 hidden border-b-2 border-cocoa pb-4 print:block">
        <div className="flex items-end justify-between gap-4">
          <div>
            <Text className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brand">
              MOJANG JAJAKA KABUPATEN BOGOR {eventYear}
            </Text>
            <Text as="h1" className="mt-1 font-serif text-2xl text-cocoa">
              Laporan & Statistik Pendaftaran Peserta
            </Text>
          </div>
          <div className="text-right text-[10px] text-muted">
            <Text>Cakupan: {filterLabel}</Text>
            <Text>Dicetak: {dateLabel(new Date().toISOString(), true)}</Text>
          </div>
        </div>
      </div>

      <div className="print:hidden">
        <PageTitle
          title="Laporan & statistik"
          description="Pantau sebaran 40 kecamatan Kabupaten Bogor, keseimbangan pendaftar Mojang dan Jajaka, serta demografi usia dan pendidikan."
        >
          <div ref={exportRef} className="relative z-20 flex flex-col items-end">
            <Button
              aria-expanded={exportOpen}
              aria-haspopup="menu"
              onClick={() => setExportOpen((prev) => !prev)}
              className="min-w-36 !justify-between"
            >
              <span className="inline-flex items-center gap-2">
                <Download size={16} />
                Export
              </span>
              <ChevronDown
                size={15}
                className={`transition-transform duration-200 ease-out ${exportOpen ? 'rotate-180' : ''}`}
              />
            </Button>

            <div
              role="menu"
              aria-label="Pilihan format export laporan"
              className={`absolute right-0 top-[calc(100%+6px)] grid w-64 transition-[grid-template-rows,opacity,transform] duration-200 ease-out ${
                exportOpen
                  ? 'pointer-events-auto translate-y-0 grid-rows-[1fr] opacity-100'
                  : 'pointer-events-none -translate-y-1 grid-rows-[0fr] opacity-0'
              }`}
            >
              <div className="min-h-0 overflow-hidden rounded-xl border border-line bg-paper shadow-lg">
                <div className="border-b border-line/70 bg-canvas/45 px-3.5 py-2.5">
                  <Text className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                    Pilih format unduhan
                  </Text>
                  <Text className="mt-0.5 text-[11px] text-ink">
                    Mengikuti filter: {filterLabel}
                  </Text>
                </div>
                <div className="divide-y divide-line/60 p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    disabled={exportingExcel}
                    onClick={handleExportExcel}
                    className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-canvas disabled:opacity-50"
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-success/10 text-success">
                      <FileSpreadsheet size={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-ink">
                        {exportingExcel ? 'Menyiapkan Excel...' : 'Export Excel (.xlsx)'}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-muted">
                        4 sheet: Ringkasan, 40 Kecamatan, Data, Lolos
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleExportPdf}
                    className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-canvas"
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand">
                      <FileText size={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-ink">
                        Export PDF (Siap cetak)
                      </span>
                      <span className="mt-0.5 block text-[10px] text-muted">
                        Laporan resmi lengkap dengan grafik & tabel
                      </span>
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </PageTitle>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper px-5 py-3.5 print:hidden">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <Users size={15} className="text-brand" />
            <span className="tabular-nums">{report.totalCount}</span> peserta tercakup
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-brand" />
            Mojang: <strong className="tabular-nums text-ink">{report.mojangCount}</strong> (
            {report.mojangPct}%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-jajaka" />
            Jajaka: <strong className="tabular-nums text-ink">{report.jajakaCount}</strong> (
            {report.jajakaPct}%)
          </span>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="report-status-filter" className="text-xs text-muted">
            Filter status
          </label>
          <Select
            id="report-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ReportStatusFilter)}
            className="!min-h-9 !w-48 !py-1.5 !text-xs"
          >
            <option value="all">Semua status</option>
            <option value="pending">Menunggu verifikasi</option>
            <option value="accepted">Lolos administrasi</option>
            <option value="rejected">Tidak lolos</option>
            <option value="draft">Draft</option>
          </Select>
        </div>
      </div>

      <div className="mb-7 grid gap-6 lg:grid-cols-[1.15fr_1fr]">
        <Panel className="flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Text as="h2" className="font-serif text-xl">
                  Keseimbangan pendaftar Mojang & Jajaka
                </Text>
                <Text className="mt-1 text-xs leading-6 text-muted">
                  Perbandingan proporsi Mojang dan Jajaka pada total pendaftaran serta tiap tahap
                  seleksi.
                </Text>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-brand" />
                  Mojang
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-jajaka" />
                  Jajaka
                </span>
              </div>
            </div>

            <div className="mt-5 rounded-xl border border-line bg-canvas/45 p-4">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-brand">
                  Mojang · {report.mojangCount} ({report.mojangPct}%)
                </span>
                <span className="font-semibold text-jajaka">
                  Jajaka · {report.jajakaCount} ({report.jajakaPct}%)
                </span>
              </div>
              <div
                role="img"
                aria-label={`Proporsi Mojang ${report.mojangPct} persen dan Jajaka ${report.jajakaPct} persen`}
                className="flex h-4 w-full overflow-hidden rounded-md bg-line/70"
              >
                {report.totalCount > 0 && (
                  <>
                    <div
                      className="h-full bg-brand transition-all duration-200"
                      style={{ width: `${report.mojangPct}%` }}
                    />
                    <div
                      className="h-full bg-jajaka transition-all duration-200"
                      style={{ width: `${report.jajakaPct}%` }}
                    />
                  </>
                )}
              </div>
              {report.unassignedCategoryCount > 0 && (
                <Text className="mt-2 text-[10px] text-muted">
                  {report.unassignedCategoryCount} akun draft belum memilih kategori.
                </Text>
              )}
            </div>

            <div className="mt-5 space-y-3.5">
              {report.categoryBalance
                .filter((row) => row.key !== 'total')
                .map((row) => (
                  <div key={row.key}>
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-ink">{row.label}</span>
                      <span className="tabular-nums text-[11px] text-muted">
                        Mojang <strong className="text-brand">{row.mojang}</strong> · Jajaka{' '}
                        <strong className="text-jajaka">{row.jajaka}</strong> ({row.total})
                      </span>
                    </div>
                    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-canvas">
                      {row.total > 0 && (
                        <>
                          <div
                            className="h-full bg-brand"
                            style={{ width: `${(row.mojang / maxStageCount) * 100}%` }}
                          />
                          <div
                            className="h-full bg-jajaka"
                            style={{ width: `${(row.jajaka / maxStageCount) * 100}%` }}
                          />
                        </>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </Panel>

        <div className="space-y-6">
          <Panel>
            <div className="flex items-start justify-between gap-3">
              <div>
                <Text as="h2" className="font-serif text-xl">
                  Demografi usia
                </Text>
                <Text className="mt-1 text-xs text-muted">
                  Sebaran usia pendaftar berdasarkan tanggal lahir (rentang 17 sampai 24 tahun).
                </Text>
              </div>
              {report.averageAge !== null && (
                <Text className="shrink-0 text-xs font-medium tabular-nums text-ink">
                  Rata-rata {report.averageAge} th
                </Text>
              )}
            </div>
            <div className="mt-5 grid grid-cols-4 gap-3 sm:grid-cols-8">
              {report.ageDistribution.map((row) => {
                const heightPct = row.total > 0 ? Math.max(12, Math.round((row.total / maxAgeCount) * 100)) : 4
                return (
                  <div key={row.key} className="flex flex-col items-center">
                    <span className="mb-1 text-[10px] font-semibold tabular-nums text-ink">
                      {row.total}
                    </span>
                    <div className="flex h-24 w-full items-end justify-center rounded-md bg-canvas/55 p-1">
                      <div
                        className="flex w-full max-w-6 flex-col justify-end overflow-hidden rounded-sm"
                        style={{ height: `${heightPct}%` }}
                        title={`${row.label}: ${row.total} peserta (Mojang ${row.mojang}, Jajaka ${row.jajaka})`}
                      >
                        {row.total > 0 ? (
                          <>
                            <span
                              className="w-full bg-jajaka"
                              style={{ flex: row.jajaka }}
                            />
                            <span
                              className="w-full bg-brand"
                              style={{ flex: row.mojang }}
                            />
                          </>
                        ) : (
                          <span className="h-full w-full bg-line/70" />
                        )}
                      </div>
                    </div>
                    <span className="mt-1.5 text-center text-[10px] leading-tight text-muted">
                      {row.label}
                    </span>
                  </div>
                )
              })}
            </div>
          </Panel>

          <Panel>
            <Text as="h2" className="font-serif text-xl">
              Kategori pendidikan & aktivitas
            </Text>
            <Text className="mt-1 text-xs text-muted">
              Pengelompokan latar pendidikan atau aktivitas peserta saat ini.
            </Text>
            <div className="mt-4 space-y-3">
              {report.educationDistribution.map((row) => (
                <div key={row.category}>
                  <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                    <span className="truncate font-medium text-ink">{row.category}</span>
                    <span className="shrink-0 tabular-nums text-[11px] text-muted">
                      <strong className="text-ink">{row.total}</strong> ({row.pct}%)
                    </span>
                  </div>
                  <div className="flex h-2 w-full overflow-hidden rounded-full bg-canvas">
                    {row.total > 0 && (
                      <>
                        <div
                          className="h-full bg-brand"
                          style={{ width: `${(row.mojang / maxEduCount) * 100}%` }}
                        />
                        <div
                          className="h-full bg-jajaka"
                          style={{ width: `${(row.jajaka / maxEduCount) * 100}%` }}
                        />
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>

      <Panel className="report-district-panel">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Text as="h2" className="font-serif text-2xl">
              Distribusi 40 kecamatan Kabupaten Bogor
            </Text>
            <Text className="mt-1 text-xs leading-6 text-muted">
              Pemetaan keterwakilan seluruh 40 kecamatan untuk mengetahui wilayah terbanyak, paling
              sedikit, dan yang belum memiliki pendaftar.
            </Text>
          </div>
          <Text className="text-xs font-medium tabular-nums text-ink">
            {report.representedDistrictCount} dari 40 kecamatan terwakili
          </Text>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-line bg-canvas/45 p-4">
            <Text className="text-[11px] text-muted">Kecamatan terbanyak</Text>
            <Text className="mt-2 font-serif text-xl text-cocoa">{topDistrictLabel}</Text>
            <Text className="mt-1 text-xs tabular-nums text-muted">
              {report.topDistricts[0]?.total ?? 0} peserta
            </Text>
          </div>

          <div className="rounded-xl border border-line bg-canvas/45 p-4">
            <Text className="text-[11px] text-muted">Paling sedikit (&gt; 0 pendaftar)</Text>
            <Text className="mt-2 font-serif text-xl text-cocoa">{lowestDistrictLabel}</Text>
            <Text className="mt-1 text-xs tabular-nums text-muted">
              {report.lowestActiveDistricts[0]?.total ?? 0} peserta
            </Text>
          </div>

          <div className="rounded-xl border border-gold/40 bg-gold/10 p-4">
            <Text className="text-[11px] text-muted">Belum terwakili (0 pendaftar)</Text>
            <Text className="mt-2 font-serif text-xl text-cocoa">
              {report.unrepresentedDistrictCount} kecamatan
            </Text>
            <Text className="mt-1 text-xs text-muted">
              {report.unrepresentedDistrictCount > 0
                ? 'Perlu dorongan sosialisasi wilayah'
                : 'Seluruh 40 kecamatan sudah terwakili'}
            </Text>
          </div>
        </div>

        {report.emptyDistricts.length > 0 && (
          <div className="mt-4 rounded-xl border border-line/80 bg-canvas/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Text className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                <MapPin size={14} className="text-brand" />
                Daftar kecamatan tanpa pendaftar ({report.emptyDistricts.length})
              </Text>
              {report.emptyDistricts.length > 12 && (
                <Button
                  variant="ghost"
                  className="!min-h-7 !px-1 !py-0 !text-[11px] print:hidden"
                  onClick={() => setShowAllEmptyNames((prev) => !prev)}
                >
                  {showAllEmptyNames ? 'Ringkas daftar' : 'Tampilkan semua'}
                </Button>
              )}
            </div>
            <Text className="mt-2 text-xs leading-6 text-muted">
              {(showAllEmptyNames
                ? report.emptyDistricts
                : report.emptyDistricts.slice(0, 12)
              )
                .map((d) => d.name)
                .join(', ')}
              {!showAllEmptyNames && report.emptyDistricts.length > 12
                ? `, dan ${report.emptyDistricts.length - 12} kecamatan lainnya.`
                : '.'}
            </Text>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-y border-line py-3.5 print:hidden">
          <div role="tablist" aria-label="Filter kecamatan" className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'Semua 40 kecamatan'],
                ['active', `Ada pendaftar (${report.representedDistrictCount})`],
                ['empty', `Belum ada (${report.unrepresentedDistrictCount})`],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                role="tab"
                aria-selected={districtView === key}
                variant="ghost"
                className={`!min-h-9 !rounded-lg !px-3 !py-1.5 !text-xs ${
                  districtView === key
                    ? '!bg-brand/10 !font-semibold !text-brand'
                    : '!text-muted hover:!bg-canvas/70 hover:!text-ink'
                }`}
                onClick={() => setDistrictView(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          <div className="relative w-full sm:w-60">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <Input
              value={districtSearch}
              onChange={(e) => setDistrictSearch(e.target.value)}
              placeholder="Cari nama kecamatan..."
              aria-label="Cari nama kecamatan"
              className="!min-h-9 !bg-canvas/35 !py-1.5 !pl-8 !pr-8 !text-xs focus:!bg-paper"
            />
            {districtSearch && (
              <button
                type="button"
                aria-label="Bersihkan pencarian kecamatan"
                onClick={() => setDistrictSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        <div className="mt-5 grid gap-x-8 gap-y-3 md:grid-cols-2">
          {visibleDistricts.length ? (
            visibleDistricts.map((row) => (
              <div key={row.name} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`truncate ${row.total > 0 ? 'font-medium text-ink' : 'text-muted'}`}
                  >
                    {row.name}
                  </span>
                  <span className="shrink-0 tabular-nums text-[11px] text-muted">
                    {row.total > 0 ? (
                      <>
                        <strong className="text-ink">{row.total}</strong>{' '}
                        <span className="text-[10px]">
                          (M:{row.mojang} · J:{row.jajaka})
                        </span>
                      </>
                    ) : (
                      '0'
                    )}
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-canvas">
                  {row.total > 0 && (
                    <>
                      <div
                        className="h-full bg-brand"
                        style={{ width: `${(row.mojang / maxDistrictCount) * 100}%` }}
                      />
                      <div
                        className="h-full bg-jajaka"
                        style={{ width: `${(row.jajaka / maxDistrictCount) * 100}%` }}
                      />
                    </>
                  )}
                </div>
              </div>
            ))
          ) : (
            <Text className="col-span-full py-8 text-center text-xs text-muted">
              Tidak ada kecamatan yang sesuai dengan filter pencarian.
            </Text>
          )}
        </div>
      </Panel>
    </div>
  )
}
