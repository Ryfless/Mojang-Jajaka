import { useEffect, useState } from 'react'
import { CheckCircle2, FileText, Loader2, RefreshCw } from 'lucide-react'
import {
  apiFetchAtsSummary,
  apiRegenerateAtsSummary,
  isModuleLive,
  type AtsSummaryResponse,
} from '@/services/moka-api-client'
import { dateLabel } from './types'
import { Alert, Button, Panel, Text } from './ui'

const criteria = [
  { name: 'Pengalaman organisasi dan kepanitiaan', score: 82, weight: 25 },
  { name: 'Kepemimpinan dan tanggung jawab', score: 76, weight: 20 },
  { name: 'Prestasi dan pencapaian', score: 80, weight: 20 },
  { name: 'Kegiatan sosial, budaya, atau pariwisata', score: 72, weight: 20 },
  { name: 'Kejelasan dan relevansi isi CV', score: 81, weight: 15 },
]
const weightedScore = criteria.reduce((sum, item) => sum + (item.score * item.weight) / 100, 0)

function LiveAtsPanel({
  applicationId,
  hasCV,
  onViewCV,
}: {
  applicationId: string
  hasCV: boolean
  onViewCV: () => void
}) {
  const [summary, setSummary] = useState<AtsSummaryResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [regenerating, setRegenerating] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    apiFetchAtsSummary(applicationId)
      .then((res) => {
        if (!active) return
        setSummary(res)
        setError('')
        setLoading(false)
      })
      .catch((e) => {
        if (!active) return
        setError((e as Error).message || 'Ringkasan profil belum dapat dimuat.')
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [applicationId])

  const handleRegenerate = async () => {
    if (regenerating) return
    setRegenerating(true)
    setError('')
    try {
      const res = await apiRegenerateAtsSummary(applicationId)
      setSummary(res)
    } catch (e) {
      setError((e as Error).message || 'Gagal memperbarui ringkasan profil.')
    } finally {
      setRegenerating(false)
    }
  }

  const handleRetryLoad = () => {
    setLoading(true)
    setError('')
    apiFetchAtsSummary(applicationId)
      .then((res) => {
        setSummary(res)
      })
      .catch((e) => {
        setError((e as Error).message || 'Ringkasan profil belum dapat dimuat.')
      })
      .finally(() => {
        setLoading(false)
      })
  }

  return (
    <Panel>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <FileText size={20} className="mt-0.5 shrink-0 text-brand" />
          <div>
            <Text as="h2" className="font-serif text-xl">
              Ringkasan profil & CV
            </Text>
            <Text className="mt-1 text-[11px] text-muted">
              {summary?.disclaimer || 'Alat Bantu Peninjauan — Bukan Keputusan Resmi'}
            </Text>
          </div>
        </div>
        <Button
          variant="secondary"
          busy={regenerating}
          disabled={loading}
          className="!min-h-8 !gap-1.5 !px-3 !py-1.5 !text-xs"
          onClick={() => void handleRegenerate()}
        >
          <RefreshCw size={13} className={regenerating ? 'animate-spin' : ''} />
          Perbarui ringkasan
        </Button>
      </div>

      {loading ? (
        <div
          role="status"
          className="flex min-h-40 items-center justify-center gap-2.5 text-xs text-muted"
        >
          <Loader2 size={18} className="animate-spin text-brand" />
          <span>Menyusun ringkasan profil dan CV peserta…</span>
        </div>
      ) : error && !summary ? (
        <div className="space-y-4">
          <Alert tone="error" className="!text-xs">
            {error}
          </Alert>
          <Button variant="secondary" className="!min-h-9 !text-xs" onClick={handleRetryLoad}>
            Muat ulang ringkasan
          </Button>
        </div>
      ) : summary ? (
        <>
          {error && (
            <Alert tone="error" className="mb-4 !text-xs">
              {error}
            </Alert>
          )}
          <Text className="text-sm leading-8 text-ink">{summary.summaryText}</Text>

          {summary.highlights?.length > 0 && (
            <div className="mt-5 rounded-xl border border-line bg-canvas/40 p-4">
              <Text className="mb-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-brand">
                Sorotan utama
              </Text>
              <ul className="space-y-2 text-xs leading-6 text-ink">
                {summary.highlights.map((item, idx) => (
                  <li key={`${idx}-${item.slice(0, 24)}`} className="flex items-start gap-2.5">
                    <CheckCircle2 size={14} className="mt-1 shrink-0 text-brand/75" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-4">
            <Text className="text-[11px] text-muted">
              {summary.sourceMetadata?.cvFilename
                ? `Sumber CV: ${summary.sourceMetadata.cvFilename}`
                : hasCV
                  ? 'CV terlampir'
                  : 'CV belum diunggah'}
              {summary.generatedAt ? ` · Diperbarui ${dateLabel(summary.generatedAt, true)}` : ''}
            </Text>
            <Button
              variant="secondary"
              className="!min-h-9 !text-xs"
              disabled={!hasCV}
              onClick={onViewCV}
            >
              Tinjau CV asli
            </Button>
          </div>

          <Alert className="mt-4 !text-xs">
            Ringkasan ini disusun otomatis tanpa skor maupun peringkat sebagai alat bantu
            peninjauan awal. Panitia tetap wajib memeriksa berkas CV asli sebelum menetapkan
            keputusan administrasi.
          </Alert>
        </>
      ) : null}
    </Panel>
  )
}

export default function AICVSimulation({
  applicationId,
  hasCV,
  onViewCV,
}: {
  applicationId?: string
  hasCV: boolean
  onViewCV: () => void
}) {
  if (isModuleLive('ai') && applicationId) {
    return (
      <LiveAtsPanel
        key={applicationId}
        applicationId={applicationId}
        hasCV={hasCV}
        onViewCV={onViewCV}
      />
    )
  }

  return (
    <>
      <Panel>
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <FileText size={21} className="text-brand" />
            <Text as="h2" className="font-serif text-xl">
              Ringkasan CV
            </Text>
          </div>
          <Text className="text-xs text-muted">Contoh dummy</Text>
        </div>
        <Alert className="mb-5 !text-xs">
          AI belum terintegrasi. Konten berikut merupakan contoh ilustratif untuk menunjukkan bentuk
          ringkasan CV yang direncanakan. Ringkasan dan skor yang ditampilkan belum dihasilkan oleh
          model AI dan tidak mewakili hasil analisis aktual peserta.
        </Alert>
        <Text className="text-sm leading-8 text-muted">
          Contoh dummy: seorang peserta ilustratif mencantumkan pengalaman organisasi mahasiswa,
          kepanitiaan kegiatan kampus, pelatihan pengembangan diri, serta pencapaian akademik dan
          nonakademik. Ringkasan contoh menata informasi tersebut agar reviewer lebih mudah
          menelusuri bukti pada CV. Pernyataan ini bukan temuan dari CV peserta yang sedang
          ditinjau.
        </Text>
        <Button variant="secondary" className="mt-5" disabled={!hasCV} onClick={onViewCV}>
          Tinjau CV asli
        </Button>
      </Panel>
      <Panel>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <Text as="h2" className="font-serif text-xl">
            Kesesuaian CV dengan Kriteria Panitia
          </Text>
          <Text className="text-xs text-muted">Simulasi</Text>
        </div>
        <Text className="text-xs leading-7 text-muted">
          Analisis AI nantinya mengacu pada kriteria dan bobot yang ditetapkan panitia. Kriteria
          berikut hanya contoh UI, bukan standar resmi.
        </Text>
        <div className="my-6 flex flex-wrap items-center gap-6">
          <div
            className="relative size-40 shrink-0"
            role="img"
            aria-label="Skor simulasi dummy 78 dari 100"
          >
            <svg viewBox="0 0 100 100" className="size-full -rotate-90" fill="none">
              <circle
                cx="50"
                cy="50"
                r="42"
                className="text-line"
                stroke="currentColor"
                strokeWidth="7"
              />
              <circle
                cx="50"
                cy="50"
                r="42"
                className="text-brand"
                stroke="currentColor"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={`${(2 * Math.PI * 42 * weightedScore) / 100} ${2 * Math.PI * 42}`}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <Text className="font-serif text-4xl">{Math.round(weightedScore)}</Text>
              <Text className="text-xs text-muted">/100 · Dummy</Text>
            </div>
          </div>
          <div className="max-w-xs">
            <Text className="text-sm font-semibold">Skor berbobot contoh: 78,25/100</Text>
            <Text className="mt-2 text-xs leading-7 text-muted">
              Seluruh nilai merupakan simulasi prototipe. Tidak disimpan sebagai penilaian peserta
              dan tidak digunakan untuk peringkat atau keputusan kelulusan.
            </Text>
          </div>
        </div>
        <div className="divide-y divide-line">
          {criteria.map((item) => (
            <div key={item.name} className="flex items-center gap-3 py-3 text-xs">
              <Text className="flex-1 leading-6">{item.name}</Text>
              <span className="font-semibold text-brand">{item.score}/100</span>
              <span className="text-muted">Bobot {item.weight}%</span>
            </div>
          ))}
        </div>
        <Alert className="mt-5 !text-xs">
          Reviewer wajib memeriksa CV asli. AI tidak menetapkan kelulusan, menentukan pemenang, atau
          memberikan penilaian wawancara.
        </Alert>
      </Panel>
    </>
  )
}
