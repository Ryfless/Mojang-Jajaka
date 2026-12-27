import { useEffect, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import {
  FIELD_LIMITS,
  sanitizeEmailInput,
  sanitizePasswordInput,
  sanitizePersonNameInput,
} from '@/lib/input-guards'
import { registrationIsClosed } from '@/lib/moka-policy'
import { applyThemeToDocument, resolveTheme } from '@/lib/theme'
import {
  ApiError,
  apiFetchPublicPolicy,
  apiFetchPublicTheme,
  apiResendVerification,
  isModuleLive,
} from '@/services/moka-api-client'
import { getCurrentSettings, mokaApi } from '@/services/moka-mock-service'
import { dateLabel } from './types'
import { Alert, AppLink, Button, Checkbox, Field, Input, Modal, Text } from './ui'
import Assistant from './assistant'

export default function AuthPage({ register = false }: { register?: boolean }) {
  const navigate = useNavigate()
  const location = useLocation()
  const authLive = isModuleLive('auth')
  const publicLive = isModuleLive('public')
  const routeState = location.state as {
    prefillEmail?: string
    passwordResetSuccess?: boolean
  } | null
  const [settings, setSettings] = useState(() => getCurrentSettings())
  const resolvedTheme = resolveTheme(settings.theme)
  const eventYear = resolvedTheme.eventYear || settings.eventYear || '2026'
  const regClosed = register && registrationIsClosed(settings)
  const [email, setEmail] = useState(() => (!register ? routeState?.prefillEmail || '' : ''))
  const [resetNotice, setResetNotice] = useState(() =>
    !register ? Boolean(routeState?.passwordResetSuccess) : false,
  )
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [remember, setRemember] = useState(false)
  const [consent, setConsent] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [registeredEmail, setRegisteredEmail] = useState('')
  const [needsVerificationEmail, setNeedsVerificationEmail] = useState('')
  const [resendingVerification, setResendingVerification] = useState(false)
  const [resendMessage, setResendMessage] = useState('')

  useEffect(() => {
    applyThemeToDocument(settings.theme)
  }, [settings.theme])

  useEffect(() => {
    if (!publicLive) return
    let active = true
    Promise.allSettled([apiFetchPublicPolicy(), apiFetchPublicTheme()]).then(
      ([policyResult, themeResult]) => {
        if (!active) return
        setSettings((current) => {
          const next = { ...current }
          if (policyResult.status === 'fulfilled' && policyResult.value?.settings) {
            Object.assign(next, policyResult.value.settings)
          }
          if (themeResult.status === 'fulfilled' && themeResult.value) {
            const { theme, eventYear: year, registrationNote } = themeResult.value
            if (theme) next.theme = resolveTheme(theme)
            if (year) next.eventYear = year
            if (registrationNote !== undefined) next.registrationNote = registrationNote
          }
          return next
        })
      },
    )
    return () => {
      active = false
    }
  }, [publicLive])

  async function handleResendVerification(targetEmail: string) {
    const cleanEmail = targetEmail.trim()
    if (!cleanEmail || resendingVerification) return
    setResendingVerification(true)
    setResendMessage('')
    setError('')
    try {
      const res = await apiResendVerification(cleanEmail)
      setResendMessage(
        res.message || 'Jika email terdaftar dan belum terverifikasi, link verifikasi baru telah dikirim.',
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setResendingVerification(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (regClosed) return
    setError('')
    setResendMessage('')
    setNeedsVerificationEmail('')
    if (register && authLive && !consent) {
      setError('Centang persetujuan penggunaan data pendaftaran terlebih dahulu.')
      return
    }
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    try {
      const res = await mokaApi(register ? 'signup' : 'login', { ...data, remember })
      if (register && res?.requiresEmailVerification) {
        const submittedEmail = String(data.email || res.user?.email || '').trim().toLowerCase()
        setRegisteredEmail(submittedEmail)
        return
      }
      navigate(res.user.role === 'committee' ? '/panitia' : '/peserta')
    } catch (e) {
      const err = e as Error
      setError(err.message)
      if (!register && err instanceof ApiError && err.status === 403 && /verif/i.test(err.message)) {
        setNeedsVerificationEmail(String(data.email || email).trim().toLowerCase())
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <main
      className={`auth-layout grid min-h-dvh bg-paper lg:grid-cols-[auto_1fr] ${register ? 'auth-register' : 'auth-login'}`}
    >
      <aside className="auth-cover relative hidden overflow-hidden bg-cocoa lg:flex lg:items-center lg:justify-center">
        <img
          src={resolvedTheme.coverUrl}
          alt="Cover Portal Pendaftaran MOKA Kabupaten Bogor"
          className="block h-full w-auto max-w-full object-contain"
        />
      </aside>
      <section className="auth-form-side relative flex min-h-dvh flex-col px-7 py-9 sm:px-14 lg:px-[12%] lg:py-12">
        <header className="flex shrink-0 items-center justify-end gap-4">
          <AppLink
            href={register ? '/' : '/daftar'}
            className="flex items-center gap-2 text-[11px] font-medium text-muted hover:text-brand"
          >
            {register ? 'Kembali masuk' : 'Belum punya akun?'}
            <ArrowRight size={13} />
          </AppLink>
        </header>
        <div
          className={`auth-form-content my-auto mx-auto flex w-full max-w-[408px] shrink-0 flex-col ${register ? 'py-10' : 'py-16'}`}
        >
          <Text className="auth-form-eyebrow mb-3 text-[10px] font-semibold tracking-[0.19em] text-brand">
            {regClosed
              ? 'PENDAFTARAN DITUTUP'
              : register
                ? 'MULAI PERJALANANMU'
                : 'SELAMAT DATANG KEMBALI'}
          </Text>
          <Text
            as="h2"
            className="auth-form-title font-serif text-[clamp(32px,3.05vw,46px)] leading-tight tracking-[-0.045em] text-cocoa"
          >
            {regClosed
              ? 'Pendaftaran telah berakhir.'
              : register
                ? 'Ruang untuk potensimu.'
                : 'Wilujeng sumping.'}
          </Text>
          <Text className="auth-form-intro mt-4 text-[12px] leading-[1.9] text-muted">
            {regClosed
              ? 'Mohon maaf bagi calon peserta yang belum sempat mendaftar. Masa pendaftaran akun peserta baru Mojang Jajaka Kabupaten Bogor periode ini telah berakhir. Terima kasih atas antusiasmemu dan sampai jumpa pada kesempatan berikutnya.'
              : register
                ? 'Buat akun peserta dan awali perjalananmu sebagai bagian dari Mojang Jajaka Kabupaten Bogor.'
                : 'Masuk untuk melanjutkan perjalananmu bersama Mojang Jajaka Kabupaten Bogor.'}
          </Text>
          {regClosed && (
            <Alert tone="error" className="mt-6 !text-xs leading-6">
              Batas akhir pendaftaran telah berakhir pada{' '}
              <strong>{dateLabel(settings.registrationDeadline, true)}</strong>. Pendaftaran akun
              peserta baru sudah ditutup oleh panitia.
            </Alert>
          )}
          {registeredEmail ? (
            <div className="mt-8 rounded-xl border border-line bg-canvas/35 p-6">
              <span className="flex size-11 items-center justify-center rounded-full bg-success/10 text-success">
                <CheckCircle2 size={22} />
              </span>
              <Text className="mt-5 text-[10px] font-semibold tracking-[0.19em] text-brand">
                VERIFIKASI EMAIL
              </Text>
              <Text
                as="h3"
                className="mt-2 font-serif text-[clamp(26px,2.4vw,34px)] leading-tight tracking-[-0.03em] text-cocoa"
              >
                Periksa kotak masuk emailmu.
              </Text>
              <Text className="mt-3 text-xs leading-6 text-muted">
                Kami telah mengirimkan tautan aktivasi akun ke{' '}
                <strong className="text-ink">{registeredEmail}</strong>. Klik tautan tersebut
                sebelum masuk ke portal MOKA.
              </Text>
              {error && (
                <Alert tone="error" className="mt-4 !text-xs">
                  {error}
                </Alert>
              )}
              {resendMessage && (
                <Alert tone="success" className="mt-4 !text-xs">
                  {resendMessage}
                </Alert>
              )}
              <div className="mt-6 grid gap-3">
                <Button
                  className="w-full !rounded-lg !py-3 !text-[12px]"
                  onClick={() =>
                    navigate('/', { state: { prefillEmail: registeredEmail } })
                  }
                >
                  Ke halaman masuk
                </Button>
                <Button
                  variant="secondary"
                  busy={resendingVerification}
                  className="w-full !rounded-lg !py-2.5 !text-[12px]"
                  onClick={() => void handleResendVerification(registeredEmail)}
                >
                  <RefreshCw size={14} className={resendingVerification ? 'animate-spin' : ''} />
                  Kirim ulang email verifikasi
                </Button>
              </div>
            </div>
          ) : !regClosed ? (
            <form className="auth-form mt-8 grid gap-5" onSubmit={submit} noValidate>
              {resetNotice && !register && (
                <Alert tone="success" className="!text-xs">
                  Kata sandi berhasil diperbarui. Silakan masuk menggunakan email dan kata sandi
                  barumu.
                </Alert>
              )}
              {resendMessage && (
                <Alert tone="success" className={register ? '!text-xs lg:col-span-2' : '!text-xs'}>
                  {resendMessage}
                </Alert>
              )}
              {error && (
                <div className={register ? 'lg:col-span-2' : ''}>
                  <Alert tone="error">{error}</Alert>
                  {needsVerificationEmail && !register && (
                    <Button
                      variant="secondary"
                      busy={resendingVerification}
                      className="mt-3 w-full !rounded-lg !py-2.5 !text-xs"
                      onClick={() => void handleResendVerification(needsVerificationEmail)}
                    >
                      <RefreshCw
                        size={14}
                        className={resendingVerification ? 'animate-spin' : ''}
                      />
                      Kirim ulang email verifikasi
                    </Button>
                  )}
                </div>
              )}
              <fieldset disabled={regClosed} className="contents">
                {register && (
                  <Field label="Nama lengkap">
                    <span className="relative">
                      <UserRound
                        size={17}
                        className="pointer-events-none absolute left-4 top-4 text-muted"
                      />
                      <Input
                        name="name"
                        autoComplete="name"
                        minLength={FIELD_LIMITS.NAME_MIN}
                        maxLength={FIELD_LIMITS.NAME_MAX}
                        onChange={(e) => {
                          e.currentTarget.value = sanitizePersonNameInput(e.currentTarget.value)
                        }}
                        placeholder={
                          authLive ? 'Sesuai identitas resmi' : 'Sesuai identitas (opsional di demo)'
                        }
                        className="!pl-11"
                      />
                    </span>
                  </Field>
                )}
                <Field label="Alamat email">
                  <span className="relative">
                    <Mail
                      size={17}
                      strokeWidth={1.5}
                      className="pointer-events-none absolute left-4 top-4 text-muted"
                    />
                    <Input
                      name="email"
                      type="email"
                      autoComplete="email"
                      maxLength={FIELD_LIMITS.EMAIL_MAX}
                      value={email}
                      onChange={(e) => {
                        setEmail(sanitizeEmailInput(e.target.value))
                        if (resetNotice) setResetNotice(false)
                        if (needsVerificationEmail) setNeedsVerificationEmail('')
                      }}
                      placeholder={authLive ? 'nama@email.com' : 'nama@email.com (atau panitia@...)'}
                      className="!pl-11"
                    />
                  </span>
                </Field>
                <Field label="Kata sandi">
                  <span className="relative">
                    <LockKeyhole
                      size={16}
                      strokeWidth={1.5}
                      className="pointer-events-none absolute left-4 top-4 text-muted"
                    />
                    <Input
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      onChange={(e) => {
                        e.currentTarget.value = sanitizePasswordInput(e.currentTarget.value)
                      }}
                      placeholder={
                        authLive
                          ? register
                            ? '8–50 karakter (huruf besar, kecil & angka)'
                            : 'Masukkan kata sandi'
                          : register
                            ? 'Buat kata sandi'
                            : 'Bebas / lewati di mode demo'
                      }
                      autoComplete={register ? 'new-password' : 'current-password'}
                      maxLength={FIELD_LIMITS.PASSWORD_MAX}
                      className="!px-11"
                    />
                    <Button
                      variant="ghost"
                      className="auth-password-toggle absolute right-2 top-2 !size-9 !min-h-9 !p-0 !text-muted"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </Button>
                  </span>
                </Field>
                {register && (
                  <Field label="Konfirmasi kata sandi">
                    <span className="relative">
                      <LockKeyhole
                        size={16}
                        strokeWidth={1.5}
                        className="pointer-events-none absolute left-4 top-4 text-muted"
                      />
                      <Input
                        name="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        maxLength={FIELD_LIMITS.PASSWORD_MAX}
                        onChange={(e) => {
                          e.currentTarget.value = sanitizePasswordInput(e.currentTarget.value)
                        }}
                        placeholder="Ulangi kata sandi"
                        className="!px-11"
                      />
                      <Button
                        variant="ghost"
                        className="auth-password-toggle absolute right-2 top-2 !size-9 !min-h-9 !p-0 !text-muted"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        aria-label={
                          showConfirmPassword
                            ? 'Sembunyikan konfirmasi kata sandi'
                            : 'Tampilkan konfirmasi kata sandi'
                        }
                      >
                        {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </Button>
                    </span>
                  </Field>
                )}
                {register ? (
                  <div className="lg:col-span-2 [&>label]:text-xs [&>label]:leading-5">
                    <Checkbox checked={consent} onChange={setConsent} disabled={regClosed}>
                      {authLive
                        ? 'Saya menyetujui penggunaan data pribadi untuk keperluan proses seleksi Mojang Jajaka Kabupaten Bogor. '
                        : 'Saya menyetujui penggunaan data simulasi untuk proses pendaftaran MOKA. '}
                      <Button
                        variant="ghost"
                        className="!min-h-0 !p-0 !text-xs"
                        onClick={() => setInfo('privacy')}
                      >
                        Informasi privasi
                      </Button>
                    </Checkbox>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3 pt-0.5">
                    <Checkbox checked={remember} onChange={setRemember}>
                      <span className="text-[11px]">Ingat saya</span>
                    </Checkbox>
                    <AppLink
                      href="/lupa-kata-sandi"
                      className="inline-flex min-h-9 items-center text-[11px] font-medium text-brand hover:underline"
                    >
                      Lupa kata sandi?
                    </AppLink>
                  </div>
                )}
                <Button
                  type="submit"
                  busy={busy}
                  disabled={regClosed}
                  className={`auth-submit mt-1 w-full !justify-between !rounded-lg !py-3 !text-[12px] ${register ? 'lg:col-span-2' : ''}`}
                >
                  <span>
                    {regClosed
                      ? 'Pendaftaran sudah ditutup'
                      : register
                        ? authLive
                          ? 'Daftar akun peserta'
                          : 'Buat akun & mulai pendaftaran'
                        : 'Masuk ke MOKA'}
                  </span>
                  <ArrowRight size={17} strokeWidth={1.5} />
                </Button>
              </fieldset>
            </form>
          ) : null}
          <div className="auth-form-divider my-7 flex items-center gap-4">
            <span className="h-px flex-1 bg-line" />
            <Text className="text-[10px] text-muted">
              {register ? 'sudah punya akun?' : 'baru di MOKA?'}
            </Text>
            <span className="h-px flex-1 bg-line" />
          </div>
          <AppLink
            href={register ? '/' : '/daftar'}
            className="auth-alternate-link flex min-h-12 items-center justify-center gap-2 rounded-lg border border-line bg-paper py-3 text-xs font-semibold text-brand hover:border-brand/40 hover:bg-canvas"
          >
            {register ? 'Masuk ke akunmu' : 'Daftar sebagai peserta'}
            <ArrowRight size={15} />
          </AppLink>
          {!register && !authLive && (
            <div className="auth-access-note mt-5 flex items-start justify-center gap-2 text-muted">
              <ShieldCheck size={14} strokeWidth={1.5} className="mt-0.5 shrink-0" />
              <Text className="max-w-72 text-center text-[10px] leading-[1.8]">
                Mode frontend-only: verifikasi login dilewati, data dummy tersimpan lokal di
                browser.
              </Text>
            </div>
          )}
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 pt-4 pb-8 text-[9px] text-muted lg:min-h-14 lg:items-end lg:pb-0 lg:pr-52">
          <Text>© {eventYear} MOKA Kabupaten Bogor</Text>
          <div className="flex items-center gap-4">
            <Button
              variant="ghost"
              className="!min-h-0 !p-0 !text-[9px] !font-normal !text-muted"
              onClick={() => setInfo('privacy')}
            >
              Privasi
            </Button>
            <span className="size-0.5 rounded-full bg-muted/40" />
            <Button
              variant="ghost"
              className="!min-h-0 !p-0 !text-[9px] !font-normal !text-muted"
              onClick={() => setInfo('help')}
            >
              Pusat bantuan
            </Button>
          </div>
        </footer>
      </section>
      <Assistant />
      <Modal
        open={!!info}
        onClose={() => setInfo('')}
        title={info === 'privacy' ? 'Informasi privasi' : 'Pusat bantuan'}
      >
        <Text className="text-sm leading-7 text-muted">
          {info === 'privacy'
            ? authLive
              ? 'Data pendaftaran dan dokumen yang Anda kirimkan dikelola secara terbatas oleh Panitia Seleksi Mojang Jajaka Kabupaten Bogor semata-mata untuk keperluan verifikasi administrasi dan tahapan seleksi resmi.'
              : 'Seluruh data dan berkas pada prototipe ini hanya disimpan sementara di browser Anda (localStorage) untuk keperluan simulasi frontend tanpa koneksi ke database server.'
            : authLive
              ? 'Gunakan alamat email aktif saat mendaftar untuk menerima tautan verifikasi akun. Jika mengalami kendala akses atau pertanyaan seputar persyaratan, buka MOKA Assistant di pojok kanan bawah.'
              : 'Gunakan MOKA Assistant untuk panduan persyaratan, template, dan unggahan, atau masuk langsung menggunakan email peserta maupun panitia@... lalu berpindah peran lewat sidebar.'}
        </Text>
        <Button className="mt-6 w-full" onClick={() => setInfo('')}>
          Mengerti
        </Button>
      </Modal>
    </main>
  )
}
