import { useState } from 'react'
import { CalendarClock, LockKeyhole } from 'lucide-react'
import {
  FIELD_LIMITS,
  sanitizeSafeTextInput,
  sanitizeUrlInput,
} from '@/lib/input-guards'
import {
  fromWIBInput,
  registrationIsClosed,
  selectionIsOpen,
  toWIBInput,
} from '@/lib/moka-policy'
import { mokaApi } from '@/services/moka-mock-service'
import { Alert, Button, Field, Input, Modal, Panel, Text, Textarea } from './ui'
import { dateLabel, type SharedProps } from './types'
import { useServerClock } from './use-server-clock'

function PolicySettingsForm({
  data,
  refresh,
  notify,
}: Pick<SharedProps, 'data' | 'refresh' | 'notify'>) {
  const [deadline, setDeadline] = useState(toWIBInput(data.settings.registrationDeadline))
  const [release, setRelease] = useState(toWIBInput(data.settings.selectionReleaseAt))
  const [whatsappGroupUrl, setWhatsappGroupUrl] = useState(data.settings.whatsappGroupUrl || '')
  const [contactPersonName, setContactPersonName] = useState(data.settings.contactPersonName || '')
  const [contactPersonInfo, setContactPersonInfo] = useState(data.settings.contactPersonInfo || '')
  const [interviewRequirementsNote, setInterviewRequirementsNote] = useState(
    data.settings.interviewRequirementsNote || '',
  )
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const now = useServerClock(data.serverTime)
  const regClosed = registrationIsClosed(data.settings, now)

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      await mokaApi(
        'settings',
        {
          registrationDeadline: fromWIBInput(deadline),
          selectionReleaseAt: fromWIBInput(release),
          whatsappGroupUrl: whatsappGroupUrl.trim() || null,
          contactPersonName: contactPersonName.trim() || null,
          contactPersonInfo: contactPersonInfo.trim() || null,
          interviewRequirementsNote: interviewRequirementsNote.trim() || null,
        },
        'committee',
      )
      await refresh()
      setConfirm(false)
      notify('Pengaturan jadwal, tautan grup WA, dan kontak panitia berhasil disimpan.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel className="mb-7">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Text as="h2" className="flex items-center gap-2.5 font-serif text-xl">
            <CalendarClock size={20} className="text-brand" />
            Jadwal hasil & batas pendaftaran
          </Text>
          <Text className="mt-2 max-w-2xl text-xs leading-6 text-muted">
            Atur tenggat akhir registrasi agar sistem menutup pendaftaran otomatis saat waktu habis,
            serta tentukan waktu pembukaan hasil seleksi bagi peserta.
          </Text>
        </div>
        <Text
          className={`text-xs font-medium ${selectionIsOpen(data.settings, now) ? 'text-success' : 'text-muted'}`}
        >
          {selectionIsOpen(data.settings, now) ? 'Waktu hasil sudah dibuka' : 'Hasil masih privat'}
        </Text>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setError('')
          setConfirm(true)
        }}
      >
        <div className="grid gap-5 md:grid-cols-2">
          <Field
            label="Batas akhir pendaftaran (WIB)"
            hint="Setelah batas ini lewat, halaman daftar dan alur pendaftaran otomatis dikunci sehingga tidak dapat registrasi lagi."
          >
            <Input
              type="datetime-local"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
            />
          </Field>
          <Field
            label="Tanggal & waktu pembukaan hasil (WIB)"
            hint="Kosong berarti hasil belum dibuka. Semua peserta melihat tombol hasil saat waktu ini tiba."
          >
            <Input
              type="datetime-local"
              value={release}
              onChange={(e) => setRelease(e.target.value)}
            />
          </Field>
        </div>

        <div className="mt-6 border-t border-line pt-6">
          <Text as="h3" className="font-serif text-lg">
            Informasi tindak lanjut & kontak panitia
          </Text>
          <Text className="mt-1.5 text-xs leading-6 text-muted">
            Tautan grup WhatsApp dan ketentuan kehadiran hanya ditampilkan kepada peserta berstatus
            Lolos administrasi setelah waktu pengumuman tiba.
          </Text>
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <Field
              label="Tautan Grup WhatsApp peserta lolos"
              hint={`Hanya terbuka bagi peserta Lolos administrasi setelah pengumuman dirilis. Maks. ${FIELD_LIMITS.URL_MAX} karakter.`}
            >
              <Input
                type="url"
                value={whatsappGroupUrl}
                maxLength={FIELD_LIMITS.URL_MAX}
                onChange={(e) =>
                  setWhatsappGroupUrl(sanitizeUrlInput(e.target.value, FIELD_LIMITS.URL_MAX))
                }
                placeholder="https://chat.whatsapp.com/..."
              />
            </Field>
            <Field label="Nama narahubung panitia" hint={`Maksimal ${FIELD_LIMITS.CP_NAME_MAX} karakter.`}>
              <Input
                value={contactPersonName}
                maxLength={FIELD_LIMITS.CP_NAME_MAX}
                onChange={(e) =>
                  setContactPersonName(
                    sanitizeSafeTextInput(e.target.value, FIELD_LIMITS.CP_NAME_MAX),
                  )
                }
                placeholder="Contoh: Sekretariat Panitia MOKA"
              />
            </Field>
            <Field
              label="Nomor / kanal narahubung"
              hint={`Ditampilkan pada MOKA Assistant dan informasi peserta lolos. Maks. ${FIELD_LIMITS.CP_INFO_MAX} karakter.`}
            >
              <Input
                value={contactPersonInfo}
                maxLength={FIELD_LIMITS.CP_INFO_MAX}
                onChange={(e) =>
                  setContactPersonInfo(
                    sanitizeSafeTextInput(e.target.value, FIELD_LIMITS.CP_INFO_MAX),
                  )
                }
                placeholder="Contoh: WhatsApp 0812-xxxx-xxxx / @mokakabbogor"
              />
            </Field>
            <div className="md:col-span-2">
              <Field
                label="Ketentuan kehadiran & berkas fisik tahap wawancara"
                hint={`Maksimal ${FIELD_LIMITS.INTERVIEW_REQ_MAX} karakter.`}
              >
                <Textarea
                  value={interviewRequirementsNote}
                  maxLength={FIELD_LIMITS.INTERVIEW_REQ_MAX}
                  onChange={(e) =>
                    setInterviewRequirementsNote(
                      sanitizeSafeTextInput(e.target.value, FIELD_LIMITS.INTERVIEW_REQ_MAX, {
                        multiline: true,
                      }),
                    )
                  }
                  placeholder="Contoh: Hadir 30 menit sebelum sesi dengan membawa map fisik sesuai kategori (merah Mojang / biru Jajaka)."
                />
              </Field>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
          <Text className="flex items-center gap-2 text-xs text-muted">
            <LockKeyhole size={14} />
            {regClosed
              ? 'Pendaftaran baru sudah ditutup.'
              : data.settings.registrationDeadline
                ? `Pendaftaran dibuka sampai ${dateLabel(data.settings.registrationDeadline, true)}.`
                : 'Batas akhir pendaftaran belum ditetapkan.'}
          </Text>
          <Button type="submit">Simpan pengaturan jadwal & kontak</Button>
        </div>
      </form>
      <Modal
        open={confirm}
        onClose={() => !busy && setConfirm(false)}
        title="Konfirmasi pengaturan jadwal"
      >
        <dl className="space-y-5 text-sm">
          <div>
            <dt className="mb-1 text-xs text-muted">Batas akhir pendaftaran</dt>
            <dd>{deadline ? dateLabel(fromWIBInput(deadline), true) : 'Belum ditetapkan'}</dd>
          </div>
          <div>
            <dt className="mb-1 text-xs text-muted">Pembukaan hasil seleksi</dt>
            <dd>
              {release
                ? dateLabel(fromWIBInput(release), true)
                : 'Belum dibuka / tidak dijadwalkan'}
            </dd>
          </div>
          <div>
            <dt className="mb-1 text-xs text-muted">Tautan Grup WhatsApp</dt>
            <dd className="break-all">{whatsappGroupUrl.trim() || 'Belum diisi'}</dd>
          </div>
          <div>
            <dt className="mb-1 text-xs text-muted">Narahubung</dt>
            <dd>
              {contactPersonName.trim() || contactPersonInfo.trim()
                ? `${contactPersonName.trim() || '-'} · ${contactPersonInfo.trim() || '-'}`
                : 'Belum diisi'}
            </dd>
          </div>
        </dl>
        <Alert className="mt-6 !text-xs">
          Tanggal yang sudah lewat langsung berlaku setelah disimpan. Apabila batas pendaftaran telah
          lewat, calon peserta tidak dapat membuat akun atau mengirim pendaftaran baru.
        </Alert>
        {error && (
          <Alert tone="error" className="mt-4">
            {error}
          </Alert>
        )}
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>
            Periksa lagi
          </Button>
          <Button busy={busy} onClick={() => void save()}>
            Ya, simpan pengaturan
          </Button>
        </div>
      </Modal>
    </Panel>
  )
}

export default function PolicySettings(props: Pick<SharedProps, 'data' | 'refresh' | 'notify'>) {
  const settingsKey = `${props.data.settings.updatedAt ?? ''}|${props.data.settings.registrationDeadline ?? ''}|${props.data.settings.selectionReleaseAt ?? ''}`
  return <PolicySettingsForm key={settingsKey} {...props} />
}
