import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  FolderOpen,
  Info,
  LockKeyhole,
  MapPin,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import {
  cvTemplateDummyURL,
  documentStatusLabels,
  documentTypes,
  downloadTemplateTypes,
  uploadDocumentTypes,
  templateURL,
  requirements,
  statusLabels,
} from '@/lib/moka'
import {
  FIELD_LIMITS,
  PROFILE_FIELD_ORDER,
  blockInvalidDecimalKeys,
  blockInvalidIntegerKeys,
  getBirthDateBounds,
  getMinHeightForCategory,
  sanitizeDigitsInput,
  sanitizePersonNameInput,
  sanitizeSafeTextInput,
  sanitizeWeightInput,
  validateProfileField,
  type ProfileFieldKey,
} from '@/lib/input-guards'
import { registrationIsClosed, selectionIsOpen } from '@/lib/moka-policy'
import { BOGOR_DISTRICTS, EDUCATION_CATEGORIES } from '@/lib/moka-districts'
import { ApiError, isModuleLive } from '@/services/moka-api-client'
import { mokaApi, uploadMockDocument } from '@/services/moka-mock-service'
import type { Interview, MokaDocument } from '@/types/moka'
import {
  Alert,
  AppLink,
  Badge,
  Button,
  Checkbox,
  Empty,
  Field,
  Input,
  Modal,
  Panel,
  SearchableSelect,
  Stepper,
  Text,
  Textarea,
} from './ui'
import { dateLabel, type ParticipantProps } from './types'
import FilePreview from './file-preview'
import SelectionResult, { FoldedHandsIcon } from './selection-result'
import ProfilePicture from './profile-picture'
import ProfilePhotoEditor from './profile-photo-editor'
import { useServerClock } from './use-server-clock'

export function PageTitle({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow?: string
  title: string
  description?: string
  children?: React.ReactNode
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && (
          <Text className="mb-2 text-[10px] font-semibold uppercase tracking-[0.17em] text-brand">
            {eyebrow}
          </Text>
        )}
        <Text as="h1" className="font-serif text-3xl leading-tight tracking-tight sm:text-4xl">
          {title}
        </Text>
        {description && (
          <Text className="mt-3 max-w-2xl text-sm leading-7 text-muted">{description}</Text>
        )}
      </div>
      {children}
    </div>
  )
}

export function ScheduleCard({
  schedule,
  showStatusBadge = true,
}: {
  schedule: Interview
  showStatusBadge?: boolean
}) {
  return (
    <Panel>
      <div className="mb-5 flex items-center justify-between gap-4">
        <Text as="h3" className="font-serif text-xl">
          Jadwal wawancara
        </Text>
        {showStatusBadge && (
          <Badge status={schedule.status ?? 'draft'}>
            {schedule.status === 'published'
              ? 'Terpublikasi'
              : schedule.status === 'cancelled'
                ? 'Dibatalkan'
                : 'Draft'}
          </Badge>
        )}
      </div>
      <div className="space-y-4 text-sm">
        <div className="flex gap-3">
          <CalendarDays size={19} className="text-brand" />
          <div>
            <Text className="font-medium">{dateLabel(schedule.date, true)}</Text>
            <Text className="mt-1 text-xs text-muted">Waktu Indonesia Barat (UTC+7)</Text>
          </div>
        </div>
        <div className="flex gap-3">
          <MapPin size={19} className="text-brand" />
          <Text>{schedule.location}</Text>
        </div>
        {schedule.note && (
          <Text className="rounded-lg bg-canvas p-4 text-xs leading-6 text-muted">
            {schedule.note}
          </Text>
        )}
        {schedule.link && /^https?:\/\//.test(schedule.link) && (
          <AppLink
            href={schedule.link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-sm font-medium text-brand"
          >
            Buka tautan dari panitia
            <ArrowRight size={15} />
          </AppLink>
        )}
      </div>
    </Panel>
  )
}

function DocumentUpload({
  type,
  doc,
  locked,
  onUploaded,
  notify,
}: {
  type: (typeof uploadDocumentTypes)[number]
  doc?: MokaDocument
  locked: boolean
  onUploaded: () => Promise<void>
  notify: (message: string) => void
}) {
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(false)
  const [editing, setEditing] = useState(false)

  const upload = async (file?: File) => {
    if (!file) return
    setProgress(0)
    setError('')
    try {
      await uploadMockDocument(type.key, file, (pct) => setProgress(pct))
      await onUploaded()
      setEditing(false)
      notify(`${type.name} berhasil diunggah.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unggahan gagal. Coba lagi.')
    } finally {
      setProgress(null)
    }
  }

  return (
    <div className="rounded-xl border border-line bg-paper p-5 sm:p-6">
      <div className="mb-4 flex items-start gap-3">
        <span
          className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${doc ? 'bg-success/8 text-success' : 'bg-brand/5 text-brand'}`}
        >
          {doc ? <FileCheck2 size={20} /> : <FileText size={20} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Text as="h3" className="text-sm font-semibold">
              {type.name}
            </Text>
            {!type.required && (
              <span className="rounded bg-canvas px-1.5 py-0.5 text-[9px] text-muted">
                Opsional
              </span>
            )}
          </div>
          <Text className="mt-1.5 text-xs leading-6 text-muted">{type.description}</Text>
        </div>
      </div>
      <Text
        className={`mb-3 text-xs font-medium ${
          doc?.reviewStatus === 'received'
            ? 'text-success'
            : doc
              ? 'text-gold-dark'
              : 'text-muted'
        }`}
      >
        {doc ? documentStatusLabels[doc.reviewStatus || 'uploaded'] : 'Belum diunggah'}
      </Text>
      {doc && (
        <div className="mb-3 flex flex-wrap items-center gap-2 overflow-hidden rounded-lg bg-canvas px-3 py-2.5">
          <FileText size={15} className="shrink-0 text-brand" />
          <Text className="min-w-0 flex-1 truncate text-xs">
            {doc.originalName || doc.filename}
          </Text>
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              className="!min-h-6 !p-0 !text-[11px] !font-semibold"
              onClick={() => setPreview(true)}
            >
              Tinjau berkas
            </Button>
            {!locked && (
              <Button
                variant="ghost"
                className="!min-h-6 !p-0 !text-[11px] !font-semibold !text-ink hover:!text-brand"
                onClick={() => setEditing((prev) => !prev)}
              >
                {editing ? 'Batal ubah' : 'Ubah berkas'}
              </Button>
            )}
          </div>
        </div>
      )}
      {!locked && (!doc || editing) && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            if (progress === null) void upload(e.dataTransfer.files[0])
          }}
          className="rounded-lg border border-dashed border-line bg-canvas/35 p-4 text-center"
        >
          <Input
            aria-label={`Unggah ${type.name}`}
            type="file"
            accept={
              ['portrait', 'fullBody', 'closeUp'].includes(type.key)
                ? 'image/jpeg,image/png,image/webp'
                : 'application/pdf,image/jpeg,image/png,image/webp'
            }
            disabled={progress !== null}
            onChange={(e) => {
              void upload(e.target.files?.[0])
              e.target.value = ''
            }}
            className="!min-h-0 !border-0 !bg-transparent !p-0 !text-xs file:mr-3 file:rounded-md file:border-0 file:bg-brand/8 file:px-3 file:py-2 file:text-xs file:font-medium file:text-brand"
          />
          <Text className="mt-2 text-[9px] leading-5 text-muted">
            Pilih atau tarik berkas ke sini{doc ? ' untuk mengganti' : ''}.
          </Text>
        </div>
      )}
      {progress !== null && (
        <div className="mt-3">
          <progress max="100" value={progress} className="h-1.5 w-full accent-brand" />
          <Text className="mt-1 text-[10px] text-brand">
            {progress === 100 ? 'Menyimpan berkas…' : `Mengunggah ${progress}%`}
          </Text>
        </div>
      )}
      {error && (
        <Alert tone="error" className="mt-3 !text-xs">
          {error}
        </Alert>
      )}
      <FilePreview document={preview ? doc : undefined} onClose={() => setPreview(false)} />
    </div>
  )
}

export default function ParticipantViews(props: ParticipantProps) {
  const { data, page, navigate, refresh, notify, profile, setProfile, onboarding = false } = props
  const participantLive = isModuleLive('participant')
  const application = data.applications[0]
  const status = application?.status || 'draft'
  const now = useServerClock(data.serverTime)
  const birthBounds = getBirthDateBounds(now || data.serverTime)
  const regClosed = registrationIsClosed(data.settings, now)
  const resultsOpen = selectionIsOpen(data.settings, now)
  const hasSelectionResult = resultsOpen && ['accepted', 'rejected'].includes(status)
  const locked = status !== 'draft' || regClosed
  const canUpdateDocs = status === 'draft' && !regClosed
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [editProfileModal, setEditProfileModal] = useState(false)
  const [previewDoc, setPreviewDoc] = useState<MokaDocument | undefined>()
  const [declaration, setDeclaration] = useState(false)
  const [touchedFields, setTouchedFields] = useState<Partial<Record<ProfileFieldKey, boolean>>>({})
  const [validationMode, setValidationMode] = useState<'idle' | 'draft' | 'full'>('idle')
  const [serverFieldErrors, setServerFieldErrors] = useState<
    Partial<Record<ProfileFieldKey, string>>
  >({})
  const fieldTimersRef = useRef<Partial<Record<ProfileFieldKey, number>>>({})

  useEffect(() => {
    const timers = fieldTimersRef.current
    return () => {
      Object.values(timers).forEach((timerId) => {
        if (timerId !== undefined) window.clearTimeout(timerId)
      })
    }
  }, [])

  const requiredTypes = documentTypes.filter((type) => type.required)
  const getDoc = (key: string) => data.documents.find((doc) => doc.kind === key)
  const count = requiredTypes.filter((type) => getDoc(type.key)).length
  const cvTemplateUrl = templateURL(data.settings.cvTemplate, cvTemplateDummyURL)

  const profileComplete = !!(
    profile.fullName &&
    profile.phone &&
    profile.category &&
    profile.birthDate &&
    profile.height &&
    profile.weight &&
    profile.education &&
    profile.address &&
    profile.district &&
    profile.eligibility
  )
  const missing = requiredTypes.filter((type) => !getDoc(type.key))

  const focusFirstInvalidField = (keys: ProfileFieldKey[]) => {
    const firstKey = PROFILE_FIELD_ORDER.find((key) => keys.includes(key))
    if (!firstKey) return
    const el = document.getElementById(`moka-field-${firstKey}`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => {
      el.focus({ preventScroll: true })
    }, 120)
  }

  const clearFieldTimer = (key: ProfileFieldKey) => {
    const timerId = fieldTimersRef.current[key]
    if (timerId !== undefined) {
      window.clearTimeout(timerId)
      delete fieldTimersRef.current[key]
    }
  }

  const markTouched = (key: ProfileFieldKey) => {
    clearFieldTimer(key)
    setTouchedFields((prev) => (prev[key] ? prev : { ...prev, [key]: true }))
  }

  const getFieldError = (key: ProfileFieldKey): string => {
    const serverErr = serverFieldErrors[key]
    if (serverErr) return serverErr

    const requireFilled =
      validationMode === 'full' || (validationMode === 'draft' && key === 'category')
    const result = validateProfileField(key, profile, { requireFilled, birthBounds })
    if (!result.error) return ''

    const show =
      result.instant ||
      Boolean(touchedFields[key]) ||
      validationMode === 'full' ||
      (validationMode === 'draft' && key === 'category')
    return show ? result.error : ''
  }

  async function save(next?: string) {
    const isFull = Boolean(next)
    setValidationMode(isFull ? 'full' : 'draft')
    setError('')
    setServerFieldErrors({})

    const invalidKeys: ProfileFieldKey[] = []
    const nextTouched: Partial<Record<ProfileFieldKey, boolean>> = {}
    for (const key of PROFILE_FIELD_ORDER) {
      const result = validateProfileField(key, profile, {
        requireFilled: isFull || key === 'category',
        birthBounds,
      })
      if (result.error) {
        invalidKeys.push(key)
        nextTouched[key] = true
        clearFieldTimer(key)
      }
    }

    if (invalidKeys.length > 0) {
      setTouchedFields((prev) => ({ ...prev, ...nextTouched }))
      focusFirstInvalidField(invalidKeys)
      return false
    }

    setBusy(true)
    try {
      await mokaApi('save', profile, 'participant')
      await refresh()
      notify('Draft pendaftaran berhasil disimpan.')
      if (next) navigate(next)
      return true
    } catch (e) {
      if (e instanceof ApiError && e.errors && Object.keys(e.errors).length > 0) {
        const mapped: Partial<Record<ProfileFieldKey, string>> = {}
        const mappedKeys: ProfileFieldKey[] = []
        for (const [k, msg] of Object.entries(e.errors)) {
          if (msg && PROFILE_FIELD_ORDER.includes(k as ProfileFieldKey)) {
            const key = k as ProfileFieldKey
            mapped[key] = msg
            mappedKeys.push(key)
          }
        }
        if (mappedKeys.length > 0) {
          setServerFieldErrors(mapped)
          setTouchedFields((prev) => {
            const updated = { ...prev }
            mappedKeys.forEach((key) => {
              updated[key] = true
            })
            return updated
          })
          focusFirstInvalidField(mappedKeys)
          return false
        }
      }
      setError((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    setBusy(true)
    setError('')
    try {
      await mokaApi('submit', { declaration }, 'participant')
      await refresh()
      setConfirm(false)
      navigate(onboarding ? 'dashboard' : 'status')
      notify('Pendaftaran berhasil dikirim. Selamat datang di dashboard peserta!')
    } catch (e) {
      setError((e as Error).message)
      setConfirm(false)
    } finally {
      setBusy(false)
    }
  }

  const update = (key: keyof typeof profile, value: string | boolean) => {
    setProfile({ ...profile, [key]: value })
    setServerFieldErrors((prev) => {
      if (!prev[key] && !(key === 'category' && prev.height)) return prev
      const next = { ...prev }
      delete next[key]
      if (key === 'category') delete next.height
      return next
    })

    if (key === 'category') {
      clearFieldTimer('category')
      setTouchedFields((prev) => ({
        ...prev,
        category: true,
        ...(profile.height ? { height: true } : {}),
      }))
      return
    }

    if (key === 'eligibility' || key === 'education' || key === 'district' || key === 'birthDate') {
      clearFieldTimer(key)
      const isEmpty = typeof value === 'string' ? !value.trim() : !value
      if (isEmpty && validationMode !== 'full') {
        setTouchedFields((prev) => ({ ...prev, [key]: false }))
      } else {
        setTouchedFields((prev) => ({ ...prev, [key]: true }))
      }
      return
    }

    clearFieldTimer(key)
    const isEmpty = typeof value === 'string' ? !value.trim() : !value
    if (isEmpty && validationMode !== 'full') {
      setTouchedFields((prev) => ({ ...prev, [key]: false }))
      return
    }

    fieldTimersRef.current[key] = window.setTimeout(() => {
      setTouchedFields((prev) => ({ ...prev, [key]: true }))
      delete fieldTimersRef.current[key]
    }, 400)
  }

  if (page === 'dashboard') {
    const primaryInterview = data.interviews[0]
    const physicalInfoBox = (
      <div className="flex gap-3 rounded-xl border border-gold/25 bg-gold/5 p-5">
        <Info size={19} className="mt-0.5 shrink-0 text-gold-dark" />
        <div>
          <Text className="text-xs font-semibold text-ink">
            Informasi tahap berikutnya & berkas fisik
          </Text>
          <Text className="mt-2 text-xs leading-6 text-muted">
            {profile.category
              ? `Kategori ${profile.category} menggunakan map warna ${profile.category === 'Mojang' ? 'merah' : 'biru'}. `
              : ''}
            {data.settings.physicalNote ||
              'Jadwal wawancara akan muncul otomatis apabila kamu dinyatakan lolos administrasi dan jadwal dipublikasikan oleh panitia.'}
          </Text>
        </div>
      </div>
    )
    const compactProfileSummaryCard = (
      <Panel>
        <div className="mb-4 flex items-center gap-2">
          <UserRound size={18} className="text-brand" />
          <Text as="h3" className="font-serif text-xl">
            Ringkasan data diri
          </Text>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 text-xs">
          <div>
            <dt className="text-[10px] text-muted">Kategori</dt>
            <dd className="mt-1 font-medium">{profile.category || 'Peserta'}</dd>
          </div>
          <div>
            <dt className="text-[10px] text-muted">Tinggi & berat badan</dt>
            <dd className="mt-1 font-medium">
              {profile.height || '-'} cm · {profile.weight || '-'} kg
            </dd>
          </div>
          <div>
            <dt className="text-[10px] text-muted">Kecamatan</dt>
            <dd className="mt-1 font-medium">{profile.district || '-'}</dd>
          </div>
          <div>
            <dt className="text-[10px] text-muted">Tanggal kirim</dt>
            <dd className="mt-1 font-medium">{dateLabel(application?.submittedAt)}</dd>
          </div>
        </dl>
        <Button
          variant="ghost"
          className="mt-4 !min-h-7 !px-0 !text-xs"
          onClick={() => navigate('profile')}
        >
          Lihat profil saya
          <ArrowRight size={14} />
        </Button>
      </Panel>
    )
    const fullProfileSummaryCard = (
      <Panel className="flex flex-col justify-between">
        <div>
          <div className="mb-5 flex items-center gap-2">
            <UserRound size={18} className="text-brand" />
            <Text as="h3" className="font-serif text-xl">
              Ringkasan data diri
            </Text>
          </div>
          <dl className="grid grid-cols-2 gap-x-5 gap-y-4 text-xs">
            <div>
              <dt className="text-[10px] text-muted">Nama lengkap</dt>
              <dd className="mt-1 font-medium">{profile.fullName || data.user.name}</dd>
            </div>
            <div>
              <dt className="text-[10px] text-muted">Kategori</dt>
              <dd className="mt-1 font-medium">{profile.category || '-'}</dd>
            </div>
            <div>
              <dt className="text-[10px] text-muted">Email akun</dt>
              <dd className="mt-1 break-all font-medium">{data.user.email}</dd>
            </div>
            <div>
              <dt className="text-[10px] text-muted">Nomor telepon</dt>
              <dd className="mt-1 font-medium">{profile.phone || '-'}</dd>
            </div>
            <div>
              <dt className="text-[10px] text-muted">Tanggal lahir</dt>
              <dd className="mt-1 font-medium">
                {profile.birthDate ? dateLabel(profile.birthDate) : '-'}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] text-muted">Tinggi & berat badan</dt>
              <dd className="mt-1 font-medium">
                {profile.height || '-'} cm · {profile.weight || '-'} kg
              </dd>
            </div>
            <div>
              <dt className="text-[10px] text-muted">Pendidikan / aktivitas</dt>
              <dd className="mt-1 font-medium">{profile.education || '-'}</dd>
            </div>
            <div>
              <dt className="text-[10px] text-muted">Kecamatan</dt>
              <dd className="mt-1 font-medium">{profile.district || '-'}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-[10px] text-muted">Alamat domisili</dt>
              <dd className="mt-1 font-medium leading-6">{profile.address || '-'}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-[10px] text-muted">Tanggal kirim pendaftaran</dt>
              <dd className="mt-1 font-medium">{dateLabel(application?.submittedAt, true)}</dd>
            </div>
          </dl>
        </div>
        <Button
          variant="ghost"
          className="mt-5 !min-h-7 !justify-start !px-0 !text-xs"
          onClick={() => navigate('profile')}
        >
          Lihat profil saya
          <ArrowRight size={14} />
        </Button>
      </Panel>
    )

    return (
      <>
        <PageTitle
          eyebrow={
            hasSelectionResult
              ? 'Ruang peserta · Pengumuman seleksi'
              : 'Ruang peserta · Verifikasi berkas'
          }
          title={`Sampurasun, ${data.user.name.split(' ')[0]}.`}
          description={
            hasSelectionResult
              ? 'Hasil seleksi administrasi telah tersedia. Buka kartu pengumuman untuk melihat keputusan resmi beserta informasi tahap selanjutnya.'
              : 'Pendaftaranmu sedang ditinjau oleh panitia. Pantau status verifikasi dan tahapan kegiatan seleksi di halaman ini.'
          }
        />

        {!hasSelectionResult ? (
          <>
            {!resultsOpen ? (
              <div className="relative mb-7 overflow-hidden rounded-xl bg-cocoa p-7 text-ivory sm:p-8 lg:flex lg:items-end lg:justify-between lg:gap-8">
                <div className="absolute -right-12 -top-12 size-56 rounded-full border border-gold/15" />
                <div className="absolute -right-4 -top-4 size-40 rounded-full border border-gold/15" />
                <div className="relative z-10 max-w-2xl">
                  <Text className="text-[10px] tracking-[0.17em] text-champagne/85">
                    VERIFIKASI BERKAS MOJANG JAJAKA
                  </Text>
                  <Text as="h2" className="mt-4 font-serif text-3xl">
                    Pendaftaranmu sedang diverifikasi.
                  </Text>
                  <Text className="mt-3 text-xs leading-7 text-ivory/85">
                    Seluruh data dan berkas yang kamu kirim sudah terkunci dalam mode baca saja
                    untuk pemeriksaan panitia.
                  </Text>
                  <Text className="mt-4 text-[10px] text-champagne/80">
                    {data.settings.registrationNote ||
                      'Periode pendaftaran aktif menunggu konfirmasi panitia.'}
                  </Text>
                </div>
                <div className="relative z-10 mt-6 shrink-0 lg:mt-0">
                  <Button
                    className="!border-champagne !bg-champagne !text-cocoa hover:!bg-ivory"
                    onClick={() => navigate('status')}
                  >
                    Lihat status & verifikasi
                    <ArrowRight size={16} />
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mb-7 grid gap-5 lg:grid-cols-[1.6fr_1fr]">
                <div className="relative flex flex-col justify-between overflow-hidden rounded-xl bg-cocoa p-7 text-ivory sm:p-8">
                  <div className="absolute -right-12 -top-12 size-56 rounded-full border border-gold/15" />
                  <div className="absolute -right-4 -top-4 size-40 rounded-full border border-gold/15" />
                  <div className="relative z-10">
                    <Text className="text-[10px] tracking-[0.17em] text-champagne/85">
                      VERIFIKASI BERKAS MOJANG JAJAKA
                    </Text>
                    <Text as="h2" className="mt-4 font-serif text-3xl">
                      Pendaftaranmu sedang diverifikasi.
                    </Text>
                    <Text className="mt-3 max-w-xl text-xs leading-7 text-ivory/85">
                      Seluruh data dan berkas yang kamu kirim sudah terkunci dalam mode baca saja
                      untuk pemeriksaan panitia.
                    </Text>
                  </div>
                  <div className="relative z-10 mt-6 flex flex-wrap items-center justify-between gap-4">
                    <Button
                      className="!border-champagne !bg-champagne !text-cocoa hover:!bg-ivory"
                      onClick={() => navigate('status')}
                    >
                      Lihat status & verifikasi
                      <ArrowRight size={16} />
                    </Button>
                    <Text className="text-[10px] text-champagne/80">
                      {data.settings.registrationNote ||
                        'Periode pendaftaran aktif menunggu konfirmasi panitia.'}
                    </Text>
                  </div>
                </div>
                <SelectionResult data={data} hasResult={false} />
              </div>
            )}

            <Panel className="mb-7">
              <Text as="h3" className="mb-6 text-sm font-semibold">
                Langkah pendaftaranmu
              </Text>
              <Stepper current={2} />
            </Panel>

            <div className="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
              <Panel>
                <div className="mb-5 flex items-center justify-between gap-3">
                  <div>
                    <Text as="h3" className="font-serif text-xl">
                      Berkas pendaftaranmu
                    </Text>
                    <Text className="mt-1 text-xs text-muted">
                      Status pemeriksaan tiap berkas dalam mode baca saja.
                    </Text>
                  </div>
                  <span className="text-xs font-medium text-brand">
                    {count} / {requiredTypes.length} lengkap
                  </span>
                </div>
                <div className="space-y-0">
                  {uploadDocumentTypes.map((type) => {
                    const doc = getDoc(type.key)
                    if (!doc && !type.required) return null
                    return (
                      <div
                        key={type.key}
                        className="flex flex-wrap items-center gap-3 border-b border-line/65 py-3 last:border-0"
                      >
                        {doc ? (
                          <CheckCircle2 size={16} className="shrink-0 text-success" />
                        ) : (
                          <span className="size-4 shrink-0 rounded-full border border-line" />
                        )}
                        <div className="min-w-0 flex-1">
                          <Text className="text-xs font-medium">{type.name}</Text>
                          <Text className="mt-0.5 truncate text-[10px] text-muted">
                            {doc
                              ? `${doc.originalName || doc.filename} · ${documentStatusLabels[doc.reviewStatus || 'uploaded']}`
                              : 'Belum diunggah'}
                          </Text>
                        </div>
                        {doc ? (
                          <Button
                            variant="ghost"
                            className="!min-h-7 !px-2 !py-1 !text-[11px]"
                            onClick={() => setPreviewDoc(doc)}
                          >
                            <Eye size={13} />
                            Tinjau
                          </Button>
                        ) : (
                          <span className="text-[10px] text-muted">-</span>
                        )}
                      </div>
                    )
                  })}
                </div>
                <Button
                  variant="ghost"
                  className="mt-4 !min-h-8 !px-0 !text-xs"
                  onClick={() => navigate('documents')}
                >
                  Lihat seluruh dokumen & template
                  <ArrowRight size={14} />
                </Button>
              </Panel>
              <div className="space-y-6">
                {physicalInfoBox}
                {compactProfileSummaryCard}
              </div>
            </div>
          </>
        ) : (
          <>
            <SelectionResult data={data} hasResult onRevealed={() => void refresh()} />

            {data.selectionResultViewed && status === 'accepted' && (
              <div className="mb-7 space-y-5">
                {primaryInterview ? (
                  <ScheduleCard schedule={primaryInterview} showStatusBadge={false} />
                ) : (
                  <Panel>
                    <Text as="h3" className="font-serif text-xl">
                      Jadwal wawancara belum dipublikasikan
                    </Text>
                    <Text className="mt-2 text-xs leading-6 text-muted">
                      Jadwal wawancara akan muncul otomatis di sini setelah diterbitkan oleh panitia
                      MOKA Kabupaten Bogor.
                    </Text>
                  </Panel>
                )}
                {(data.settings.whatsappGroupUrl ||
                  data.settings.interviewRequirementsNote ||
                  data.settings.contactPersonInfo) && (
                  <Panel className="!border-success/25 !bg-success/5">
                    <Text as="h3" className="font-serif text-xl text-cocoa">
                      Informasi tindak lanjut peserta lolos
                    </Text>
                    {data.settings.interviewRequirementsNote && (
                      <Text className="mt-2.5 whitespace-pre-wrap text-xs leading-7 text-muted">
                        {data.settings.interviewRequirementsNote}
                      </Text>
                    )}
                    {(data.settings.contactPersonName || data.settings.contactPersonInfo) && (
                      <Text className="mt-3 text-xs text-ink">
                        Narahubung:{' '}
                        <span className="font-medium">
                          {[data.settings.contactPersonName, data.settings.contactPersonInfo]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </Text>
                    )}
                    {data.settings.whatsappGroupUrl &&
                      /^https?:\/\//.test(data.settings.whatsappGroupUrl) && (
                        <AppLink
                          href={data.settings.whatsappGroupUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-xs font-medium text-ivory hover:bg-brand-dark"
                        >
                          Gabung Grup WhatsApp Peserta Lolos
                          <ExternalLink size={14} />
                        </AppLink>
                      )}
                  </Panel>
                )}
              </div>
            )}

            {data.selectionResultViewed && status === 'rejected' && (
              <Panel className="mb-7 !border-gold/40">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-brand/6 text-brand">
                    <FoldedHandsIcon size={28} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <Text as="h3" className="font-serif text-2xl text-cocoa">
                      Terima kasih telah melangkah bersama MOKA.
                    </Text>
                    <Text className="mt-2.5 max-w-3xl text-xs leading-7 text-muted">
                      Keberanianmu untuk mendaftar dan memperkenalkan potensi diri sudah menjadi
                      pencapaian yang berarti. Jangan berhenti bertumbuh dan terus bawa semangat
                      budaya Kabupaten Bogor di mana pun kamu berkarya.
                    </Text>
                    <blockquote className="mt-4 border-l-2 border-gold pl-4 font-serif text-sm italic leading-7 text-ink">
                      &ldquo;Setiap langkah yang belum sampai di tujuan hari ini sedang membentuk
                      pijakan yang lebih kuat untuk kesempatan berikutnya.&rdquo;
                    </blockquote>
                  </div>
                </div>
              </Panel>
            )}

            <div className="grid gap-6 lg:grid-cols-2">
              {fullProfileSummaryCard}
              <Panel className="flex flex-col justify-between">
                <div>
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div>
                      <Text as="h3" className="font-serif text-xl">
                        Arsip berkas terkirim
                      </Text>
                      <Text className="mt-1 text-xs text-muted">
                        Tersimpan final dalam mode baca saja.
                      </Text>
                    </div>
                    <Text className="text-xs font-medium text-muted">
                      {count} / {requiredTypes.length} lengkap
                    </Text>
                  </div>
                  <div className="divide-y divide-line/65">
                    {uploadDocumentTypes.map((type) => {
                      const doc = getDoc(type.key)
                      if (!doc) return null
                      return (
                        <div
                          key={type.key}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <FileCheck2 size={15} className="shrink-0 text-success" />
                            <Text className="truncate text-xs font-medium">{type.name}</Text>
                          </div>
                          <Button
                            variant="ghost"
                            className="!min-h-7 shrink-0 !px-2 !py-1 !text-[11px]"
                            onClick={() => setPreviewDoc(doc)}
                          >
                            <Eye size={13} />
                            Tinjau
                          </Button>
                        </div>
                      )
                    })}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  className="mt-4 !min-h-8 !justify-start !px-0 !text-xs"
                  onClick={() => navigate('documents')}
                >
                  Buka dokumen & template
                  <ArrowRight size={14} />
                </Button>
              </Panel>
            </div>
          </>
        )}
        {data.timelines && data.timelines.length > 0 && (
          <Panel className="mt-6">
            <div className="mb-5 flex items-center gap-2">
              <CalendarDays size={18} className="text-brand" />
              <Text as="h3" className="font-serif text-xl">
                Tahapan kegiatan seleksi
              </Text>
            </div>
            <ol className="space-y-4 border-l border-line pl-5">
              {data.timelines.map((item) => (
                <li key={item.id} className="relative">
                  <span className="absolute -left-[25px] top-1.5 size-2 rounded-full bg-brand" />
                  <Text className="text-sm font-semibold text-ink">{item.title}</Text>
                  {(item.startDate || item.endDate) && (
                    <Text className="mt-0.5 text-[11px] font-medium text-brand">
                      {item.startDate ? dateLabel(item.startDate, true) : 'Jadwal menyusul'}
                      {item.endDate ? ` — ${dateLabel(item.endDate, true)}` : ''}
                    </Text>
                  )}
                  {item.description && (
                    <Text className="mt-1 text-xs leading-6 text-muted">{item.description}</Text>
                  )}
                </li>
              ))}
            </ol>
          </Panel>
        )}
        <FilePreview document={previewDoc} onClose={() => setPreviewDoc(undefined)} />
      </>
    )
  }

  if (page === 'form')
    return (
      <>
        <PageTitle
          title="Formulir pendaftaran"
          description="Lengkapi kategori, data diri, tinggi dan berat badan, serta konfirmasi persyaratan sebelum menyiapkan dokumen."
        />
        {status === 'draft' && regClosed ? (
          <Alert tone="error" className="mb-6">
            Batas akhir pendaftaran telah berakhir pada{' '}
            <strong>{dateLabel(data.settings.registrationDeadline, true)}</strong>. Formulir,
            unggahan, dan pengiriman pendaftaran sudah ditutup.
          </Alert>
        ) : locked ? (
          <Alert className="mb-6">
            Pendaftaran sudah dikirim. Data dan dokumen kini bersifat baca saja dan tidak dapat
            diubah kembali.
          </Alert>
        ) : null}
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            void save('documents')
          }}
          className="space-y-6"
        >
          <Panel>
            <Text as="h2" className="mb-2 font-serif text-xl">
              Pilih kategorimu
            </Text>
            <Text className="mb-5 text-xs leading-6 text-muted">
              Kategori membantu menyesuaikan persyaratan dan ketentuan dokumenmu.
            </Text>
            <div className="grid gap-4 sm:grid-cols-2">
              {(['Mojang', 'Jajaka'] as const).map((category, idx) => {
                const isSelected = profile.category === category
                const isJajaka = category === 'Jajaka'
                const accentColor = isJajaka ? 'var(--moka-cat-jajaka)' : 'var(--moka-cat-mojang)'
                const accentBg = isJajaka ? 'var(--moka-cat-jajaka-bg)' : 'var(--moka-cat-mojang-bg)'
                const accentTint = isJajaka
                  ? 'var(--moka-cat-jajaka-tint)'
                  : 'var(--moka-cat-mojang-tint)'
                const hasCategoryError = Boolean(getFieldError('category'))
                return (
                  <Button
                    key={category}
                    id={idx === 0 ? 'moka-field-category' : undefined}
                    disabled={locked}
                    variant="secondary"
                    aria-pressed={isSelected}
                    style={
                      isSelected
                        ? { borderColor: accentColor, backgroundColor: accentBg }
                        : undefined
                    }
                    className={`!justify-start !gap-4 !p-5 !text-left transition-colors duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      !isSelected && hasCategoryError ? '!border-danger' : ''
                    }`}
                    onClick={() => update('category', category)}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        backgroundColor: isSelected ? accentColor : accentTint,
                        color: isSelected ? '#fbf6f0' : accentColor,
                      }}
                      className="flex size-10 shrink-0 items-center justify-center rounded-full font-serif text-lg font-bold transition-colors duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    >
                      {isJajaka ? 'J' : 'M'}
                    </span>
                    <span className="flex-1">
                      <span
                        style={{ color: isSelected ? accentColor : undefined }}
                        className="block font-serif text-xl transition-colors duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      >
                        {category}
                      </span>
                      <span className="mt-1 block text-[11px] font-normal text-muted">
                        {isJajaka ? 'Laki-laki · Map biru' : 'Perempuan · Map merah'}
                      </span>
                    </span>
                    <span
                      style={
                        isSelected
                          ? { borderColor: accentColor, backgroundColor: accentColor, color: '#fbf6f0' }
                          : undefined
                      }
                      className="flex size-4 shrink-0 items-center justify-center rounded-full border border-line transition-colors duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    >
                      {isSelected && <Check size={11} />}
                    </span>
                  </Button>
                )
              })}
            </div>
            {getFieldError('category') && (
              <p
                role="alert"
                className="mt-3 flex items-start gap-1.5 text-xs font-normal leading-relaxed text-danger"
              >
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{getFieldError('category')}</span>
              </p>
            )}
          </Panel>
          <Panel>
            <Text as="h2" className="mb-6 font-serif text-xl">
              Data diri & domisili
            </Text>
            <fieldset disabled={locked} className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
              <Field label="Nama lengkap" required error={getFieldError('fullName')}>
                <Input
                  id="moka-field-fullName"
                  invalid={Boolean(getFieldError('fullName'))}
                  value={profile.fullName}
                  onChange={(e) => update('fullName', sanitizePersonNameInput(e.target.value))}
                  onBlur={() => markTouched('fullName')}
                  autoComplete="name"
                  minLength={FIELD_LIMITS.NAME_MIN}
                  maxLength={FIELD_LIMITS.NAME_MAX}
                  placeholder="Sesuai KTP / KK"
                />
              </Field>
              <Field
                label="Nomor telepon"
                required
                hint="Diawali 08, 10–15 digit angka."
                error={getFieldError('phone')}
              >
                <Input
                  id="moka-field-phone"
                  invalid={Boolean(getFieldError('phone'))}
                  value={profile.phone}
                  onChange={(e) =>
                    update('phone', sanitizeDigitsInput(e.target.value, FIELD_LIMITS.PHONE_MAX))
                  }
                  onBlur={() => markTouched('phone')}
                  type="tel"
                  inputMode="numeric"
                  maxLength={FIELD_LIMITS.PHONE_MAX}
                  autoComplete="tel"
                  placeholder="08xxxxxxxxxx (10–15 digit)"
                />
              </Field>
              <Field
                label="Tanggal lahir"
                required
                hint="Rentang usia 17–24 tahun."
                error={getFieldError('birthDate')}
              >
                <Input
                  id="moka-field-birthDate"
                  invalid={Boolean(getFieldError('birthDate'))}
                  type="date"
                  min={birthBounds.min}
                  max={birthBounds.max}
                  value={profile.birthDate}
                  onChange={(e) => update('birthDate', e.target.value)}
                  onBlur={() => markTouched('birthDate')}
                />
              </Field>
              <Field
                label="Tinggi badan (cm)"
                required
                hint={
                  profile.category
                    ? `Wajib ${getMinHeightForCategory(profile.category)}–${FIELD_LIMITS.HEIGHT_MAX} cm untuk kategori ${profile.category}.`
                    : 'Mojang: 165–220 cm · Jajaka: 170–220 cm (pilih kategori terlebih dahulu).'
                }
                error={getFieldError('height')}
              >
                <Input
                  id="moka-field-height"
                  invalid={Boolean(getFieldError('height'))}
                  type="number"
                  inputMode="numeric"
                  min={getMinHeightForCategory(profile.category)}
                  max={FIELD_LIMITS.HEIGHT_MAX}
                  step="1"
                  onKeyDown={blockInvalidIntegerKeys}
                  value={profile.height}
                  onChange={(e) => update('height', sanitizeDigitsInput(e.target.value, 3))}
                  onBlur={() => markTouched('height')}
                  placeholder={profile.category === 'Jajaka' ? 'Contoh: 172' : 'Contoh: 167'}
                />
              </Field>
              <Field
                label="Berat badan (kg)"
                required
                hint={`Isi berat badan aktual (${FIELD_LIMITS.WEIGHT_MIN}–${FIELD_LIMITS.WEIGHT_MAX} kg, maks. 1 angka desimal).`}
                error={getFieldError('weight')}
              >
                <Input
                  id="moka-field-weight"
                  invalid={Boolean(getFieldError('weight'))}
                  type="number"
                  inputMode="decimal"
                  min={FIELD_LIMITS.WEIGHT_MIN}
                  max={FIELD_LIMITS.WEIGHT_MAX}
                  step="0.1"
                  onKeyDown={blockInvalidDecimalKeys}
                  value={profile.weight}
                  onChange={(e) => update('weight', sanitizeWeightInput(e.target.value))}
                  onBlur={() => markTouched('weight')}
                  placeholder="Contoh: 58.5"
                />
              </Field>
              <Field
                label="Pendidikan / aktivitas saat ini"
                required
                error={getFieldError('education')}
              >
                <SearchableSelect
                  id="moka-field-education"
                  invalid={Boolean(getFieldError('education'))}
                  value={profile.education}
                  onChange={(value) => update('education', value)}
                  onBlur={() => markTouched('education')}
                  options={EDUCATION_CATEGORIES}
                  disabled={locked}
                  placeholder="Pilih pendidikan atau aktivitas"
                  searchPlaceholder="Cari pendidikan / aktivitas..."
                  ariaLabel="Pendidikan atau aktivitas saat ini"
                />
              </Field>
              <Field label="Kecamatan" required error={getFieldError('district')}>
                <SearchableSelect
                  id="moka-field-district"
                  invalid={Boolean(getFieldError('district'))}
                  value={profile.district}
                  onChange={(value) => update('district', value)}
                  onBlur={() => markTouched('district')}
                  options={BOGOR_DISTRICTS}
                  disabled={locked}
                  placeholder="Pilih kecamatan di Kabupaten Bogor"
                  searchPlaceholder="Cari nama kecamatan..."
                  ariaLabel="Kecamatan di Kabupaten Bogor"
                />
              </Field>
              <div className="sm:col-span-2">
                <Field
                  label="Alamat domisili"
                  required
                  hint={`Maksimal ${FIELD_LIMITS.ADDRESS_MAX} karakter.`}
                  error={getFieldError('address')}
                >
                  <Textarea
                    id="moka-field-address"
                    invalid={Boolean(getFieldError('address'))}
                    value={profile.address}
                    maxLength={FIELD_LIMITS.ADDRESS_MAX}
                    onChange={(e) =>
                      update(
                        'address',
                        sanitizeSafeTextInput(e.target.value, FIELD_LIMITS.ADDRESS_MAX, {
                          multiline: true,
                        }),
                      )
                    }
                    onBlur={() => markTouched('address')}
                    placeholder="Alamat lengkap sesuai bukti domisili"
                    autoComplete="street-address"
                  />
                </Field>
              </div>
            </fieldset>
          </Panel>
          <Panel>
            <Text as="h2" className="mb-2 font-serif text-xl">
              Kenali persyaratannya
            </Text>
            <Text className="mb-5 text-xs leading-6 text-muted">
              Acuan dari pamflet pendaftaran. Daftar periksa bukan penetapan kelulusan otomatis.
            </Text>
            <div className="space-y-3">
              {requirements.map((requirement) => (
                <div key={requirement} className="flex gap-3 text-xs leading-6 text-muted">
                  <CheckCircle2 size={15} className="mt-1 shrink-0 text-brand/65" />
                  {requirement}
                </div>
              ))}
            </div>
            <div id="moka-field-eligibility" tabIndex={-1} className="mt-6 border-t border-line pt-5 outline-none">
              <Checkbox
                checked={profile.eligibility}
                disabled={locked}
                onChange={(value) => update('eligibility', value)}
              >
                Saya sudah membaca dan memahami persyaratan pendaftaran. Data dan kelayakan tetap
                akan diverifikasi panitia.
              </Checkbox>
              {getFieldError('eligibility') && (
                <p
                  role="alert"
                  className="mt-2.5 flex items-start gap-1.5 text-xs font-normal leading-relaxed text-danger"
                >
                  <AlertCircle size={14} className="mt-0.5 shrink-0" />
                  <span>{getFieldError('eligibility')}</span>
                </p>
              )}
            </div>
          </Panel>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button variant="secondary" onClick={() => void save()} busy={busy} disabled={locked}>
              Simpan draft
            </Button>
            <Button type="submit" busy={busy} disabled={locked}>
              Simpan & lanjut ke dokumen
              <ArrowRight size={16} />
            </Button>
          </div>
        </form>
      </>
    )

  if (page === 'documents')
    return (
      <>
        <PageTitle
          title="Dokumen & template"
          description={
            onboarding
              ? 'Unduh template CV dan referensi yang tersedia, lalu unggah lima dokumen wajib sebelum mengirim pendaftaran.'
              : 'Seluruh berkas yang telah dikirim bersifat final. Anda dapat meninjau pratinjau dokumen dan mengunduh ulang salinan berkas.'
          }
        >
          {!onboarding && (
            <Button variant="secondary" onClick={() => setEditProfileModal(true)}>
              <FileText size={15} />
              Tinjau data formulir
            </Button>
          )}
        </PageTitle>
        <div
          style={
            profile.category === 'Mojang' || profile.category === 'Jajaka'
              ? {
                  borderColor:
                    profile.category === 'Jajaka'
                      ? 'var(--moka-cat-jajaka)'
                      : 'var(--moka-cat-mojang)',
                  backgroundColor:
                    profile.category === 'Jajaka'
                      ? 'var(--moka-cat-jajaka-bg)'
                      : 'var(--moka-cat-mojang-bg)',
                }
              : undefined
          }
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper px-5 py-4 transition-colors duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        >
          <div className="flex items-center gap-3">
            <FolderOpen
              size={21}
              style={{
                color:
                  profile.category === 'Jajaka'
                    ? 'var(--moka-cat-jajaka)'
                    : 'var(--moka-cat-mojang)',
              }}
              className="shrink-0 transition-colors duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
            />
            <div>
              <Text className="text-sm font-semibold">
                {profile.category
                  ? `Kategori ${profile.category} (${profile.category === 'Mojang' ? 'Perempuan' : 'Laki-laki'}) · Map ${profile.category === 'Mojang' ? 'merah' : 'biru'}`
                  : 'Kategori belum dipilih'}
              </Text>
              <Text className="mt-1 text-[10px] text-muted">
                Berkas digital tidak menggantikan ketentuan map fisik.
              </Text>
            </div>
          </div>
          <Text
            className={`text-xs font-medium ${count === requiredTypes.length ? 'text-success' : 'text-muted'}`}
          >
            {count} dari {requiredTypes.length} berkas wajib
          </Text>
        </div>
        {!application && (
          <Alert className="mb-5">
            <span>Simpan data pendaftaran terlebih dahulu untuk mulai mengunggah. </span>
            <Button
              variant="ghost"
              onClick={() => navigate('form')}
              className="!min-h-0 !p-0 !text-xs"
            >
              Buka formulir
              <ArrowRight size={12} />
            </Button>
          </Alert>
        )}
        {status === 'draft' && regClosed && (
          <Alert tone="error" className="mb-5">
            Batas akhir pendaftaran telah berakhir pada{' '}
            <strong>{dateLabel(data.settings.registrationDeadline, true)}</strong>. Formulir,
            unggahan, dan pengiriman pendaftaran sudah ditutup.
          </Alert>
        )}
        {!onboarding && (
          <Alert className="mb-5">
            <div className="flex items-start gap-2">
              <LockKeyhole size={16} className="mt-0.5 shrink-0 text-brand" />
              <div>
                <Text className="font-semibold text-ink">
                  Mode baca saja setelah pengiriman
                </Text>
                <Text className="mt-1 text-xs">
                  Pendaftaran telah dikirim. Anda hanya dapat meninjau atau mengunduh berkas dan
                  tidak dapat mengubah ataupun menambah dokumen baru.
                </Text>
              </div>
            </div>
          </Alert>
        )}
        {error && (
          <Alert tone="error" className="mb-5">
            {error}
          </Alert>
        )}
        <section className="mb-8">
          <Text as="h2" className="mb-2 font-serif text-xl">
            01. Template dokumen & CV
          </Text>
          <Text className="mb-4 text-xs leading-6 text-muted">
            Surat izin orang tua dan formulir pendaftaran hanya untuk diunduh, sedangkan Template CV
            dapat diunduh terlebih dahulu lalu diisi dan diunggah pada bagian 02 di bawah.
          </Text>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {downloadTemplateTypes.map((type) => {
              const url = templateURL(
                type.key === 'parentPermission'
                  ? data.settings.parentPermissionTemplate
                  : data.settings.registrationFormTemplate,
                type.dummyURL,
              )
              const dummy = url === type.dummyURL
              return (
                <Panel key={type.key} className="flex flex-col justify-between">
                  <div>
                    <div className="mb-3 flex items-center gap-3">
                      <span className="flex size-10 items-center justify-center rounded-lg bg-brand/5 text-brand">
                        <Download size={20} />
                      </span>
                      <div>
                        <Text as="h3" className="text-sm font-semibold">
                          {type.name}
                        </Text>
                        <Text className="mt-1 text-[10px] text-muted">
                          {participantLive
                            ? 'Format PDF · Unduh saja'
                            : dummy
                              ? 'PDF Dummy · Unduh saja'
                              : 'Tautan panitia · Unduh saja'}
                        </Text>
                      </div>
                    </div>
                    <Text className="mb-4 text-xs leading-6 text-muted">
                      Hanya perlu diunduh. Tidak perlu diunggah kembali ke portal.
                    </Text>
                  </div>
                  <AppLink
                    href={url}
                    download
                    className="inline-flex min-h-10 w-fit items-center gap-2 rounded-lg border border-line px-4 py-2.5 text-xs font-semibold text-brand hover:border-brand/40"
                  >
                    <Download size={15} />
                    Unduh template
                  </AppLink>
                </Panel>
              )
            })}
            <Panel className="flex flex-col justify-between !border-brand/30">
              <div>
                <div className="mb-3 flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-brand/10 text-brand">
                    <FileText size={20} />
                  </span>
                  <div>
                    <Text as="h3" className="text-sm font-semibold">
                      Template Curriculum Vitae (CV)
                    </Text>
                    <Text className="mt-1 text-[10px] text-brand">
                      {participantLive
                        ? 'Format PDF · Unduh lalu unggah kembali'
                        : 'PDF Dummy · Unduh lalu unggah kembali'}
                    </Text>
                  </div>
                </div>
                <Text className="mb-4 text-xs leading-6 text-muted">
                  Unduh template CV terlebih dahulu, lengkapi pengalamanmu, lalu unggah pada kartu
                  Curriculum Vitae (CV) di bawah.
                </Text>
              </div>
              <AppLink
                href={cvTemplateUrl}
                download
                className="inline-flex min-h-10 w-fit items-center gap-2 rounded-lg border border-brand/30 bg-brand/5 px-4 py-2.5 text-xs font-semibold text-brand hover:bg-brand/10"
              >
                <Download size={15} />
                Unduh template CV
              </AppLink>
            </Panel>
          </div>
        </section>
        {[
          {
            title: '02. Dokumen wajib',
            types: uploadDocumentTypes.filter((d) => d.required),
          },
          { title: '03. Dokumen opsional', types: uploadDocumentTypes.filter((d) => !d.required) },
        ].map((group) => (
          <section key={group.title} className="mb-8">
            <Text as="h2" className="mb-4 font-serif text-xl">
              {group.title}
            </Text>
            <div className="grid items-start gap-4 sm:grid-cols-2">
              {group.types.map((type) => (
                <DocumentUpload
                  key={type.key}
                  type={type}
                  doc={getDoc(type.key)}
                  locked={!canUpdateDocs || !application}
                  onUploaded={refresh}
                  notify={notify}
                />
              ))}
            </div>
          </section>
        ))}
        {onboarding ? (
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="secondary" onClick={() => navigate('form')}>
              <ArrowLeft size={16} />
              Kembali ke formulir
            </Button>
            <Button onClick={() => navigate('preview')}>
              Lanjut ke pratinjau & kirim
              <ArrowRight size={16} />
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="secondary" onClick={() => navigate('dashboard')}>
              <ArrowLeft size={16} />
              Kembali ke dashboard
            </Button>
            <Button onClick={() => navigate('status')}>
              Lihat status & verifikasi
              <ArrowRight size={16} />
            </Button>
          </div>
        )}
        <Modal
          open={editProfileModal}
          onClose={() => setEditProfileModal(false)}
          title="Ringkasan data formulir"
          wide
        >
          <div className="space-y-5">
            <fieldset disabled className="grid gap-4 sm:grid-cols-2">
              <Field label="Kategori peserta" required>
                <Input value={profile.category} readOnly disabled />
              </Field>
              <Field label="Nama lengkap" required>
                <Input value={profile.fullName} readOnly disabled />
              </Field>
              <Field label="Nomor telepon" required>
                <Input value={profile.phone} readOnly disabled />
              </Field>
              <Field label="Tanggal lahir" required>
                <Input type="date" value={profile.birthDate} readOnly disabled />
              </Field>
              <Field label="Tinggi badan (cm)" required>
                <Input type="number" value={profile.height} readOnly disabled />
              </Field>
              <Field label="Berat badan (kg)" required>
                <Input type="number" value={profile.weight} readOnly disabled />
              </Field>
              <Field label="Pendidikan / aktivitas" required>
                <Input value={profile.education} readOnly disabled />
              </Field>
              <Field label="Kecamatan" required>
                <Input value={profile.district} readOnly disabled />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Alamat domisili" required>
                  <Textarea value={profile.address} readOnly disabled />
                </Field>
              </div>
            </fieldset>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setEditProfileModal(false)}>
                Tutup
              </Button>
            </div>
          </div>
        </Modal>
      </>
    )

  if (page === 'preview')
    return (
      <>
        <PageTitle
          title="Pratinjau & kirim pendaftaran"
          description="Pastikan seluruh data dan berkas sudah benar. Setelah dikirim, pendaftaran bersifat final dan hanya dapat ditinjau."
        />
        {status === 'draft' && regClosed && (
          <Alert tone="error" className="mb-6">
            Batas akhir pendaftaran telah berakhir pada{' '}
            <strong>{dateLabel(data.settings.registrationDeadline, true)}</strong>. Formulir,
            unggahan, dan pengiriman pendaftaran sudah ditutup.
          </Alert>
        )}
        {(!profileComplete || missing.length > 0) && (
          <Alert tone="error" className="mb-6">
            <Text className="font-medium">Pendaftaran belum lengkap.</Text>
            {!profileComplete && (
              <Text className="mt-1 text-xs">
                Lengkapi seluruh data diri (termasuk tinggi & berat badan) dan persetujuan
                persyaratan.
              </Text>
            )}
            {missing.length > 0 && (
              <Text className="mt-1 text-xs">
                Berkas wajib belum diunggah: {missing.map((type) => type.name).join(', ')}.
              </Text>
            )}
          </Alert>
        )}
        <Panel className="mb-6">
          <div className="mb-5 flex items-center justify-between">
            <Text as="h2" className="font-serif text-xl">
              Ringkasan data diri
            </Text>
            <Button
              variant="ghost"
              className="!min-h-6 !p-0 !text-xs"
              onClick={() => navigate('form')}
            >
              Perbaiki data
              <ArrowRight size={13} />
            </Button>
          </div>
          <dl className="grid gap-6 text-sm sm:grid-cols-2">
            {[
              ['Nama lengkap', profile.fullName],
              ['Kategori', profile.category],
              ['Email', data.user.email],
              ['Telepon', profile.phone],
              ['Tanggal lahir', profile.birthDate ? dateLabel(profile.birthDate) : ''],
              ['Tinggi badan', profile.height ? `${profile.height} cm` : ''],
              ['Berat badan', profile.weight ? `${profile.weight} kg` : ''],
              ['Pendidikan / aktivitas', profile.education],
              ['Kecamatan', profile.district],
              ['Domisili', profile.address],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="mb-2 text-xs text-muted">{label}</dt>
                <dd className="leading-6">{value || 'Belum diisi'}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel className="mb-6">
          <Text as="h2" className="mb-5 font-serif text-xl">
            Berkas terlampir
          </Text>
          <div className="divide-y divide-line">
            {uploadDocumentTypes.map((type) => {
              const doc = getDoc(type.key)
              return (
                <div key={type.key} className="flex flex-wrap items-center gap-3 py-4">
                  <FileText size={18} className="text-brand" />
                  <div className="min-w-0 flex-1">
                    <Text className="text-sm">
                      {type.name}
                      {!type.required && (
                        <span className="ml-2 text-[10px] text-muted">(opsional)</span>
                      )}
                    </Text>
                    <Text className="mt-1 truncate text-[10px] text-muted">
                      {doc?.originalName || doc?.filename || 'Belum diunggah'}
                    </Text>
                  </div>
                  {doc ? (
                    <Button
                      variant="ghost"
                      className="!min-h-7 !p-0 !text-xs !font-medium"
                      onClick={() => setPreviewDoc(doc)}
                    >
                      Tinjau berkas
                    </Button>
                  ) : (
                    <span className="text-xs text-muted">-</span>
                  )}
                </div>
              )
            })}
          </div>
        </Panel>
        <FilePreview document={previewDoc} onClose={() => setPreviewDoc(undefined)} />
        {error && (
          <Alert tone="error" className="mb-6">
            {error}
          </Alert>
        )}
        <Panel>
          <Checkbox checked={declaration} onChange={setDeclaration} disabled={locked}>
            Saya telah memeriksa data dan berkas yang dilampirkan. Saya memahami setelah dikirim
            berkas tidak dapat diubah kembali, dan keputusan seleksi sepenuhnya menjadi kewenangan
            panitia/juri.
          </Checkbox>
          <div className="mt-6 flex flex-wrap justify-between gap-3">
            <Button variant="secondary" onClick={() => navigate('documents')}>
              <ArrowLeft size={16} />
              Periksa berkas
            </Button>
            <Button
              disabled={locked || !profileComplete || !!missing.length || !declaration}
              onClick={() => setConfirm(true)}
            >
              Kirim pendaftaran
              <ArrowRight size={16} />
            </Button>
          </div>
        </Panel>
        <Modal open={confirm} onClose={() => setConfirm(false)} title="Siap mengirim pendaftaran?">
          <Text className="text-sm leading-7 text-muted">
            Data dan {count} dokumen wajib akan dikirim untuk diperiksa panitia. Setelah pengiriman,
            dokumen hanya dapat ditinjau dan tidak dapat diubah kembali.
          </Text>
          <div className="mt-6 flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              Periksa lagi
            </Button>
            <Button onClick={() => void submit()} busy={busy}>
              Ya, kirim pendaftaran
            </Button>
          </div>
        </Modal>
      </>
    )

  if (page === 'status')
    return (
      <>
        <PageTitle
          title="Status & verifikasi"
          description="Pantau status pemeriksaan berkas dan akses kartu hasil seleksi melalui Dashboard."
        />
        <Panel className="mb-6">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div>
              <Text
                className={`text-xs font-medium ${status === 'draft' ? 'text-muted' : 'text-gold-dark'}`}
              >
                {status === 'draft'
                  ? statusLabels.draft
                  : hasSelectionResult
                    ? 'Hasil seleksi tersedia'
                    : 'Dalam proses verifikasi'}
              </Text>
              <Text as="h2" className="mt-3 font-serif text-2xl">
                {status === 'draft'
                  ? 'Pendaftaranmu masih berupa draft.'
                  : hasSelectionResult
                    ? 'Hasil seleksi sudah dapat dibuka.'
                    : 'Terima kasih. Pendaftaranmu telah diterima.'}
              </Text>
              <Text className="mt-3 max-w-xl text-sm leading-7 text-muted">
                {status === 'draft'
                  ? 'Lengkapi formulir dan berkas, kemudian kirim agar pendaftaranmu dapat ditinjau.'
                  : hasSelectionResult
                    ? 'Keputusan administrasi bersifat privat. Buka kartu Hasil seleksi MOKA pada Dashboard dan tekan tombol Lihat hasil seleksi untuk melihat hasil resmimu.'
                    : 'Panitia sedang meninjau data dan berkasmu. Berkas bersifat final selama proses seleksi.'}
              </Text>
            </div>
            <ShieldCheck size={40} strokeWidth={1} className="text-brand/40" />
          </div>
          <div className="mt-7 border-t border-line pt-6">
            <Stepper current={locked ? (hasSelectionResult ? 3 : 2) : 1} />
          </div>
        </Panel>
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          <Panel>
            <Text className="text-xs text-muted">Pendaftaran dikirim</Text>
            <Text className="mt-3 text-sm font-medium">
              {dateLabel(application?.submittedAt, true)}
            </Text>
          </Panel>
          <Panel>
            <Text className="text-xs text-muted">Pembaruan terakhir</Text>
            <Text className="mt-3 text-sm font-medium">
              {dateLabel(application?.updatedAt, true)}
            </Text>
          </Panel>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => navigate('dashboard')}>
            <Eye size={16} />
            Buka Dashboard & hasil seleksi
            <ArrowRight size={16} />
          </Button>
          <Button variant="secondary" onClick={() => navigate('documents')}>
            <ClipboardCheck size={16} />
            Tinjau dokumen terkirim
          </Button>
        </div>
      </>
    )

  if (page === 'schedule')
    return (
      <>
        <PageTitle
          title="Jadwal wawancara"
          description="Informasi jadwal pribadi dari panitia. Wawancara berlangsung di luar sistem."
        />
        {application?.status === 'accepted' && resultsOpen ? (
          data.interviews.length ? (
            <div className="space-y-5">
              {data.interviews.map((interview) => (
                <ScheduleCard key={interview.id} schedule={interview} showStatusBadge={false} />
              ))}
            </div>
          ) : (
            <Panel>
              <Empty
                icon={<CalendarDays size={25} />}
                title="Jadwal belum dipublikasikan"
                description="Jadwal akan terlihat setelah panitia menerbitkannya untuk akunmu. Tidak ada tindakan yang diperlukan saat ini."
              />
            </Panel>
          )
        ) : (
          <Panel>
            <Empty
              icon={<ShieldCheck size={25} />}
              title="Jadwal belum tersedia"
              description="Jadwal wawancara hanya tersedia bagi peserta yang lolos administrasi setelah jadwal pembukaan hasil tiba dan diterbitkan panitia."
            />
          </Panel>
        )}
      </>
    )

  return (
    <>
      <PageTitle
        title="Profil peserta"
        description="Informasi akun dan ringkasan identitas pendaftaran."
      />
      <Panel>
        <div className="mb-7 flex items-center gap-4">
          <ProfilePicture
            data={data}
            owner={data.user.id}
            name={data.user.name}
            portrait
            className="h-24 w-16 text-2xl"
          />
          <div>
            <Text as="h2" className="font-serif text-2xl">
              {data.user.name}
            </Text>
            <Text className="mt-1 text-sm text-muted">
              Peserta · {profile.category || 'Kategori belum dipilih'}
            </Text>
          </div>
        </div>
        <div className="mb-7">
          <ProfilePhotoEditor data={data} refresh={refresh} notify={notify} />
        </div>
        <dl className="grid gap-6 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted">Email akun</dt>
            <dd className="mt-2 text-sm">{data.user.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Status pendaftaran</dt>
            <dd className="mt-2 text-sm font-medium text-ink">
              {status === 'draft' ? 'Draft' : 'Pendaftaran terkirim'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Tinggi / berat badan</dt>
            <dd className="mt-2 text-sm">
              {profile.height || '-'} cm · {profile.weight || '-'} kg
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Kecamatan domisili</dt>
            <dd className="mt-2 text-sm">{profile.district || '-'}</dd>
          </div>
        </dl>
        <Alert className="mt-7 !text-xs">
          Data formulir dan dokumen yang sudah dikirim bersifat final. Anda tetap dapat meninjau
          pratinjau dan mengunduh salinan berkas melalui menu Dokumen & template.
        </Alert>
        <Button variant="secondary" className="mt-6" onClick={() => navigate('documents')}>
          Tinjau dokumen & pendaftaran
          <ArrowRight size={15} />
        </Button>
      </Panel>
    </>
  )
}
