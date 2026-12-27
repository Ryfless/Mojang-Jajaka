import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import {
  FIELD_LIMITS,
  PASSWORD_CHARS_REGEX,
  sanitizeEmailInput,
  sanitizePasswordInput,
} from '@/lib/input-guards'
import { applyThemeToDocument, resolveTheme } from '@/lib/theme'
import { apiFetchPublicTheme, isModuleLive } from '@/services/moka-api-client'
import { getCurrentSettings, mokaApi } from '@/services/moka-mock-service'
import Assistant from './assistant'
import { Alert, AppLink, Button, Field, Input, Modal, Text } from './ui'

type ResetStep = 'email' | 'otp' | 'reset' | 'success'

type OtpRequestResponse = {
  email: string
  maskedEmail: string
  expiresAt: string
  resendAvailableAt: string
  simulatedOtp?: string
  accountMatched?: boolean
  accountRole?: 'committee' | 'participant' | null
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds)
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export default function ForgotPasswordFlow() {
  const navigate = useNavigate()
  const authLive = isModuleLive('auth')
  const publicLive = isModuleLive('public')
  const [settings, setSettings] = useState(() => getCurrentSettings())
  const resolvedTheme = resolveTheme(settings.theme)
  const eventYear = resolvedTheme.eventYear || settings.eventYear || '2026'

  const [step, setStep] = useState<ResetStep>('email')
  const [email, setEmail] = useState('')
  const [maskedEmail, setMaskedEmail] = useState('')
  const [simulatedOtp, setSimulatedOtp] = useState('')
  const [accountMatched, setAccountMatched] = useState(false)
  const [expiresAt, setExpiresAt] = useState('')
  const [resendAvailableAt, setResendAvailableAt] = useState('')
  const [nowMs, setNowMs] = useState(() => Date.now())

  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', ''])
  const otpRefs = useRef<Array<HTMLInputElement | null>>([])
  const [resetToken, setResetToken] = useState('')
  const [copied, setCopied] = useState(false)

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

  const [busy, setBusy] = useState(false)
  const [resending, setResending] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  useEffect(() => {
    applyThemeToDocument(settings.theme)
  }, [settings.theme])

  useEffect(() => {
    if (!publicLive) return
    let active = true
    apiFetchPublicTheme()
      .then((res) => {
        if (!active || !res) return
        setSettings((current) => ({
          ...current,
          ...(res.theme ? { theme: resolveTheme(res.theme) } : {}),
          ...(res.eventYear ? { eventYear: res.eventYear } : {}),
          ...(res.registrationNote !== undefined ? { registrationNote: res.registrationNote } : {}),
        }))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [publicLive])

  useEffect(() => {
    if (step !== 'otp') return
    const interval = window.setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => window.clearInterval(interval)
  }, [step])

  useEffect(() => {
    if (step === 'otp') {
      const timer = window.setTimeout(() => {
        otpRefs.current[0]?.focus()
      }, 40)
      return () => window.clearTimeout(timer)
    }
  }, [step])

  const expirySecondsLeft = expiresAt
    ? Math.max(0, Math.ceil((Date.parse(expiresAt) - nowMs) / 1000))
    : 0
  const resendSecondsLeft = resendAvailableAt
    ? Math.max(0, Math.ceil((Date.parse(resendAvailableAt) - nowMs) / 1000))
    : 0
  const otpExpired = step === 'otp' && Boolean(expiresAt) && expirySecondsLeft <= 0

  const hasMinLength = password.length >= FIELD_LIMITS.PASSWORD_MIN && password.length <= FIELD_LIMITS.PASSWORD_MAX
  const hasAllowedChars = !password || PASSWORD_CHARS_REGEX.test(password)
  const hasUpperLowerNumber = /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password)
  const passwordsMatch = Boolean(password) && password === confirmPassword

  const stepIndex =
    step === 'email' ? 0 : step === 'otp' ? 1 : step === 'reset' ? 2 : 3

  function applyOtpPayload(res: OtpRequestResponse) {
    setEmail(res.email)
    setMaskedEmail(res.maskedEmail)
    setSimulatedOtp(res.simulatedOtp || '')
    setAccountMatched(Boolean(res.accountMatched))
    setExpiresAt(res.expiresAt)
    setResendAvailableAt(res.resendAvailableAt)
    setNowMs(Date.now())
    setOtpDigits(['', '', '', '', '', ''])
    setCopied(false)
  }

  async function requestOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const res = (await mokaApi('forgot-password-request', { email })) as OtpRequestResponse
      applyOtpPayload(res)
      setStep('otp')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function resendOtp() {
    if (resendSecondsLeft > 0 || resending) return
    setError('')
    setResending(true)
    try {
      const res = (await mokaApi('forgot-password-request', {
        email,
        forceResend: true,
      })) as OtpRequestResponse
      applyOtpPayload(res)
      otpRefs.current[0]?.focus()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setResending(false)
    }
  }

  async function copySimulatedOtp() {
    if (!simulatedOtp) return
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(simulatedOtp)
      }
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  function handleOtpChange(index: number, rawValue: string) {
    const cleaned = rawValue.replace(/\D/g, '')
    setError('')

    if (!cleaned) {
      setOtpDigits((prev) => {
        const next = [...prev]
        next[index] = ''
        return next
      })
      return
    }

    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6 - index).split('')
      setOtpDigits((prev) => {
        const next = [...prev]
        chars.forEach((char, offset) => {
          next[index + offset] = char
        })
        return next
      })
      const targetIndex = Math.min(5, index + chars.length)
      otpRefs.current[targetIndex]?.focus()
      return
    }

    setOtpDigits((prev) => {
      const next = [...prev]
      next[index] = cleaned
      return next
    })
    if (index < 5) {
      otpRefs.current[index + 1]?.focus()
    }
  }

  function handleOtpKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace') {
      if (otpDigits[index]) {
        event.preventDefault()
        setOtpDigits((prev) => {
          const next = [...prev]
          next[index] = ''
          return next
        })
        return
      }
      if (index > 0) {
        event.preventDefault()
        setOtpDigits((prev) => {
          const next = [...prev]
          next[index - 1] = ''
          return next
        })
        otpRefs.current[index - 1]?.focus()
      }
      return
    }

    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault()
      otpRefs.current[index - 1]?.focus()
      return
    }

    if (event.key === 'ArrowRight' && index < 5) {
      event.preventDefault()
      otpRefs.current[index + 1]?.focus()
    }
  }

  function handleOtpPaste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault()
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)
    if (!pasted) return
    setError('')
    const next = ['', '', '', '', '', '']
    pasted.split('').forEach((char, idx) => {
      next[idx] = char
    })
    setOtpDigits(next)
    const focusIndex = Math.min(5, Math.max(0, pasted.length - 1))
    otpRefs.current[focusIndex]?.focus()
  }

  async function verifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const res = (await mokaApi('forgot-password-verify', {
        email,
        otp: otpDigits.join(''),
      })) as { verified: boolean; resetToken: string }
      setResetToken(res.resetToken)
      setStep('reset')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function submitNewPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      await mokaApi('forgot-password-reset', {
        email,
        resetToken,
        password,
        confirmPassword,
      })
      setStep('success')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const progressSteps = [
    { key: 'email', code: '01', label: 'Email' },
    { key: 'otp', code: '02', label: 'OTP 6 digit' },
    { key: 'reset', code: '03', label: 'Sandi baru' },
  ]

  return (
    <main className="auth-layout auth-login grid min-h-dvh bg-paper lg:grid-cols-[auto_1fr]">
      <aside className="auth-cover relative hidden overflow-hidden bg-cocoa lg:flex lg:items-center lg:justify-center">
        <img
          src={resolvedTheme.coverUrl}
          alt="Cover Portal Pendaftaran MOKA Kabupaten Bogor"
          className="block h-full w-auto max-w-full object-contain"
        />
      </aside>
      <section className="auth-form-side relative flex min-h-dvh flex-col px-7 py-9 sm:px-14 lg:px-[12%] lg:py-12">
        <header className="flex shrink-0 items-center justify-between gap-4">
          <AppLink
            href="/"
            className="flex items-center gap-2 text-[11px] font-medium text-muted hover:text-brand"
          >
            <ArrowLeft size={13} />
            Kembali masuk
          </AppLink>
        </header>

        <div className="auth-form-content my-auto mx-auto flex w-full max-w-[408px] shrink-0 flex-col py-12">
          <ol className="mb-7 flex items-center gap-2" aria-label="Tahapan pemulihan kata sandi">
            {progressSteps.map((item, idx) => {
              const isDone = stepIndex > idx
              const isActive = stepIndex === idx
              return (
                <li key={item.key} className="flex flex-1 items-center gap-2">
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold tabular-nums transition-colors ${
                      isDone
                        ? 'border-brand bg-brand text-ivory'
                        : isActive
                          ? 'border-brand bg-brand/8 text-brand'
                          : 'border-line bg-paper text-muted'
                    }`}
                  >
                    {isDone ? <Check size={12} /> : item.code}
                  </span>
                  <span
                    className={`truncate text-[11px] ${
                      isActive ? 'font-semibold text-ink' : isDone ? 'text-brand' : 'text-muted'
                    }`}
                  >
                    {item.label}
                  </span>
                  {idx < progressSteps.length - 1 && (
                    <span
                      className={`h-px flex-1 ${isDone ? 'bg-brand/45' : 'bg-line'}`}
                      aria-hidden="true"
                    />
                  )}
                </li>
              )
            })}
          </ol>

          {step === 'email' && (
            <>
              <Text className="auth-form-eyebrow mb-3 text-[10px] font-semibold tracking-[0.19em] text-brand">
                PEMULIHAN AKUN
              </Text>
              <Text
                as="h2"
                className="auth-form-title font-serif text-[clamp(30px,2.9vw,42px)] leading-tight tracking-[-0.04em] text-cocoa"
              >
                Atur ulang kata sandi.
              </Text>
              <Text className="auth-form-intro mt-4 text-[12px] leading-[1.9] text-muted">
                Masukkan alamat email akunmu. Kami akan menyiapkan kode OTP 6 digit untuk
                verifikasi sebelum membuat kata sandi baru.
              </Text>

              <form className="auth-form mt-7 grid gap-5" onSubmit={requestOtp} noValidate>
                {error && <Alert tone="error">{error}</Alert>}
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
                        if (error) setError('')
                      }}
                      placeholder={authLive ? 'nama@email.com' : 'nama@email.com (atau panitia@...)'}
                      className="!pl-11"
                    />
                  </span>
                </Field>
                <Button
                  type="submit"
                  busy={busy}
                  className="auth-submit mt-1 w-full !rounded-lg !py-3 !text-[12px]"
                >
                  Kirim kode OTP
                </Button>
              </form>
            </>
          )}

          {step === 'otp' && (
            <>
              <Text className="auth-form-eyebrow mb-3 text-[10px] font-semibold tracking-[0.19em] text-brand">
                VERIFIKASI OTP
              </Text>
              <Text
                as="h2"
                className="auth-form-title font-serif text-[clamp(30px,2.9vw,42px)] leading-tight tracking-[-0.04em] text-cocoa"
              >
                Masukkan kode 6 digit.
              </Text>
              <div className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px] leading-[1.8] text-muted">
                <span>
                  Kode verifikasi dikirim ke <strong className="text-ink">{maskedEmail}</strong>.
                </span>
                <Button
                  variant="ghost"
                  className="!min-h-0 !p-0 !text-[12px] !font-semibold hover:underline"
                  onClick={() => {
                    setError('')
                    setStep('email')
                  }}
                >
                  Ubah email
                </Button>
              </div>

              <form className="auth-form mt-7 grid gap-5" onSubmit={verifyOtp} noValidate>
                {error && <Alert tone="error">{error}</Alert>}

                <div>
                  <span className="mb-2.5 block text-sm font-medium text-ink">
                    Kode OTP 6 digit
                  </span>
                  <div
                    role="group"
                    aria-label="Kode OTP 6 digit"
                    className="grid grid-cols-6 gap-1.5 sm:gap-2.5"
                  >
                    {otpDigits.map((digit, index) => (
                      <input
                        key={index}
                        ref={(el) => {
                          otpRefs.current[index] = el
                        }}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        autoComplete={index === 0 ? 'one-time-code' : 'off'}
                        aria-label={`Digit OTP ke-${index + 1}`}
                        value={digit}
                        onChange={(e) => handleOtpChange(index, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(index, e)}
                        onPaste={handleOtpPaste}
                        className="min-h-12 w-full min-w-0 rounded-lg border border-line bg-paper text-center font-sans text-lg font-semibold tabular-nums text-ink outline-none transition focus:border-brand focus:ring-3 focus:ring-brand/8"
                      />
                    ))}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                    <span className={otpExpired ? 'font-medium text-danger' : 'text-muted'}>
                      {otpExpired
                        ? 'Kode OTP kedaluwarsa'
                        : `Berlaku ${formatClock(expirySecondsLeft)}`}
                    </span>
                    <Button
                      variant="ghost"
                      disabled={resendSecondsLeft > 0 || resending}
                      onClick={() => void resendOtp()}
                      className="!min-h-8 !gap-1.5 !px-1.5 !py-1 !text-[11px] !font-semibold"
                    >
                      <RefreshCw size={12} className={resending ? 'animate-spin' : ''} />
                      {resendSecondsLeft > 0
                        ? `Kirim ulang (${resendSecondsLeft} dtk)`
                        : 'Kirim ulang OTP'}
                    </Button>
                  </div>
                </div>

                {!authLive && simulatedOtp && (
                  <div className="rounded-lg border border-gold/40 bg-canvas/55 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink">
                        <ShieldCheck size={14} className="text-brand" />
                        Mode Simulasi Frontend
                      </span>
                      <span className="text-[10px] text-muted">
                        {accountMatched ? 'Akun terdaftar' : 'Simulasi email'}
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-3 rounded-md border border-line bg-paper px-3 py-2">
                      <div>
                        <span className="block text-[10px] text-muted">Kode OTP aktif</span>
                        <span className="font-sans text-base font-semibold tracking-[0.22em] tabular-nums text-ink">
                          {simulatedOtp}
                        </span>
                      </div>
                      <Button
                        variant="secondary"
                        className="!min-h-8 !gap-1.5 !px-2.5 !py-1 !text-[11px]"
                        onClick={() => void copySimulatedOtp()}
                      >
                        {copied ? <Check size={13} className="text-success" /> : <Copy size={13} />}
                        {copied ? 'Tersalin' : 'Salin kode'}
                      </Button>
                    </div>
                  </div>
                )}

                <Button
                  type="submit"
                  busy={busy}
                  className="auth-submit w-full !rounded-lg !py-3 !text-[12px]"
                >
                  Verifikasi kode OTP
                </Button>
              </form>
            </>
          )}

          {step === 'reset' && (
            <>
              <Text className="auth-form-eyebrow mb-3 text-[10px] font-semibold tracking-[0.19em] text-brand">
                KATA SANDI BARU
              </Text>
              <Text
                as="h2"
                className="auth-form-title font-serif text-[clamp(30px,2.9vw,42px)] leading-tight tracking-[-0.04em] text-cocoa"
              >
                Buat kata sandi baru.
              </Text>
              <Text className="auth-form-intro mt-4 text-[12px] leading-[1.9] text-muted">
                Kode OTP untuk <strong className="text-ink">{maskedEmail}</strong> terverifikasi.
                Tentukan kata sandi baru untuk akunmu.
              </Text>

              <form className="auth-form mt-7 grid gap-5" onSubmit={submitNewPassword} noValidate>
                {error && <Alert tone="error">{error}</Alert>}
                <Field label="Kata sandi baru">
                  <span className="relative">
                    <LockKeyhole
                      size={16}
                      strokeWidth={1.5}
                      className="pointer-events-none absolute left-4 top-4 text-muted"
                    />
                    <Input
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(sanitizePasswordInput(e.target.value))
                        if (error) setError('')
                      }}
                      placeholder="8–50 karakter"
                      maxLength={FIELD_LIMITS.PASSWORD_MAX}
                      className="!px-11"
                    />
                    <Button
                      variant="ghost"
                      className="auth-password-toggle absolute right-2 top-2 !size-9 !min-h-9 !p-0 !text-muted"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? 'Sembunyikan kata sandi baru' : 'Tampilkan kata sandi baru'
                      }
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </Button>
                  </span>
                </Field>

                <Field label="Konfirmasi kata sandi baru">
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
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(sanitizePasswordInput(e.target.value))
                        if (error) setError('')
                      }}
                      placeholder="Ulangi kata sandi baru"
                      maxLength={FIELD_LIMITS.PASSWORD_MAX}
                      className="!px-11"
                    />
                    <Button
                      variant="ghost"
                      className="auth-password-toggle absolute right-2 top-2 !size-9 !min-h-9 !p-0 !text-muted"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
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

                <ul className="space-y-1.5 rounded-lg border border-line bg-canvas/35 px-3.5 py-3 text-[11px]">
                  {[
                    { ok: hasMinLength, label: '8–50 karakter tanpa spasi' },
                    { ok: hasUpperLowerNumber, label: 'Mengandung huruf besar, huruf kecil, dan angka' },
                    { ok: hasAllowedChars, label: 'Hanya simbol aman (!@#%^*_-+=.?)' },
                    { ok: passwordsMatch, label: 'Konfirmasi kata sandi cocok' },
                  ].map((rule) => (
                    <li
                      key={rule.label}
                      className={`flex items-center gap-2 ${rule.ok ? 'font-medium text-success' : 'text-muted'}`}
                    >
                      {rule.ok ? (
                        <CheckCircle2 size={13} className="shrink-0" />
                      ) : (
                        <span className="size-3 shrink-0 rounded-full border border-line bg-paper" />
                      )}
                      <span>{rule.label}</span>
                    </li>
                  ))}
                </ul>

                <Button
                  type="submit"
                  busy={busy}
                  className="auth-submit w-full !rounded-lg !py-3 !text-[12px]"
                >
                  Simpan kata sandi baru
                </Button>
              </form>
            </>
          )}

          {step === 'success' && (
            <div className="rounded-xl border border-line bg-canvas/35 p-6">
              <span className="flex size-11 items-center justify-center rounded-full bg-success/10 text-success">
                <CheckCircle2 size={22} />
              </span>
              <Text className="mt-5 text-[10px] font-semibold tracking-[0.19em] text-brand">
                PEMULIHAN SELESAI
              </Text>
              <Text
                as="h2"
                className="mt-2 font-serif text-[clamp(28px,2.7vw,36px)] leading-tight tracking-[-0.03em] text-cocoa"
              >
                Kata sandi berhasil diperbarui.
              </Text>
              <Text className="mt-3 text-xs leading-6 text-muted">
                Kata sandi untuk akun <strong className="text-ink">{email}</strong> telah disimpan.
                Kamu kini dapat masuk kembali ke portal MOKA Kabupaten Bogor.
              </Text>
              <Button
                className="mt-6 w-full !rounded-lg !py-3 !text-[12px]"
                onClick={() =>
                  navigate('/', {
                    state: { prefillEmail: email, passwordResetSuccess: true },
                  })
                }
              >
                Masuk sekarang
              </Button>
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
              ? 'Permintaan pemulihan kata sandi diamankan menggunakan kode verifikasi sekali pakai (OTP) yang dikirim ke email terdaftar dan memiliki batas waktu berlaku.'
              : 'Seluruh data dan sesi OTP pada prototipe ini hanya disimpan sementara di browser Anda (localStorage) untuk keperluan simulasi frontend tanpa koneksi ke database server.'
            : authLive
              ? 'Masukkan alamat email yang terdaftar dan sudah terverifikasi untuk menerima 6 digit kode OTP. Periksa juga folder spam/promosi bila email belum terlihat dalam beberapa saat.'
              : 'Pada halaman ini Anda dapat menguji alur pemulihan kata sandi dengan kode OTP 6 digit simulasi yang ditampilkan langsung pada panel Mode Simulasi Frontend.'}
        </Text>
        <Button className="mt-6 w-full" onClick={() => setInfo('')}>
          Mengerti
        </Button>
      </Modal>
    </main>
  )
}
