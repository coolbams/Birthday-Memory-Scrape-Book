export type AccessStatus = 'locked' | 'verified'

export interface BirthdayInfo {
  id: string
  title: string
  honoreeName: string
  birthdayDate: string
}

export interface MemoryContribution {
  id: string
  contributorName: string | null
  photoUrl: string
  thumbnailUrl?: string | null
  wish: string
  createdAt: string
}

export interface MemoryUploadPayload {
  file: File
  previewUrl: string
  wish: string
  contributorName: string | null
}

export interface SessionStatus {
  authenticated: boolean
  expiresAt: string | null
  role?: string | null
}

export interface GeneratedAccessCode {
  id: number
  code: string
  status: string
  createdAt: string
  expiresAt: string
}

export interface HostAccessCodeSummary {
  id: number
  status: string
  createdAt: string
  expiresAt: string
  verifiedAt: string | null
}

export interface GeneratedHostToken {
  id: number
  token: string
  expiresAt: string
}

export interface AdminTokenSummary {
  id: number
  codeType: 'host' | 'guest' | string
  status: string
  createdAt: string
  expiresAt: string
  verifiedAt: string | null
  hasActiveSession: boolean
}

export interface AdminTokenList {
  hostTokens: AdminTokenSummary[]
  guestCodes: AdminTokenSummary[]
}
