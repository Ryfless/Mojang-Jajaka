import { useState } from 'react'
import {
  CalendarClock,
  Mail,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import {
  FIELD_LIMITS,
  blockInvalidIntegerKeys,
  sanitizeDigitsInput,
  sanitizeSafeTextInput,
} from '@/lib/input-guards'
import { fromWIBInput, toWIBInput } from '@/lib/moka-policy'
import {
  apiCreateTimeline,
  apiDeleteTimeline,
  apiPublishAnnouncement,
  apiRunRetention,
  apiUpdateTimeline,
  type AnnouncementResult,
  type AnnouncementTarget,
  type RetentionResult,
} from '@/services/moka-api-client'
import type { TimelineItem } from '@/types/moka'
import { dateLabel, type SharedProps } from './types'
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Empty,
  Field,
  Input,
  Modal,
  Panel,
  Select,
  Text,
  Textarea,
} from './ui'

export function TimelineManager({
  data,
  refresh,
  notify,
}: Pick<SharedProps, 'data' | 'refresh' | 'notify'>) {
  const timelines = data.timelines || []
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [sortOrder, setSortOrder] = useState('1')
  const [isPublished, setIsPublished] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<TimelineItem | null>(null)

  const openEditor = (item?: TimelineItem) => {
    setEditingId(item?.id || '')
    setTitle(item?.title || '')
    setDescription(item?.description || '')
    setStartDate(toWIBInput(item?.startDate))
    setEndDate(toWIBInput(item?.endDate))
    setSortOrder(
      String(
        item?.sortOrder ??
          Math.min(FIELD_LIMITS.SORT_ORDER_MAX, Math.max(FIELD_LIMITS.SORT_ORDER_MIN, timelines.length + 1)),
      ),
    )
    setIsPublished(item ? item.isPublished : true)
    setError('')
    setEditorOpen(true)
  }

  const saveItem = async () => {
    if (!title.trim()) {
      setError('Judul tahapan kegiatan wajib diisi.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        startDate: fromWIBInput(startDate),
        endDate: fromWIBInput(endDate),
        sortOrder: Math.min(
          FIELD_LIMITS.SORT_ORDER_MAX,
          Math.max(FIELD_LIMITS.SORT_ORDER_MIN, Number.parseInt(sortOrder, 10) || FIELD_LIMITS.SORT_ORDER_MIN),
        ),
        isPublished,
      }
      if (editingId) {
        await apiUpdateTimeline(editingId, payload)
        notify('Tahapan kegiatan berhasil diperbarui.')
      } else {
        await apiCreateTimeline(payload)
        notify('Tahapan kegiatan baru berhasil ditambahkan.')
      }
      setEditorOpen(false)
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setBusy(true)
    setError('')
    try {
      await apiDeleteTimeline(deleteTarget.id)
      setDeleteTarget(null)
      await refresh()
      notify('Tahapan kegiatan berhasil dihapus.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Text className="max-w-2xl text-xs leading-6 text-muted">
          Kelola tahapan jadwal kegiatan seleksi. Hanya tahapan berstatus Terpublikasi yang
          ditampilkan pada portal peserta.
        </Text>
        <Button className="!min-h-9 !text-xs" onClick={() => openEditor()}>
          <Plus size={15} />
          Tambah tahapan
        </Button>
      </div>

      {!timelines.length ? (
        <Panel>
          <Empty
            icon={<CalendarClock size={24} />}
            title="Belum ada tahapan kegiatan"
            description="Tambahkan tahapan kegiatan seleksi agar peserta dapat melihat alur dan tanggal penting."
          >
            <Button onClick={() => openEditor()}>
              <Plus size={15} />
              Tambah tahapan pertama
            </Button>
          </Empty>
        </Panel>
      ) : (
        <div className="space-y-3">
          {timelines.map((item) => (
            <Panel key={item.id} className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex size-6 items-center justify-center rounded-full bg-brand/10 text-[11px] font-semibold tabular-nums text-brand">
                    {item.sortOrder}
                  </span>
                  <Text as="h3" className="font-serif text-lg">
                    {item.title}
                  </Text>
                  <Badge status={item.isPublished ? 'published' : 'draft'}>
                    {item.isPublished ? 'Terpublikasi' : 'Draft'}
                  </Badge>
                </div>
                {(item.startDate || item.endDate) && (
                  <Text className="mt-2 text-xs font-medium text-ink">
                    {item.startDate ? dateLabel(item.startDate, true) : 'Mulai fleksibel'}
                    {item.endDate ? ` — ${dateLabel(item.endDate, true)}` : ''}
                  </Text>
                )}
                {item.description && (
                  <Text className="mt-1.5 text-xs leading-6 text-muted">{item.description}</Text>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  variant="secondary"
                  className="!min-h-8 !gap-1.5 !px-3 !py-1.5 !text-xs"
                  onClick={() => openEditor(item)}
                >
                  <Pencil size={13} />
                  Ubah
                </Button>
                <Button
                  variant="ghost"
                  className="!min-h-8 !gap-1.5 !px-2.5 !py-1.5 !text-xs !text-danger"
                  onClick={() => {
                    setError('')
                    setDeleteTarget(item)
                  }}
                >
                  <Trash2 size={13} />
                  Hapus
                </Button>
              </div>
            </Panel>
          ))}
        </div>
      )}

      <Modal
        open={editorOpen}
        onClose={() => !busy && setEditorOpen(false)}
        title={editingId ? 'Ubah tahapan kegiatan' : 'Tambah tahapan kegiatan'}
        wide
      >
        <div className="space-y-4">
          <Field label="Judul tahapan" required hint={`Maksimal ${FIELD_LIMITS.TIMELINE_TITLE_MAX} karakter.`}>
            <Input
              value={title}
              maxLength={FIELD_LIMITS.TIMELINE_TITLE_MAX}
              onChange={(e) =>
                setTitle(sanitizeSafeTextInput(e.target.value, FIELD_LIMITS.TIMELINE_TITLE_MAX))
              }
              placeholder="Contoh: Tahap Wawancara & Verifikasi Berkas Fisik"
            />
          </Field>
          <Field label="Deskripsi singkat" hint={`Maksimal ${FIELD_LIMITS.TIMELINE_DESC_MAX} karakter.`}>
            <Textarea
              value={description}
              maxLength={FIELD_LIMITS.TIMELINE_DESC_MAX}
              onChange={(e) =>
                setDescription(
                  sanitizeSafeTextInput(e.target.value, FIELD_LIMITS.TIMELINE_DESC_MAX, {
                    multiline: true,
                  }),
                )
              }
              placeholder="Keterangan singkat kegiatan atau hal yang perlu diperhatikan peserta."
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Tanggal mulai (WIB)">
              <Input
                type="datetime-local"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </Field>
            <Field label="Tanggal selesai (WIB)">
              <Input
                type="datetime-local"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </Field>
            <Field label="Urutan tampil" hint={`${FIELD_LIMITS.SORT_ORDER_MIN}–${FIELD_LIMITS.SORT_ORDER_MAX}`}>
              <Input
                type="number"
                inputMode="numeric"
                min={FIELD_LIMITS.SORT_ORDER_MIN}
                max={FIELD_LIMITS.SORT_ORDER_MAX}
                step="1"
                onKeyDown={blockInvalidIntegerKeys}
                value={sortOrder}
                onChange={(e) => setSortOrder(sanitizeDigitsInput(e.target.value, 2))}
              />
            </Field>
          </div>
          <Checkbox checked={isPublished} onChange={setIsPublished}>
            Publikasikan tahapan ini ke portal peserta
          </Checkbox>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" disabled={busy} onClick={() => setEditorOpen(false)}>
              Batal
            </Button>
            <Button busy={busy} onClick={() => void saveItem()}>
              {editingId ? 'Simpan perubahan' : 'Tambahkan tahapan'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!deleteTarget}
        onClose={() => !busy && setDeleteTarget(null)}
        title="Hapus tahapan kegiatan?"
      >
        <Text className="text-sm leading-7 text-muted">
          Tahapan <strong>{deleteTarget?.title}</strong> akan dihapus permanen dari daftar tahapan
          kegiatan.
        </Text>
        {error && (
          <Alert tone="error" className="mt-4">
            {error}
          </Alert>
        )}
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => setDeleteTarget(null)}>
            Batal
          </Button>
          <Button variant="danger" busy={busy} onClick={() => void confirmDelete()}>
            Ya, hapus
          </Button>
        </div>
      </Modal>
    </div>
  )
}

export function AnnouncementBroadcast({
  data,
  refresh,
  notify,
}: Pick<SharedProps, 'data' | 'refresh' | 'notify'>) {
  const [targetStatus, setTargetStatus] = useState<AnnouncementTarget>('decided')
  const [title, setTitle] = useState('Pengumuman Hasil Seleksi Administrasi MOKA')
  const [message, setMessage] = useState('')
  const [publishSelectionNow, setPublishSelectionNow] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<AnnouncementResult | null>(null)

  const recipientEstimate = data.applications.filter((app) => {
    const st = app.status || 'draft'
    if (targetStatus === 'decided') return st === 'accepted' || st === 'rejected'
    if (targetStatus === 'accepted') return st === 'accepted'
    if (targetStatus === 'rejected') return st === 'rejected'
    return st === 'pending' || st === 'accepted' || st === 'rejected'
  }).length

  const sendBroadcast = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await apiPublishAnnouncement({
        title: title.trim() || undefined,
        message: message.trim(),
        targetStatus,
        publishSelectionNow,
      })
      setResult(res)
      setConfirmOpen(false)
      await refresh()
      notify(`Pengumuman diproses untuk ${res.totalRecipients} penerima (${res.sentCount} terkirim).`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Text as="h2" className="flex items-center gap-2.5 font-serif text-xl">
            <Mail size={20} className="text-brand" />
            Publikasi pengumuman email
          </Text>
          <Text className="mt-2 max-w-2xl text-xs leading-6 text-muted">
            Kirim notifikasi pengumuman resmi secara massal melalui email kepada peserta sesuai
            kelompok status. Anda juga dapat sekaligus membuka akses hasil seleksi di portal
            peserta.
          </Text>
        </div>
        {data.settings.announcementsPublishedAt && (
          <Text className="text-[11px] text-muted">
            Terakhir dikirim: {dateLabel(data.settings.announcementsPublishedAt, true)}
          </Text>
        )}
      </div>

      {result && (
        <Alert tone={result.failedCount > 0 ? 'error' : 'success'} className="mb-5 !text-xs">
          Pengumuman dipublikasikan pada {dateLabel(result.publishedAt, true)}. Total penerima:{' '}
          <strong>{result.totalRecipients}</strong> · Terkirim:{' '}
          <strong>{result.sentCount}</strong> · Gagal: <strong>{result.failedCount}</strong>.
        </Alert>
      )}

      <div className="space-y-5">
        <div className="grid gap-5 md:grid-cols-2">
          <Field
            label="Kelompok penerima email"
            hint={`Perkiraan penerima saat ini: ${recipientEstimate} peserta terverifikasi.`}
          >
            <Select
              value={targetStatus}
              onChange={(e) => setTargetStatus(e.target.value as AnnouncementTarget)}
            >
              <option value="decided">Peserta dengan keputusan final (Lolos & Tidak lolos)</option>
              <option value="accepted">Hanya peserta Lolos administrasi</option>
              <option value="rejected">Hanya peserta Tidak lolos administrasi</option>
              <option value="all_submitted">Seluruh peserta yang sudah mengirim berkas</option>
            </Select>
          </Field>
          <Field label="Subjek / judul email" required hint={`Maksimal ${FIELD_LIMITS.EMAIL_SUBJECT_MAX} karakter.`}>
            <Input
              value={title}
              maxLength={FIELD_LIMITS.EMAIL_SUBJECT_MAX}
              onChange={(e) =>
                setTitle(sanitizeSafeTextInput(e.target.value, FIELD_LIMITS.EMAIL_SUBJECT_MAX))
              }
              placeholder="Pengumuman Hasil Seleksi Administrasi MOKA"
            />
          </Field>
        </div>

        <Field label="Isi pesan pengumuman" required hint={`Maksimal ${FIELD_LIMITS.EMAIL_BODY_MAX} karakter.`}>
          <Textarea
            className="!min-h-32"
            value={message}
            maxLength={FIELD_LIMITS.EMAIL_BODY_MAX}
            onChange={(e) =>
              setMessage(
                sanitizeSafeTextInput(e.target.value, FIELD_LIMITS.EMAIL_BODY_MAX, {
                  multiline: true,
                }),
              )
            }
            placeholder="Tulis informasi resmi yang akan dikirimkan kepada peserta melalui email..."
          />
        </Field>

        <Checkbox checked={publishSelectionNow} onChange={setPublishSelectionNow}>
          Sekaligus buka akses hasil seleksi di portal peserta sekarang
        </Checkbox>

        {error && <Alert tone="error">{error}</Alert>}

        <div className="flex justify-end">
          <Button
            disabled={!message.trim() || !title.trim()}
            onClick={() => {
              setError('')
              setConfirmOpen(true)
            }}
          >
            <Send size={15} />
            Kirim pengumuman email
          </Button>
        </div>
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => !busy && setConfirmOpen(false)}
        title="Konfirmasi kirim pengumuman email"
      >
        <Text className="text-sm leading-7 text-muted">
          Pesan <strong>&ldquo;{title}&rdquo;</strong> akan dikirim ke sekitar{' '}
          <strong>{recipientEstimate}</strong> peserta pada kelompok yang dipilih.
          {publishSelectionNow
            ? ' Akses hasil seleksi di portal peserta juga akan langsung dibuka.'
            : ''}
        </Text>
        {error && (
          <Alert tone="error" className="mt-4">
            {error}
          </Alert>
        )}
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>
            Periksa lagi
          </Button>
          <Button busy={busy} onClick={() => void sendBroadcast()}>
            Ya, kirim sekarang
          </Button>
        </div>
      </Modal>
    </Panel>
  )
}

export function DataRetentionPanel({
  refresh,
  notify,
}: Pick<SharedProps, 'refresh' | 'notify'>) {
  const [olderThanDays, setOlderThanDays] = useState('180')
  const [simulation, setSimulation] = useState<RetentionResult | null>(null)
  const [execution, setExecution] = useState<RetentionResult | null>(null)
  const [busyDryRun, setBusyDryRun] = useState(false)
  const [busyExecute, setBusyExecute] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [understood, setUnderstood] = useState(false)
  const [error, setError] = useState('')

  const parsedDays = Number.parseInt(olderThanDays, 10)
  const validDays = Number.isInteger(parsedDays) && parsedDays >= 1 && parsedDays <= 3650
  const canExecute = Boolean(
    validDays &&
      simulation &&
      simulation.olderThanDays === parsedDays &&
      (simulation.candidateCount || 0) > 0,
  )

  const runDryRun = async () => {
    if (!validDays) return
    setBusyDryRun(true)
    setError('')
    setExecution(null)
    try {
      const res = await apiRunRetention({ olderThanDays: parsedDays, dryRun: true })
      setSimulation(res)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusyDryRun(false)
    }
  }

  const runAnonymize = async () => {
    if (!validDays) return
    setBusyExecute(true)
    setError('')
    try {
      const res = await apiRunRetention({ olderThanDays: parsedDays, dryRun: false })
      setExecution(res)
      setSimulation(null)
      setConfirmOpen(false)
      setUnderstood(false)
      await refresh()
      notify(
        `Retensi selesai: ${res.anonymizedCount || 0} akun dianonimkan dan ${res.deletedStorageObjects || 0} berkas dihapus.`,
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusyExecute(false)
    }
  }

  return (
    <Panel>
      <div className="mb-5">
        <Text as="h2" className="flex items-center gap-2.5 font-serif text-xl">
          <ShieldAlert size={20} className="text-brand" />
          Retensi & anonimisasi data pribadi (UU PDP)
        </Text>
        <Text className="mt-2 max-w-2xl text-xs leading-6 text-muted">
          Anonimkan identitas pribadi dan hapus berkas dokumen privat milik akun peserta yang sudah
          tidak aktif melewati batas hari retensi pasca-seleksi. Statistik agregat kecamatan, usia,
          dan pendidikan tetap tersimpan secara anonim.
        </Text>
      </div>

      <div className="grid gap-5 sm:grid-cols-[240px_1fr] sm:items-end">
        <Field label="Batas hari tidak aktif" hint={`Rekomendasi minimal 180 hari (${FIELD_LIMITS.RETENTION_MIN}–${FIELD_LIMITS.RETENTION_MAX}).`}>
          <Input
            type="number"
            inputMode="numeric"
            min={FIELD_LIMITS.RETENTION_MIN}
            max={FIELD_LIMITS.RETENTION_MAX}
            step="1"
            onKeyDown={blockInvalidIntegerKeys}
            value={olderThanDays}
            onChange={(e) => {
              setOlderThanDays(sanitizeDigitsInput(e.target.value, 4))
              setSimulation(null)
            }}
          />
        </Field>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            busy={busyDryRun}
            disabled={!validDays}
            onClick={() => void runDryRun()}
          >
            Simulasikan kandidat retensi
          </Button>
          <Button
            variant="danger"
            disabled={!canExecute}
            onClick={() => {
              setError('')
              setUnderstood(false)
              setConfirmOpen(true)
            }}
          >
            Anonimkan data kandidat
          </Button>
        </div>
      </div>

      {simulation && (
        <Alert
          tone={(simulation.candidateCount || 0) > 0 ? 'info' : 'success'}
          className="mt-5 !text-xs"
        >
          Hasil simulasi (&gt; {simulation.olderThanDays} hari tidak aktif): ditemukan{' '}
          <strong>{simulation.candidateCount || 0} akun peserta</strong> yang memenuhi kriteria
          retensi.
        </Alert>
      )}

      {execution && (
        <Alert tone="success" className="mt-5 !text-xs">
          Anonimisasi selesai: <strong>{execution.anonymizedCount || 0}</strong> akun dianonimkan
          dan <strong>{execution.deletedStorageObjects || 0}</strong> berkas dokumen/foto dihapus
          dari penyimpanan privat.
        </Alert>
      )}

      {error && (
        <Alert tone="error" className="mt-5 !text-xs">
          {error}
        </Alert>
      )}

      <Modal
        open={confirmOpen}
        onClose={() => !busyExecute && setConfirmOpen(false)}
        title="Konfirmasi anonimisasi permanen?"
      >
        <Text className="text-sm leading-7 text-muted">
          Tindakan ini akan menganonimkan{' '}
          <strong>{simulation?.candidateCount || 0} akun peserta</strong> (lebih dari{' '}
          <strong>{parsedDays} hari</strong> tidak aktif) serta menghapus permanen seluruh berkas
          dokumen dan foto profil mereka.
        </Text>
        <div className="mt-5">
          <Checkbox checked={understood} onChange={setUnderstood}>
            Saya memahami proses anonimisasi bersifat permanen dan menghapus berkas dokumen pribadi
            peserta yang memenuhi kriteria.
          </Checkbox>
        </div>
        {error && (
          <Alert tone="error" className="mt-4">
            {error}
          </Alert>
        )}
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" disabled={busyExecute} onClick={() => setConfirmOpen(false)}>
            Batal
          </Button>
          <Button
            variant="danger"
            busy={busyExecute}
            disabled={!understood}
            onClick={() => void runAnonymize()}
          >
            Ya, anonimkan permanen
          </Button>
        </div>
      </Modal>
    </Panel>
  )
}
