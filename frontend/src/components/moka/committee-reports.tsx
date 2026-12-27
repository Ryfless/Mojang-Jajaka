import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Download, FileSpreadsheet, FileText, MapPin } from 'lucide-react'
import { exportMokaReportExcel } from '@/lib/moka-export'
import { buildMokaReport, type MokaReportSummary } from '@/lib/moka-reports'
import {
  apiFetchCommitteeReport,
  isModuleLive,
  type BackendReportResponse,
} from '@/services/moka-api-client'
import { PageTitle } from './participant'
import { dateLabel, type WorkspaceData } from './types'
import { Button, Modal, Panel, Text } from './ui'

export default function CommitteeReports({
  data,
  notify,
}: {
  data: WorkspaceData
  notify: (message: string) => void
}) {
  const reportsLive = isModuleLive('reports')
  const [emptyModalOpen, setEmptyModalOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportingExcel, setExportingExcel] = useState(false)
  const [remoteReport, setRemoteReport] = useState<BackendReportResponse | null>(null)
  const exportRef = useRef<HTMLDivElement>(null)

  const eventYear = data.settings.theme?.eventYear || data.settings.eventYear || '2026'
  const localReport = useMemo(() => buildMokaReport(data.applications, 'all'), [data.applications])

  useEffect(() => {
    if (!reportsLive) return
    let active = true
    apiFetchCommitteeReport('all')
      .then((res) => {
        if (active) setRemoteReport(res)
      })
      .catch(() => {
        // Fallback smoothly to localReport if network hiccups
      })
    return () => {
      active = false
    }
  }, [reportsLive, data.applications])

  const report: MokaReportSummary = useMemo(
    () =>
      reportsLive && remoteReport
        ? { ...remoteReport, filteredApplications: localReport.filteredApplications }
        : localReport,
    [reportsLive, remoteReport, localReport],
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

  const maxStageCount = Math.max(
    1,
    ...report.categoryBalance.filter((row) => row.key !== 'total').map((row) => row.total),
  )
  const maxAgeCount = Math.max(0, ...report.ageDistribution.map((row) => row.total))
  const yAxisMax = Math.max(4, Math.ceil(maxAgeCount / 2) * 2)
  const yAxisTicks = [yAxisMax, Math.round(yAxisMax / 2), 0]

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
            <Text>Total pendaftar: {report.totalCount} peserta</Text>
            <Text>Dicetak: {dateLabel(new Date().toISOString(), true)}</Text>
          </div>
        </div>
      </div>

      <div className="print:hidden">
        <PageTitle
          title="Laporan & statistik"
          description="Pantau sorotan sebaran kecamatan Kabupaten Bogor, keseimbangan pendaftar Mojang dan Jajaka, serta demografi usia peserta."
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
                    Seluruh data ({report.totalCount} peserta)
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
                        Laporan resmi lengkap dengan grafik
                      </span>
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </PageTitle>
      </div>

      <div className="mb-7 grid gap-4 md:grid-cols-3">
        <Panel className="flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <Text className="text-[11px] text-muted">Kecamatan terbanyak</Text>
              <MapPin size={16} className="text-brand" />
            </div>
            <Text className="mt-3 font-serif text-2xl text-cocoa">{topDistrictLabel}</Text>
          </div>
          <Text className="mt-3 text-xs tabular-nums text-muted">
            {report.topDistricts[0]?.total ?? 0} peserta terdaftar
          </Text>
        </Panel>

        <Panel className="flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <Text className="text-[11px] text-muted">Paling sedikit (&gt; 0 pendaftar)</Text>
              <MapPin size={16} className="text-muted" />
            </div>
            <Text className="mt-3 font-serif text-2xl text-cocoa">{lowestDistrictLabel}</Text>
          </div>
          <Text className="mt-3 text-xs tabular-nums text-muted">
            {report.lowestActiveDistricts[0]?.total ?? 0} peserta terdaftar
          </Text>
        </Panel>

        <Panel className="flex flex-col justify-between !border-gold/40 bg-gold/10">
          <div>
            <div className="flex items-center justify-between gap-2">
              <Text className="text-[11px] text-muted">Belum terwakili (0 pendaftar)</Text>
              <Text className="text-[11px] font-medium tabular-nums text-ink">
                {report.representedDistrictCount}/40 terwakili
              </Text>
            </div>
            <Text className="mt-3 font-serif text-2xl text-cocoa">
              {report.unrepresentedDistrictCount} kecamatan
            </Text>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <Text className="text-xs text-muted">
              {report.unrepresentedDistrictCount > 0
                ? 'Belum memiliki pendaftar'
                : 'Semua kecamatan terwakili'}
            </Text>
            {report.emptyDistricts.length > 0 && (
              <Button
                variant="ghost"
                className="!min-h-7 !px-1.5 !py-0 !text-xs !font-semibold print:hidden"
                onClick={() => setEmptyModalOpen(true)}
              >
                Lihat daftar
              </Button>
            )}
          </div>
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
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

            <div className="mt-6 space-y-4">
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

        <Panel className="flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Text as="h2" className="font-serif text-xl">
                  Demografi usia
                </Text>
                <Text className="mt-1 text-xs leading-6 text-muted">
                  Distribusi usia pendaftar berdasarkan tanggal lahir (rentang 17 sampai 24 tahun).
                </Text>
              </div>
              {report.averageAge !== null && (
                <Text className="shrink-0 text-xs font-medium tabular-nums text-ink">
                  Rata-rata {report.averageAge} th
                </Text>
              )}
            </div>

            <div className="mt-6 flex gap-3">
              <div
                aria-hidden="true"
                className="flex h-56 flex-col justify-between pb-6 text-right text-[10px] tabular-nums text-muted"
              >
                {yAxisTicks.map((tick) => (
                  <span key={tick} className="leading-none">
                    {tick}
                  </span>
                ))}
              </div>

              <div className="relative flex-1">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-6 top-0 flex flex-col justify-between"
                >
                  {yAxisTicks.map((tick) => (
                    <span
                      key={tick}
                      className="block w-full border-t border-dashed border-line/80"
                    />
                  ))}
                </div>

                <div
                  role="img"
                  aria-label="Bar chart demografi usia peserta berdasarkan kategori Mojang dan Jajaka"
                  className="relative grid h-56 items-end gap-2 sm:gap-3"
                  style={{
                    gridTemplateColumns: `repeat(${report.ageDistribution.length}, minmax(0, 1fr))`,
                  }}
                >
                  {report.ageDistribution.map((row) => {
                    const barPct =
                      row.total > 0 ? Math.max(8, Math.round((row.total / yAxisMax) * 100)) : 0
                    return (
                      <div key={row.key} className="flex h-full flex-col items-center justify-end">
                        <div className="flex h-[calc(100%-1.5rem)] w-full flex-col items-center justify-end">
                          <span className="mb-1 text-[11px] font-semibold tabular-nums text-ink">
                            {row.total}
                          </span>
                          <div
                            title={`${row.label}: ${row.total} peserta (Mojang ${row.mojang}, Jajaka ${row.jajaka})`}
                            className="flex w-full max-w-8 flex-col justify-end overflow-hidden rounded-t-md transition-all duration-200"
                            style={{ height: `${barPct}%` }}
                          >
                            {row.total > 0 && (
                              <>
                                {row.jajaka > 0 && (
                                  <span
                                    className="w-full bg-jajaka"
                                    style={{ flex: row.jajaka }}
                                  />
                                )}
                                {row.mojang > 0 && (
                                  <span
                                    className="w-full bg-brand"
                                    style={{ flex: row.mojang }}
                                  />
                                )}
                              </>
                            )}
                          </div>
                        </div>
                        <span className="mt-2 h-4 truncate text-center text-[10px] font-medium text-muted">
                          {row.label}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3.5 text-[11px] text-muted">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-brand" />
                  Mojang
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-jajaka" />
                  Jajaka
                </span>
              </div>
              <span className="tabular-nums">Total: {report.totalCount} peserta</span>
            </div>
          </div>
        </Panel>
      </div>

      <Modal
        open={emptyModalOpen}
        onClose={() => setEmptyModalOpen(false)}
        title={`Kecamatan belum terwakili (${report.emptyDistricts.length})`}
        wide
      >
        <Text className="text-xs leading-6 text-muted">
          Daftar kecamatan di Kabupaten Bogor yang saat ini belum memiliki pendaftar (0 peserta):
        </Text>
        <ol className="mt-4 grid gap-2 text-xs sm:grid-cols-2 md:grid-cols-3">
          {report.emptyDistricts.map((item, index) => (
            <li
              key={item.name}
              className="flex items-center gap-2 rounded-lg border border-line/80 bg-canvas/35 px-3 py-2 text-ink"
            >
              <span className="w-5 shrink-0 text-[10px] tabular-nums text-muted">
                {index + 1}.
              </span>
              <span className="truncate font-medium">{item.name}</span>
            </li>
          ))}
        </ol>
        <div className="mt-6 flex justify-end">
          <Button variant="secondary" onClick={() => setEmptyModalOpen(false)}>
            Tutup
          </Button>
        </div>
      </Modal>
    </div>
  )
}
