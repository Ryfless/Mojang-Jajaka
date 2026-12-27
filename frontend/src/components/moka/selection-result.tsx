import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ExternalLink, Eye, LockKeyhole, MapPin, ShieldCheck } from 'lucide-react'
import { selectionIsOpen } from '@/lib/moka-policy'
import { mokaApi } from '@/services/moka-mock-service'
import type { Interview } from '@/types/moka'
import { Alert, AppLink, Badge, Button, Modal, Panel, Text } from './ui'
import { dateLabel, type WorkspaceData } from './types'
import { useServerClock } from './use-server-clock'

type Result = {
  winner: boolean
  name: string
  category: string
  releasedAt: string
  reviewNote?: string | null
  interviews?: Interview[]
  followUpInfo?: {
    whatsappGroupUrl?: string | null
    attendanceRules?: string | null
    contactPersonName?: string | null
    contactPersonInfo?: string | null
  } | null
}

export function FoldedHandsIcon({
  size = 46,
  className = '',
}: {
  size?: number
  className?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.3}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 3v9.5" />
      <path d="M12 3c-1.4.4-2.3 1.7-2.7 3.8L7.9 13l-3.2 2.4c-.9.7-1.1 1.9-.5 2.8l.9 1.3c.6.9 1.8 1.2 2.8.6l4.1-2.5" />
      <path d="M12 3c1.4.4 2.3 1.7 2.7 3.8l1.4 6.2 3.2 2.4c.9.7 1.1 1.9.5 2.8l-.9 1.3c-.6.9-1.8 1.2-2.8.6L12 17.6" />
      <path d="M9.6 12.6 12 14.5l2.4-1.9" />
    </svg>
  )
}

export default function SelectionResult({
  data,
  hasResult,
  onRevealed,
}: {
  data: WorkspaceData
  hasResult: boolean
  onRevealed?: () => void
}) {
  const now = useServerClock(data.serverTime)
  const ready = selectionIsOpen(data.settings, now)
  const alreadyViewed = Boolean(data.selectionResultViewed)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(false)
  const onRevealedRef = useRef(onRevealed)

  useEffect(() => {
    onRevealedRef.current = onRevealed
  }, [onRevealed])

  useEffect(() => {
    if (countdown === null) return
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000)
      return () => clearTimeout(timer)
    }
    let active = true
    mokaApi('selection-result', undefined, 'participant')
      .then((value) => {
        if (active) {
          setResult(value as Result)
          onRevealedRef.current?.()
        }
      })
      .catch((e) => {
        if (active) setError((e as Error).message || 'Hasil belum dapat dimuat.')
      })
    return () => {
      active = false
    }
  }, [countdown])

  const openModal = () => {
    setError('')
    setResult(null)
    setCountdown(alreadyViewed ? 0 : 3)
    setOpened(true)
  }

  const close = () => {
    setOpened(false)
    setCountdown(null)
    setResult(null)
    setError('')
  }

  return (
    <>
      {hasResult ? (
        <div className="relative mb-7 overflow-hidden rounded-xl bg-cocoa p-7 text-ivory sm:p-8 lg:flex lg:items-end lg:justify-between lg:gap-8">
          <div className="absolute -right-12 -top-12 size-56 rounded-full border border-gold/15" />
          <div className="absolute -right-4 -top-4 size-40 rounded-full border border-gold/15" />
          <div className="relative z-10 max-w-2xl">
            <Text className="text-[10px] font-semibold uppercase tracking-[0.17em] text-champagne/85">
              Hasil seleksi MOKA
            </Text>
            <Text as="h2" className="mt-4 font-serif text-3xl">
              {alreadyViewed
                ? 'Hasil seleksimu telah tersedia.'
                : 'Saatnya membuka hasil seleksimu.'}
            </Text>
            <Text className="mt-3 text-xs leading-7 text-ivory/85">
              {alreadyViewed
                ? 'Hasil keputusan administrasi bersifat privat. Tekan tombol di samping untuk meninjau kembali keputusan panitia dan jadwal tahap berikutnya.'
                : 'Keputusan administrasi dari panitia sudah resmi dirilis. Tekan tombol di samping untuk membuka hasil seleksimu.'}
            </Text>
          </div>
          <div className="relative z-10 mt-6 shrink-0 lg:mt-0">
            <Button
              className="!border-champagne !bg-champagne !text-cocoa hover:!bg-ivory"
              onClick={openModal}
            >
              <Eye size={16} />
              {alreadyViewed ? 'Lihat kembali hasil seleksi' : 'Lihat hasil seleksi'}
            </Button>
          </div>
        </div>
      ) : (
        <Panel className="flex h-full flex-col justify-between !border-gold/30">
          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <Text className="text-[10px] font-semibold uppercase tracking-wider text-brand">
                Jadwal pengumuman
              </Text>
              <LockKeyhole size={18} className="text-muted" />
            </div>
            <Text className="text-xs font-medium text-muted">
              {ready ? 'Menunggu keputusan' : 'Belum waktunya dibuka'}
            </Text>
            <Text as="h3" className="mt-4 font-serif text-xl">
              {ready ? 'Keputusan sedang diproses.' : 'Pengumuman masih terkunci.'}
            </Text>
            <Text className="mt-2.5 text-xs leading-6 text-muted">
              {ready
                ? 'Berkasmu masih dalam tahap pemeriksaan panitia. Hasil seleksi akan tersedia setelah keputusan ditetapkan.'
                : data.settings.selectionReleaseAt
                  ? `Hasil dapat dibuka pada ${dateLabel(data.settings.selectionReleaseAt, true)}.`
                  : 'Panitia belum menetapkan tanggal pembukaan hasil. Hasil keputusan tetap bersifat privat.'}
            </Text>
          </div>
          <Text className="mt-5 border-t border-line/70 pt-3.5 text-[11px] text-muted">
            Hasil hanya dapat dibuka langsung melalui panel ini.
          </Text>
        </Panel>
      )}
      <Modal open={opened} onClose={close} title="Hasil seleksi MOKA" wide>
        {result ? (
          <div className="py-5 text-center">
            {result.winner ? (
              <ShieldCheck
                size={46}
                strokeWidth={1.3}
                className="mx-auto mb-5 text-success"
              />
            ) : (
              <FoldedHandsIcon size={46} className="mx-auto mb-5 text-brand" />
            )}
            <Badge status={result.winner ? 'accepted' : 'rejected'}>
              {result.winner ? 'Lolos administrasi' : 'Belum lolos administrasi'}
            </Badge>
            <Text as="h2" className="mt-5 font-serif text-3xl">
              {result.winner
                ? 'Selamat, kamu lolos tahap administrasi!'
                : 'Terima kasih atas langkah beranimu.'}
            </Text>
            <Text className="mt-4 font-medium">{result.name}</Text>
            <Text className="mx-auto mt-3 max-w-lg text-sm leading-8 text-muted">
              {result.winner
                ? 'Berdasarkan verifikasi panitia, kamu dinyatakan lolos seleksi administrasi dan berhak mengikuti tahap wawancara.'
                : 'Pada tahap seleksi administrasi ini kamu belum dapat melanjutkan ke tahap berikutnya. Terima kasih telah memperkenalkan potensi dan dedikasimu kepada MOKA.'}
            </Text>
            {result.reviewNote && (
              <div className="mx-auto mt-6 max-w-lg rounded-xl border border-gold/30 bg-canvas/60 p-4 text-left">
                <Text className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-brand">
                  Catatan panitia
                </Text>
                <Text className="whitespace-pre-wrap text-xs leading-6 text-ink">
                  {result.reviewNote}
                </Text>
              </div>
            )}
            {result.winner && (() => {
              const waUrl = result.followUpInfo?.whatsappGroupUrl || data.settings.whatsappGroupUrl
              const rules =
                result.followUpInfo?.attendanceRules || data.settings.interviewRequirementsNote
              const cpName =
                result.followUpInfo?.contactPersonName || data.settings.contactPersonName
              const cpInfo =
                result.followUpInfo?.contactPersonInfo || data.settings.contactPersonInfo
              const hasFollowUp = Boolean(waUrl || rules || cpName || cpInfo)

              return (
                <div className="mt-6 space-y-3 text-left">
                  {(result.interviews ?? data.interviews).length ? (
                    (result.interviews ?? data.interviews).map((item) => (
                      <div key={item.id} className="rounded-xl border border-line bg-canvas p-4">
                        <Text className="mb-3 text-xs font-semibold">
                          Jadwal wawancara dari panitia
                        </Text>
                        <Text className="flex items-center gap-2 text-xs">
                          <CalendarDays size={15} />
                          {dateLabel(item.date, true)}
                        </Text>
                        <Text className="mt-2 flex items-center gap-2 text-xs">
                          <MapPin size={15} />
                          {item.location}
                        </Text>
                        {item.note && (
                          <Text className="mt-3 whitespace-pre-wrap text-xs leading-6 text-muted">
                            {item.note}
                          </Text>
                        )}
                      </div>
                    ))
                  ) : (
                    <Alert className="!text-xs">
                      Jadwal wawancara akan tersedia setelah dipublikasikan panitia untuk akunmu.
                    </Alert>
                  )}

                  {hasFollowUp && (
                    <div className="rounded-xl border border-success/25 bg-success/5 p-4">
                      <Text className="text-xs font-semibold text-ink">
                        Informasi tindak lanjut peserta lolos
                      </Text>
                      {rules && (
                        <Text className="mt-2 whitespace-pre-wrap text-xs leading-6 text-muted">
                          {rules}
                        </Text>
                      )}
                      {(cpName || cpInfo) && (
                        <Text className="mt-2.5 text-xs text-ink">
                          Narahubung:{' '}
                          <span className="font-medium">
                            {[cpName, cpInfo].filter(Boolean).join(' · ')}
                          </span>
                        </Text>
                      )}
                      {waUrl && /^https?:\/\//.test(waUrl) && (
                        <AppLink
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-3 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-xs font-medium text-ivory hover:bg-brand-dark"
                        >
                          Gabung Grup WhatsApp Peserta Lolos
                          <ExternalLink size={14} />
                        </AppLink>
                      )}
                    </div>
                  )}
                </div>
              )
            })()}
            <Button className="mt-7" onClick={close}>
              Kembali ke dashboard
            </Button>
          </div>
        ) : error ? (
          <>
            <Alert tone="error">{error}</Alert>
            <Button className="mt-6" onClick={close}>
              Tutup
            </Button>
          </>
        ) : (
          <div
            aria-live="polite"
            aria-atomic="true"
            className="flex min-h-72 flex-col items-center justify-center py-8"
          >
            <Text className="text-[10px] uppercase tracking-[0.2em] text-muted">
              Sebuah langkah, sebuah cerita.
            </Text>
            <Text className="my-8 font-serif text-8xl text-brand">
              {countdown && countdown > 0 ? countdown : '…'}
            </Text>
            <Text className="text-sm text-muted">
              {countdown === 0
                ? 'Membuka hasil keputusan panitia…'
                : 'Bersiap melihat hasil seleksimu.'}
            </Text>
          </div>
        )}
      </Modal>
    </>
  )
}
