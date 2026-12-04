import { Button } from '@heroui/react'
import { ArrowLeft, Cake, Check, Copy, Loader2, LogOut, Plus, Share2, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  ApiError,
  claimHostToken,
  createGuestAccessCodeAsHost,
  fetchHostSession,
  formatTimestamp,
  listGuestAccessCodesAsHost,
  logoutHostSession,
  revokeGuestAccessCodeAsHost,
} from '../api/client'
import type { BirthdayInfo, GeneratedAccessCode, HostAccessCodeSummary } from '../types/memory'

interface HostPageProps {
  birthday: BirthdayInfo
}

type HostViewStatus = 'loading' | 'active' | 'inactive'

const hostClaimCache = new Map<string, Promise<{ active: boolean; codes: HostAccessCodeSummary[] }>>()

async function claimAndLoadHost(rawToken: string): Promise<{
  active: boolean
  codes: HostAccessCodeSummary[]
}> {
  const existing = hostClaimCache.get(rawToken)
  if (existing) {
    return existing
  }

  const pending = (async () => {
    try {
      const claimed = await claimHostToken(rawToken)
      if (claimed.authenticated) {
        const codes = await listGuestAccessCodesAsHost()
        return { active: true, codes }
      }
    } catch {
      // Fall through to existing session check in case a link was revisited while already signed in
    }

    const session = await fetchHostSession()
    if (!session.authenticated) {
      return { active: false, codes: [] }
    }
    const codes = await listGuestAccessCodesAsHost()
    return { active: true, codes }
  })()

  hostClaimCache.set(rawToken, pending)
  return pending
}

async function initializeHostPortal(rawToken: string | null): Promise<{
  active: boolean
  codes: HostAccessCodeSummary[]
}> {
  if (rawToken) {
    return claimAndLoadHost(rawToken)
  }

  const session = await fetchHostSession()
  if (!session.authenticated) {
    return { active: false, codes: [] }
  }
  const codes = await listGuestAccessCodesAsHost()
  return { active: true, codes }
}

export function HostPage({ birthday }: HostPageProps) {
  const [urlToken] = useState<string | null>(() =>
    typeof window === 'undefined'
      ? null
      : new URLSearchParams(window.location.search).get('token')
  )
  const [viewStatus, setViewStatus] = useState<HostViewStatus>('loading')
  const [codes, setCodes] = useState<HostAccessCodeSummary[]>([])
  const [latestCode, setLatestCode] = useState<GeneratedAccessCode | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [copiedField, setCopiedField] = useState<'code' | 'message' | null>(null)

  useEffect(() => {
    let mounted = true

    initializeHostPortal(urlToken)
      .then(({ active, codes: loadedCodes }) => {
        if (!mounted) return
        setViewStatus(active ? 'active' : 'inactive')
        setCodes(loadedCodes)
      })
      .catch(() => {
        if (!mounted) return
        setViewStatus('inactive')
      })
      .finally(() => {
        if (mounted && urlToken && window.location.search.includes('token=')) {
          window.history.replaceState({}, '', window.location.pathname)
        }
      })

    return () => {
      mounted = false
    }
  }, [urlToken])

  const handleGenerateCode = async () => {
    setIsBusy(true)
    setActionError(null)
    setCopiedField(null)
    try {
      const created = await createGuestAccessCodeAsHost(24)
      setLatestCode(created)
      const refreshed = await listGuestAccessCodesAsHost()
      setCodes(refreshed)
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        setViewStatus('inactive')
      } else {
        setActionError(error instanceof Error ? error.message : 'Could not create an invite code.')
      }
    } finally {
      setIsBusy(false)
    }
  }

  const handleRevokeCode = async (codeId: number) => {
    setIsBusy(true)
    setActionError(null)
    try {
      const updated = await revokeGuestAccessCodeAsHost(codeId)
      setCodes((prev) => prev.map((item) => (item.id === codeId ? updated : item)))
      if (latestCode?.id === codeId) {
        setLatestCode((prev) => (prev ? { ...prev, status: updated.status } : null))
      }
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        setViewStatus('inactive')
      } else {
        setActionError(error instanceof Error ? error.message : 'Could not cancel this invite code.')
      }
    } finally {
      setIsBusy(false)
    }
  }

  const handleCopy = async (kind: 'code' | 'message') => {
    if (!latestCode) return
    const text =
      kind === 'code'
        ? latestCode.code
        : `Join ${birthday.honoreeName}'s birthday memory wall at ${window.location.origin} with invite code ${latestCode.code}`
    try {
      await navigator.clipboard.writeText(text)
      setCopiedField(kind)
      window.setTimeout(() => setCopiedField(null), 1800)
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  const handleSignOut = async () => {
    setActionError(null)
    try {
      await logoutHostSession()
      setViewStatus('inactive')
      setLatestCode(null)
      setCodes([])
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not sign out cleanly.')
    }
  }

  return (
    <div className="min-h-[100svh] bg-cream px-4 py-8 text-espresso sm:px-8 sm:py-12">
      <div className="mx-auto w-full max-w-[680px] space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <a
            href="/"
            className="inline-flex h-9 items-center gap-2 rounded-full border border-border-soft bg-paper px-4 text-sm font-medium text-chocolate transition-colors duration-150 hover:border-border-strong hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Back to memory wall</span>
          </a>

          {viewStatus === 'active' ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border-soft bg-paper px-3.5 text-xs font-medium text-walnut transition-colors duration-150 hover:border-border-strong hover:text-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate sm:text-sm"
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Sign out</span>
            </button>
          ) : null}
        </header>

        {viewStatus === 'loading' ? (
          <main className="rounded-[14px] border border-border-soft bg-paper p-8 shadow-[var(--shadow-polaroid-resting)] sm:p-10">
            <div className="flex items-center gap-3 text-walnut">
              <Loader2
                className="h-5 w-5 animate-spin motion-reduce:animate-none"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <p className="text-sm font-medium">Opening your host invite pass…</p>
            </div>
          </main>
        ) : viewStatus === 'inactive' ? (
          <main className="rounded-[14px] border border-border-soft bg-paper p-8 shadow-[var(--shadow-dialog)] sm:p-10">
            <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-border-soft bg-cream text-chocolate">
              <Cake className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
            </span>
            <h1 className="font-serif text-2xl font-semibold tracking-[-0.015em] text-espresso text-balance sm:text-[1.85rem]">
              Host invite required
            </h1>
            <p className="mt-2 max-w-[46ch] text-[15px] leading-relaxed text-walnut">
              This page only opens with a fresh personal host link. Ask the celebration organizer to send you a new link, or return to the memory wall to browse everyone&apos;s wishes.
            </p>
            <div className="mt-6">
              <a
                href="/"
                className="inline-flex h-10 items-center justify-center rounded-[8px] bg-chocolate px-5 text-sm font-medium text-paper transition-colors duration-150 hover:bg-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              >
                Visit {birthday.honoreeName}&apos;s memory wall
              </a>
            </div>
          </main>
        ) : (
          <main className="space-y-6">
            <section className="rounded-[14px] border border-border-soft bg-paper p-6 shadow-[var(--shadow-dialog)] sm:p-8">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-sage/30 bg-sage-tint px-3 py-1 text-xs font-medium text-sage">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-sage" />
                    <span>Host pass active</span>
                  </span>
                  <h1 className="mt-3 font-serif text-2xl font-semibold tracking-[-0.015em] text-espresso text-balance sm:text-[2rem]">
                    Invite friends to {birthday.honoreeName}&apos;s wall
                  </h1>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-walnut">
                    Create a single-use 6-digit invite code for each friend so they can upload a favorite Polaroid and birthday wish.
                  </p>
                </div>
              </div>

              {actionError ? (
                <p
                  role="alert"
                  className="mt-4 rounded-[6px] border border-rust/35 bg-rust-tint px-3.5 py-2.5 text-sm text-rust"
                >
                  {actionError}
                </p>
              ) : null}

              <div className="mt-6">
                <Button
                  type="button"
                  isDisabled={isBusy}
                  onPress={handleGenerateCode}
                  className="h-11 rounded-[8px] bg-chocolate px-5 text-sm font-medium text-paper transition-colors duration-150 hover:bg-espresso data-[disabled=true]:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
                >
                  {isBusy ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2
                        className="h-4 w-4 animate-spin motion-reduce:animate-none"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>Generating…</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      <span>Create 6-digit invite code</span>
                    </span>
                  )}
                </Button>
              </div>

              {latestCode ? (
                <div className="mt-6 rounded-[10px] border border-border-strong bg-cream px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-walnut">
                        Ready to share (valid until {formatTimestamp(latestCode.expiresAt)})
                      </p>
                      <p className="mt-1 font-serif text-3xl font-semibold tracking-[0.22em] text-espresso tabular-nums">
                        {latestCode.code}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopy('code')}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[6px] border border-border-soft bg-paper px-3.5 text-xs font-medium text-chocolate transition-colors duration-150 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate"
                      >
                        {copiedField === 'code' ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-sage" aria-hidden="true" />
                            <span>Code copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy code</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopy('message')}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[6px] border border-border-soft bg-paper px-3.5 text-xs font-medium text-chocolate transition-colors duration-150 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate"
                      >
                        {copiedField === 'message' ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-sage" aria-hidden="true" />
                            <span>Invite copied</span>
                          </>
                        ) : (
                          <>
                            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy message</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>

            <section className="rounded-[14px] border border-border-soft bg-paper p-6 shadow-[var(--shadow-polaroid-resting)] sm:p-8">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-xl font-semibold text-espresso">
                  Sent invite codes
                </h2>
                <span className="text-xs font-medium text-walnut tabular-nums">
                  {codes.length} {codes.length === 1 ? 'code' : 'codes'}
                </span>
              </div>

              {codes.length === 0 ? (
                <p className="mt-3 text-sm text-walnut">
                  No invite codes yet. Tap &ldquo;Create 6-digit invite code&rdquo; above when you are ready to invite friends.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-border-soft">
                  {codes.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-medium text-espresso tabular-nums">
                            Invite #{item.id}
                          </span>
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              item.status === 'verified'
                                ? 'bg-sage-tint text-sage'
                                : item.status === 'revoked'
                                  ? 'bg-rust-tint text-rust'
                                  : item.status === 'expired'
                                    ? 'bg-cream text-walnut'
                                    : 'bg-cream text-chocolate'
                            }`}
                          >
                            {item.status === 'verified' ? 'claimed' : item.status}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-walnut tabular-nums">
                          Created {formatTimestamp(item.createdAt)}, expires {formatTimestamp(item.expiresAt)}
                        </p>
                      </div>

                      {item.status === 'pending' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRevokeCode(item.id)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[6px] border border-rust/30 bg-rust-tint px-3 text-xs font-medium text-rust transition-colors duration-150 hover:bg-rust/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rust disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Cancel</span>
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </main>
        )}
      </div>
    </div>
  )
}
