import type {
  AdminTokenList,
  AdminTokenSummary,
  BirthdayInfo,
  GeneratedAccessCode,
  GeneratedHostToken,
  HostAccessCodeSummary,
  MemoryContribution,
  SessionStatus,
} from '../types/memory'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  status: number
  retryAfterSeconds?: number

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
  }
}

function apiUrl(path: string): string {
  return `${API_BASE}${path}`
}

function resolveAssetUrl(path: string): string {
  if (!API_BASE || path.startsWith('http://') || path.startsWith('https://')) {
    return path
  }
  return `${API_BASE}${path}`
}

async function extractErrorMessage(res: Response): Promise<string> {
  const fallback = `Request failed (${res.status}). Please try again.`
  try {
    const data: unknown = await res.json()
    if (data && typeof data === 'object' && 'detail' in data) {
      const detail = (data as { detail: unknown }).detail
      if (typeof detail === 'string' && detail.trim()) {
        return detail
      }
      if (Array.isArray(detail) && detail.length > 0) {
        const first = detail[0] as { msg?: unknown } | undefined
        if (first && typeof first.msg === 'string') {
          return first.msg
        }
      }
    }
  } catch {
    // Non-JSON response body
  }
  return fallback
}

export function formatTimestamp(isoDate: string): string {
  const parsed = new Date(isoDate)
  if (Number.isNaN(parsed.getTime())) return isoDate
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed)
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), {
    credentials: 'include',
    ...init,
  })
  if (!res.ok) {
    const message = await extractErrorMessage(res)
    const retryHeader = res.headers.get('Retry-After')
    const retryAfterSeconds = retryHeader ? Number.parseInt(retryHeader, 10) : undefined
    throw new ApiError(
      message,
      res.status,
      Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined
    )
  }
  return (await res.json()) as T
}

interface RawBirthdayResponse {
  id: number
  title: string
  honoree_name: string
  birthday_date: string
}

interface RawContributionResponse {
  id: number
  contributor_name: string | null
  photo_url: string
  thumbnail_url: string | null
  wish: string
  created_at: string
}

interface RawSessionResponse {
  authenticated: boolean
  expires_at: string | null
  role?: string | null
}

interface RawHostTokenCreatedResponse {
  id: number
  token: string
  expires_at: string
}

interface RawAdminTokenSummaryResponse {
  id: number
  code_type: string
  status: string
  created_at: string
  expires_at: string
  verified_at: string | null
  has_active_session: boolean
}

interface RawAdminTokenListResponse {
  host_tokens: RawAdminTokenSummaryResponse[]
  guest_codes: RawAdminTokenSummaryResponse[]
}

interface RawAccessCodeCreatedResponse {
  id: number
  code: string
  status: string
  created_at: string
  expires_at: string
}

interface RawAccessCodeSummaryResponse {
  id: number
  status: string
  created_at: string
  expires_at: string
  verified_at: string | null
}

function mapContribution(raw: RawContributionResponse): MemoryContribution {
  return {
    id: String(raw.id),
    contributorName: raw.contributor_name,
    photoUrl: resolveAssetUrl(raw.photo_url),
    thumbnailUrl: raw.thumbnail_url ? resolveAssetUrl(raw.thumbnail_url) : null,
    wish: raw.wish,
    createdAt: raw.created_at,
  }
}

export async function fetchBirthday(): Promise<BirthdayInfo> {
  const raw = await requestJson<RawBirthdayResponse>('/api/birthday')
  return {
    id: String(raw.id),
    title: raw.title,
    honoreeName: raw.honoree_name,
    birthdayDate: raw.birthday_date,
  }
}

export async function updateAdminBirthday(payload: {
  honoreeName: string
  birthdayDate: string
}): Promise<BirthdayInfo> {
  const raw = await requestJson<RawBirthdayResponse>('/api/admin/birthday', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      honoree_name: payload.honoreeName,
      birthday_date: payload.birthdayDate,
    }),
  })
  return {
    id: String(raw.id),
    title: raw.title,
    honoreeName: raw.honoree_name,
    birthdayDate: raw.birthday_date,
  }
}

export async function fetchContributions(): Promise<MemoryContribution[]> {
  const rawList = await requestJson<RawContributionResponse[]>('/api/contributions')
  return rawList.map(mapContribution)
}

export async function fetchSession(): Promise<SessionStatus> {
  const raw = await requestJson<RawSessionResponse>('/api/session')
  return {
    authenticated: raw.authenticated,
    expiresAt: raw.expires_at,
  }
}

export async function verifyAccessCode(code: string): Promise<SessionStatus> {
  const raw = await requestJson<RawSessionResponse>('/api/access-codes/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  return {
    authenticated: raw.authenticated,
    expiresAt: raw.expires_at,
  }
}

export async function logoutSession(): Promise<void> {
  await requestJson<RawSessionResponse>('/api/session/logout', {
    method: 'POST',
  })
}

export async function uploadContribution(payload: {
  file: File
  wish: string
  contributorName: string | null
}): Promise<MemoryContribution> {
  const form = new FormData()
  form.append('photo', payload.file)
  form.append('wish', payload.wish)
  if (payload.contributorName) {
    form.append('contributor_name', payload.contributorName)
  }

  const raw = await requestJson<RawContributionResponse>('/api/contributions', {
    method: 'POST',
    body: form,
  })
  return mapContribution(raw)
}

function mapAdminTokenSummary(raw: RawAdminTokenSummaryResponse): AdminTokenSummary {
  return {
    id: raw.id,
    codeType: raw.code_type,
    status: raw.status,
    createdAt: raw.created_at,
    expiresAt: raw.expires_at,
    verifiedAt: raw.verified_at,
    hasActiveSession: raw.has_active_session,
  }
}

export async function fetchHostSession(): Promise<SessionStatus> {
  const raw = await requestJson<RawSessionResponse>('/api/host/session')
  return {
    authenticated: raw.authenticated,
    expiresAt: raw.expires_at,
    role: raw.role ?? null,
  }
}

export async function claimHostToken(token: string): Promise<SessionStatus> {
  const raw = await requestJson<RawSessionResponse>('/api/host/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  })
  return {
    authenticated: raw.authenticated,
    expiresAt: raw.expires_at,
    role: raw.role ?? null,
  }
}

export async function logoutHostSession(): Promise<void> {
  await requestJson<RawSessionResponse>('/api/host/logout', {
    method: 'POST',
  })
}

export async function createGuestAccessCodeAsHost(
  expiresInHours = 24
): Promise<GeneratedAccessCode> {
  const raw = await requestJson<RawAccessCodeCreatedResponse>('/api/access-codes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expires_in_hours: expiresInHours }),
  })
  return {
    id: raw.id,
    code: raw.code,
    status: raw.status,
    createdAt: raw.created_at,
    expiresAt: raw.expires_at,
  }
}

export async function listGuestAccessCodesAsHost(): Promise<HostAccessCodeSummary[]> {
  const rawList = await requestJson<RawAccessCodeSummaryResponse[]>('/api/access-codes')
  return rawList.map((raw) => ({
    id: raw.id,
    status: raw.status,
    createdAt: raw.created_at,
    expiresAt: raw.expires_at,
    verifiedAt: raw.verified_at,
  }))
}

export async function revokeGuestAccessCodeAsHost(
  codeId: number
): Promise<HostAccessCodeSummary> {
  const raw = await requestJson<RawAccessCodeSummaryResponse>(
    `/api/access-codes/${codeId}/revoke`,
    { method: 'POST' }
  )
  return {
    id: raw.id,
    status: raw.status,
    createdAt: raw.created_at,
    expiresAt: raw.expires_at,
    verifiedAt: raw.verified_at,
  }
}

export async function fetchAdminSession(): Promise<SessionStatus> {
  const raw = await requestJson<RawSessionResponse>('/api/admin/session')
  return {
    authenticated: raw.authenticated,
    expiresAt: raw.expires_at,
    role: raw.role ?? null,
  }
}

export async function loginAdmin(username: string, password: string): Promise<SessionStatus> {
  const raw = await requestJson<RawSessionResponse>('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  return {
    authenticated: raw.authenticated,
    expiresAt: raw.expires_at,
    role: raw.role ?? null,
  }
}

export async function logoutAdmin(): Promise<void> {
  await requestJson<RawSessionResponse>('/api/admin/logout', {
    method: 'POST',
  })
}

export async function createAdminHostToken(expiresInHours = 72): Promise<GeneratedHostToken> {
  const raw = await requestJson<RawHostTokenCreatedResponse>('/api/admin/host-tokens', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expires_in_hours: expiresInHours }),
  })
  return {
    id: raw.id,
    token: raw.token,
    expiresAt: raw.expires_at,
  }
}

export async function fetchAdminTokens(): Promise<AdminTokenList> {
  const raw = await requestJson<RawAdminTokenListResponse>('/api/admin/tokens')
  return {
    hostTokens: raw.host_tokens.map(mapAdminTokenSummary),
    guestCodes: raw.guest_codes.map(mapAdminTokenSummary),
  }
}

export async function revokeAdminToken(codeId: number): Promise<AdminTokenSummary> {
  const raw = await requestJson<RawAdminTokenSummaryResponse>(
    `/api/admin/tokens/${codeId}/revoke`,
    { method: 'POST' }
  )
  return mapAdminTokenSummary(raw)
}
