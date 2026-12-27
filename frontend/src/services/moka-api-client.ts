import type { MokaReportSummary, ReportStatusFilter } from '@/lib/moka-reports'
import type {
  Application,
  DocumentKind,
  MokaDocument,
  MokaSetting,
  MokaUser,
  ThemePreferences,
  TimelineItem,
} from '@/types/moka'

export type BackendModule =
  | 'public'
  | 'auth'
  | 'participant'
  | 'committee'
  | 'schedule'
  | 'theme'
  | 'reports'
  | 'ai'

const ALL_MODULES: readonly BackendModule[] = [
  'public',
  'auth',
  'participant',
  'committee',
  'schedule',
  'theme',
  'reports',
  'ai',
]

const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '')
const RAW_MODULES = String(import.meta.env.VITE_API_MODULES || '').trim().toLowerCase()
const RECAPTCHA_TEST_TOKEN = String(import.meta.env.VITE_RECAPTCHA_TEST_TOKEN || 'test-token').trim()

function resolveActiveModules(): Set<BackendModule> {
  if (!API_BASE_URL) return new Set()
  if (!RAW_MODULES || RAW_MODULES === 'all' || RAW_MODULES === '*') {
    return new Set(ALL_MODULES)
  }
  const valid = new Set<string>(ALL_MODULES)
  const selected = new Set<BackendModule>()
  for (const part of RAW_MODULES.split(',')) {
    const key = part.trim()
    if (valid.has(key)) {
      selected.add(key as BackendModule)
    }
  }
  return selected
}

const ACTIVE_MODULES = resolveActiveModules()

export function isBackendEnabled(): boolean {
  return Boolean(API_BASE_URL)
}

export function isModuleLive(mod: BackendModule): boolean {
  return Boolean(API_BASE_URL) && ACTIVE_MODULES.has(mod)
}

export class ApiError extends Error {
  status: number
  errors?: Record<string, string>

  constructor(status: number, message: string, errors?: Record<string, string>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.errors = errors
  }
}

function buildApiError(status: number, body: unknown, fallback: string): ApiError {
  if (body && typeof body === 'object') {
    const obj = body as { message?: string; errors?: Record<string, string> }
    const fieldDetails = obj.errors ? Object.values(obj.errors).filter(Boolean).join(' ') : ''
    const message = obj.message
      ? fieldDetails && !obj.message.includes(fieldDetails)
        ? `${obj.message}: ${fieldDetails}`
        : obj.message
      : fallback
    return new ApiError(status, message, obj.errors)
  }
  return new ApiError(status, fallback)
}

export async function requestJson<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const { method = 'GET', body } = options
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: 'include',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw buildApiError(res.status, data, `Permintaan gagal (${res.status})`)
  }
  return data as T
}

function resolveRecaptchaToken(candidate?: unknown): string {
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : RECAPTCHA_TEST_TOKEN
}

export async function apiFetchPublicPolicy(): Promise<{
  settings: MokaSetting
  registrationClosed: boolean
  selectionOpen: boolean
  serverTime: string
  serverTimeWib: string
}> {
  return requestJson('/api/policy')
}

export async function apiFetchPublicTheme(): Promise<{
  theme: ThemePreferences
  eventYear: string
  registrationNote: string
}> {
  return requestJson('/api/settings/theme')
}

export async function apiResendVerification(
  email: string,
  recaptchaToken?: string,
): Promise<{ message: string }> {
  return requestJson('/api/auth/resend-verification', {
    method: 'POST',
    body: {
      email,
      recaptchaToken: resolveRecaptchaToken(recaptchaToken),
    },
  })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function apiMokaAuthRequest(action: string, data?: unknown): Promise<any> {
  const payload = (data ?? {}) as Record<string, unknown>
  const recaptchaToken = resolveRecaptchaToken(payload.recaptchaToken)

  if (action === 'session') {
    return requestJson<{ user: MokaUser }>('/api/auth/me')
  }
  if (action === 'login') {
    return requestJson<{ user: MokaUser; message: string }>('/api/auth/login', {
      method: 'POST',
      body: {
        email: payload.email,
        password: payload.password,
        recaptchaToken,
      },
    })
  }
  if (action === 'signup') {
    const res = await requestJson<{ user: MokaUser; message: string }>('/api/auth/register', {
      method: 'POST',
      body: {
        name: payload.name,
        email: payload.email,
        password: payload.password,
        confirmPassword: payload.confirmPassword,
        recaptchaToken,
      },
    })
    return { ...res, requiresEmailVerification: true }
  }
  if (action === 'logout') {
    return requestJson('/api/auth/logout', { method: 'POST' })
  }
  if (action === 'forgot-password-request') {
    return requestJson('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: payload.email, recaptchaToken },
    })
  }
  if (action === 'forgot-password-verify') {
    return requestJson('/api/auth/verify-otp', {
      method: 'POST',
      body: { email: payload.email, otp: payload.otp },
    })
  }
  if (action === 'forgot-password-reset') {
    return requestJson('/api/auth/reset-password', {
      method: 'POST',
      body: {
        email: payload.email,
        resetToken: payload.resetToken,
        otp: payload.otp,
        password: payload.password,
        newPassword: payload.newPassword || payload.password,
        confirmPassword: payload.confirmPassword,
      },
    })
  }

  throw new ApiError(400, `Aksi autentikasi '${action}' belum didukung.`)
}

export async function apiUploadDocument(
  kind: DocumentKind,
  file: File,
  onProgress?: (progress: number) => void,
): Promise<{ success: true; document: MokaDocument }> {
  const formData = new FormData()
  formData.append('file', file)

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE_URL}/api/participant/documents/${encodeURIComponent(kind)}`)
    xhr.withCredentials = true

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)))
      }
    }

    xhr.onload = () => {
      let body: unknown
      try {
        body = JSON.parse(xhr.responseText || 'null')
      } catch {
        body = null
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100)
        const payload = body as { document: MokaDocument }
        resolve({ success: true, document: payload.document })
      } else {
        reject(buildApiError(xhr.status, body, `Unggah dokumen gagal (${xhr.status})`))
      }
    }

    xhr.onerror = () => reject(new ApiError(0, 'Gagal terhubung ke server saat mengunggah berkas.'))
    xhr.send(formData)
  })
}

export async function apiUploadAvatar(file: File): Promise<{ success: true }> {
  const formData = new FormData()
  formData.append('file', file)

  const res = await fetch(`${API_BASE_URL}/api/participant/profile-photo`, {
    method: 'POST',
    credentials: 'include',
    body: formData,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw buildApiError(res.status, data, 'Gagal mengunggah foto profil.')
  }
  return { success: true }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function apiMokaParticipantRequest(action: string, data?: unknown): Promise<any> {
  const payload = (data ?? {}) as Record<string, unknown>

  if (action === 'workspace' || action === 'policy') {
    return requestJson('/api/participant/workspace')
  }
  if (action === 'selection-result') {
    return requestJson('/api/participant/selection-result')
  }
  if (action === 'avatar-reset') {
    return requestJson('/api/participant/profile-photo', { method: 'DELETE' })
  }
  if (action === 'save') {
    return requestJson('/api/participant/application', { method: 'PUT', body: payload })
  }
  if (action === 'submit') {
    return requestJson('/api/participant/application/submit', {
      method: 'POST',
      body: { declaration: payload.declaration === true },
    })
  }

  throw new ApiError(400, `Aksi peserta '${action}' belum didukung.`)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function apiMokaCommitteeRequest(action: string, data?: unknown): Promise<any> {
  const payload = (data ?? {}) as Record<string, unknown>

  if (action === 'workspace' || action === 'policy') {
    return requestJson('/api/committee/workspace')
  }
  if (action === 'review-document') {
    const id = encodeURIComponent(String(payload.id || ''))
    return requestJson(`/api/committee/documents/${id}/review`, {
      method: 'PATCH',
      body: { status: payload.status || 'received', note: payload.note },
    })
  }
  if (action === 'review') {
    const id = encodeURIComponent(String(payload.id || ''))
    return requestJson(`/api/committee/applications/${id}/decision`, {
      method: 'PATCH',
      body: {
        status: payload.status,
        note: payload.note,
        confirmRequirements: payload.confirmRequirements === true,
      },
    })
  }

  throw new ApiError(400, `Aksi panitia '${action}' belum didukung.`)
}

export type BackendReportResponse = Omit<MokaReportSummary, 'filteredApplications'> & {
  acceptedApplications?: Application[]
  generatedAt?: string
}

export async function apiFetchCommitteeReport(
  status: ReportStatusFilter = 'all',
): Promise<BackendReportResponse> {
  return requestJson(`/api/committee/reports?status=${encodeURIComponent(status)}`)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function apiMokaScheduleRequest(action: string, data?: unknown): Promise<any> {
  const payload = (data ?? {}) as Record<string, unknown>

  if (action === 'settings') {
    return requestJson('/api/committee/settings/schedule', { method: 'PUT', body: payload })
  }
  if (action === 'schedule') {
    const id = typeof payload.id === 'string' && payload.id.trim() ? payload.id.trim() : ''
    if (id) {
      return requestJson(`/api/committee/interviews/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: payload,
      })
    }
    return requestJson('/api/committee/interviews', { method: 'POST', body: payload })
  }

  throw new ApiError(400, `Aksi jadwal '${action}' belum didukung.`)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function apiMokaThemeRequest(action: string, data?: unknown): Promise<any> {
  const payload = (data ?? {}) as Record<string, unknown>

  if (action === 'theme-settings') {
    return requestJson('/api/committee/settings/theme', { method: 'PUT', body: payload })
  }
  if (action === 'theme-reset') {
    return requestJson('/api/committee/settings/theme/reset', { method: 'POST' })
  }

  throw new ApiError(400, `Aksi tema '${action}' belum didukung.`)
}

export async function apiFetchPublicFaq(): Promise<{
  items: Array<{ id: string; question: string; answer: string; isSuggestion: boolean }>
  suggestions: string[]
  contactPerson: { name: string; info: string }
}> {
  return requestJson('/api/faq')
}

export async function apiAskAssistant(question: string): Promise<{
  matched: boolean
  outOfScope: boolean
  answer: string
  contactPerson?: { name: string; info: string } | null
  provider?: string
  model?: string | null
}> {
  return requestJson('/api/assistant/ask', { method: 'POST', body: { question } })
}

export interface AtsSummaryResponse {
  id: string
  applicationId: string
  ownerId: string
  summaryText: string
  highlights: string[]
  sourceMetadata?: {
    provider?: string
    model?: string | null
    cvAttached?: boolean
    cvDocumentId?: string | null
    cvFilename?: string | null
    documentCount?: number
  }
  score: null
  ranking: null
  isSimulation: boolean
  readOnly: boolean
  disclaimer: string
  generatedAt: string
}

export async function apiFetchAtsSummary(applicationId: string): Promise<AtsSummaryResponse> {
  return requestJson(
    `/api/committee/participants/${encodeURIComponent(applicationId)}/ats-summary`,
  )
}

export async function apiRegenerateAtsSummary(applicationId: string): Promise<AtsSummaryResponse> {
  return requestJson(
    `/api/committee/participants/${encodeURIComponent(applicationId)}/ats-summary/generate`,
    { method: 'POST' },
  )
}

export async function apiVerifyPhysicalDocument(
  documentId: string,
  verified: boolean,
  note?: string,
): Promise<{ message: string; document: MokaDocument }> {
  return requestJson(
    `/api/committee/documents/${encodeURIComponent(documentId)}/physical-verify`,
    {
      method: 'PATCH',
      body: { verified, note: note || undefined },
    },
  )
}

export interface TimelinePayload {
  title: string
  description?: string | null
  startDate?: string | null
  endDate?: string | null
  sortOrder?: number
  isPublished?: boolean
}

export async function apiCreateTimeline(
  payload: TimelinePayload,
): Promise<{ message: string; timeline: TimelineItem }> {
  return requestJson('/api/committee/timeline', { method: 'POST', body: payload })
}

export async function apiUpdateTimeline(
  id: string,
  payload: TimelinePayload,
): Promise<{ message: string; timeline: TimelineItem }> {
  return requestJson(`/api/committee/timeline/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
}

export async function apiDeleteTimeline(
  id: string,
): Promise<{ message: string; deletedId: string }> {
  return requestJson(`/api/committee/timeline/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export type AnnouncementTarget = 'decided' | 'accepted' | 'rejected' | 'all_submitted'

export interface AnnouncementResult {
  message: string
  publishedAt: string
  selectionReleaseAt: string | null
  targetStatuses: string[]
  totalRecipients: number
  sentCount: number
  failedCount: number
}

export async function apiPublishAnnouncement(payload: {
  title?: string
  message: string
  targetStatus: AnnouncementTarget
  publishSelectionNow?: boolean
}): Promise<AnnouncementResult> {
  return requestJson('/api/committee/announcements/publish', { method: 'POST', body: payload })
}

export interface RetentionResult {
  dryRun: boolean
  olderThanDays: number
  candidateCount?: number
  candidateIds?: string[]
  anonymizedCount?: number
  deletedStorageObjects?: number
}

export async function apiRunRetention(payload: {
  olderThanDays: number
  dryRun: boolean
}): Promise<RetentionResult> {
  return requestJson('/api/committee/retention/anonymize', { method: 'POST', body: payload })
}
