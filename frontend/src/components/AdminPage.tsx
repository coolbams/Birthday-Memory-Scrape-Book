import { Button } from '@heroui/react'
import { ArrowLeft, Cake, Check, Copy, KeyRound, Link2, Loader2, LogOut, ShieldCheck, XCircle } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import {
  ApiError,
  createAdminHostToken,
  createGuestAccessCodeAsHost,
  fetchAdminSession,
  fetchAdminTokens,
  fetchBirthday,
  formatTimestamp,
  loginAdmin,
  logoutAdmin,
  revokeAdminToken,
  updateAdminBirthday,
} from '../api/client'
import type {
  AdminTokenList,
  AdminTokenSummary,
  GeneratedAccessCode,
  GeneratedHostToken,
} from '../types/memory'

type AdminViewState = 'loading' | 'signed_out' | 'signed_in'

function statusBadgeClass(item: AdminTokenSummary): string {
  if (item.status === 'revoked') return 'bg-rust-tint text-rust'
  if (item.status === 'verified' && item.hasActiveSession) return 'bg-sage-tint text-sage'
  if (item.status === 'verified') return 'bg-cream text-walnut'
  if (item.status === 'expired') return 'bg-cream text-walnut'
  return 'bg-cream text-chocolate'
}

function statusLabel(item: AdminTokenSummary): string {
  if (item.codeType === 'host') {
    if (item.status === 'verified' && item.hasActiveSession) return 'active host'
    if (item.status === 'verified') return 'session ended'
  } else if (item.status === 'verified' && item.hasActiveSession) {
    return 'active guest'
  }
  return item.status
}

export function AdminPage() {
  const [viewState, setViewState] = useState<AdminViewState>('loading')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState<string | null>(null)
  const [isLoggingIn, setIsLoggingIn] = useState(false)

  const [hostExpiryHours, setHostExpiryHours] = useState(72)
  const [tokens, setTokens] = useState<AdminTokenList>({ hostTokens: [], guestCodes: [] })
  const [generatedHostToken, setGeneratedHostToken] = useState<GeneratedHostToken | null>(null)
  const [generatedGuestCode, setGeneratedGuestCode] = useState<GeneratedAccessCode | null>(null)
  const [copiedTarget, setCopiedTarget] = useState<'hostLink' | 'guestCode' | null>(null)
  const [panelError, setPanelError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)

  const [honoreeName, setHonoreeName] = useState('')
  const [birthdayDate, setBirthdayDate] = useState('')
  const [isSavingBirthday, setIsSavingBirthday] = useState(false)
  const [birthdaySaved, setBirthdaySaved] = useState(false)

  useEffect(() => {
    let mounted = true
    fetchAdminSession()
      .then(async (session) => {
        if (!mounted) return
        if (!session.authenticated) {
          setViewState('signed_out')
          return
        }
        const [loaded, birthdayInfo] = await Promise.all([fetchAdminTokens(), fetchBirthday()])
        if (!mounted) return
        setTokens(loaded)
        setHonoreeName(birthdayInfo.honoreeName)
        setBirthdayDate(birthdayInfo.birthdayDate)
        setViewState('signed_in')
      })
      .catch(() => {
        if (mounted) {
          setViewState('signed_out')
        }
      })
    return () => {
      mounted = false
    }
  }, [])

  const reloadTokens = async () => {
    const latest = await fetchAdminTokens()
    setTokens(latest)
  }

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!username.trim() || !password) {
      setLoginError('Enter both username and password.')
      return
    }

    setIsLoggingIn(true)
    setLoginError(null)
    try {
      await loginAdmin(username.trim(), password)
      const [loaded, birthdayInfo] = await Promise.all([fetchAdminTokens(), fetchBirthday()])
      setTokens(loaded)
      setHonoreeName(birthdayInfo.honoreeName)
      setBirthdayDate(birthdayInfo.birthdayDate)
      setBirthdaySaved(false)
      setPassword('')
      setViewState('signed_in')
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        const waitHint = error.retryAfterSeconds
          ? ` Wait about ${Math.ceil(error.retryAfterSeconds / 60)} minute(s) before trying again.`
          : ''
        setLoginError(`${error.message}${waitHint}`)
      } else {
        setLoginError(error instanceof Error ? error.message : 'Unable to sign in.')
      }
    } finally {
      setIsLoggingIn(false)
    }
  }

  const resetToSignedOut = () => {
    setViewState('signed_out')
    setGeneratedHostToken(null)
    setGeneratedGuestCode(null)
    setTokens({ hostTokens: [], guestCodes: [] })
  }

  const handleLogout = async () => {
    setPanelError(null)
    try {
      await logoutAdmin()
      resetToSignedOut()
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'Could not sign out cleanly.')
    }
  }

  const handleGenerateHostToken = async () => {
    setIsBusy(true)
    setPanelError(null)
    setCopiedTarget(null)
    try {
      const created = await createAdminHostToken(hostExpiryHours)
      setGeneratedHostToken(created)
      await reloadTokens()
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        resetToSignedOut()
        setLoginError('Your session expired. Sign in again.')
      } else {
        setPanelError(error instanceof Error ? error.message : 'Could not create host link.')
      }
    } finally {
      setIsBusy(false)
    }
  }

  const handleGenerateGuestCode = async () => {
    setIsBusy(true)
    setPanelError(null)
    setCopiedTarget(null)
    try {
      const created = await createGuestAccessCodeAsHost(24)
      setGeneratedGuestCode(created)
      await reloadTokens()
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        resetToSignedOut()
        setLoginError('Your session expired. Sign in again.')
      } else {
        setPanelError(error instanceof Error ? error.message : 'Could not create guest code.')
      }
    } finally {
      setIsBusy(false)
    }
  }

  const handleRevokeToken = async (codeId: number) => {
    setIsBusy(true)
    setPanelError(null)
    try {
      await revokeAdminToken(codeId)
      await reloadTokens()
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        resetToSignedOut()
        setLoginError('Your session expired. Sign in again.')
      } else {
        setPanelError(error instanceof Error ? error.message : 'Could not revoke token.')
      }
    } finally {
      setIsBusy(false)
    }
  }

  const handleSaveBirthdayDetails = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!honoreeName.trim() || !birthdayDate.trim()) {
      setPanelError('Enter both a birthday name and date.')
      return
    }
    setIsSavingBirthday(true)
    setPanelError(null)
    setBirthdaySaved(false)
    try {
      const updated = await updateAdminBirthday({
        honoreeName: honoreeName.trim(),
        birthdayDate: birthdayDate.trim(),
      })
      setHonoreeName(updated.honoreeName)
      setBirthdayDate(updated.birthdayDate)
      setBirthdaySaved(true)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        resetToSignedOut()
        setLoginError('Your session expired. Sign in again.')
      } else {
        setPanelError(
          error instanceof Error ? error.message : 'Could not save celebration details.'
        )
      }
    } finally {
      setIsSavingBirthday(false)
    }
  }

  const handleCopy = async (kind: 'hostLink' | 'guestCode', value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedTarget(kind)
      window.setTimeout(() => setCopiedTarget(null), 1800)
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  const hostShareUrl = generatedHostToken
    ? `${window.location.origin}/host?token=${generatedHostToken.token}`
    : ''

  return (
    <div className="min-h-[100svh] bg-cream px-4 py-8 text-espresso sm:px-8 sm:py-12">
      <div className="mx-auto w-full max-w-[820px] space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <a
            href="/"
            className="inline-flex h-9 items-center gap-2 rounded-full border border-border-soft bg-paper px-4 text-sm font-medium text-chocolate transition-colors duration-150 hover:border-border-strong hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Back to memory wall</span>
          </a>

          {viewState === 'signed_in' ? (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border-soft bg-paper px-3.5 text-xs font-medium text-walnut transition-colors duration-150 hover:border-border-strong hover:text-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate sm:text-sm"
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Sign out</span>
            </button>
          ) : null}
        </header>

        {viewState === 'loading' ? (
          <main className="rounded-[14px] border border-border-soft bg-paper p-8 shadow-[var(--shadow-polaroid-resting)] sm:p-10">
            <div className="flex items-center gap-3 text-walnut">
              <Loader2
                className="h-5 w-5 animate-spin motion-reduce:animate-none"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <p className="text-sm font-medium">Checking organizer session…</p>
            </div>
          </main>
        ) : viewState === 'signed_out' ? (
          <main className="mx-auto w-full max-w-[440px] rounded-[14px] border border-border-soft bg-paper p-7 shadow-[var(--shadow-dialog)] sm:p-9">
            <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-border-soft bg-cream text-chocolate">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
            </span>
            <h1 className="font-serif text-2xl font-semibold tracking-[-0.015em] text-espresso text-balance sm:text-[1.75rem]">
              Organizer sign-in
            </h1>
            <p className="mt-1.5 text-[14px] leading-relaxed text-walnut">
              Sign in to issue or revoke birthday host invite links and guest access codes.
            </p>

            <form noValidate onSubmit={handleLogin} className="mt-6 space-y-4">
              <div>
                <label htmlFor="admin-username" className="mb-1.5 block text-xs font-medium text-walnut">
                  Username
                </label>
                <input
                  id="admin-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  spellCheck={false}
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value)
                    if (loginError) setLoginError(null)
                  }}
                  placeholder="admin"
                  className="w-full rounded-[6px] border border-border-strong bg-cream/60 px-3.5 py-2.5 text-sm text-espresso placeholder:text-caramel focus-visible:border-chocolate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate/25"
                />
              </div>

              <div>
                <label htmlFor="admin-password" className="mb-1.5 block text-xs font-medium text-walnut">
                  Password
                </label>
                <input
                  id="admin-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  spellCheck={false}
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value)
                    if (loginError) setLoginError(null)
                  }}
                  placeholder="Enter password…"
                  className="w-full rounded-[6px] border border-border-strong bg-cream/60 px-3.5 py-2.5 text-sm text-espresso placeholder:text-caramel focus-visible:border-chocolate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate/25"
                />
              </div>

              {loginError ? (
                <p
                  role="alert"
                  className="rounded-[6px] border border-rust/35 bg-rust-tint px-3.5 py-2.5 text-[13px] leading-snug text-rust"
                >
                  {loginError}
                </p>
              ) : null}

              <Button
                type="submit"
                fullWidth
                isDisabled={isLoggingIn}
                className="h-11 rounded-[8px] bg-chocolate text-sm font-medium text-paper transition-colors duration-150 hover:bg-espresso data-[disabled=true]:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              >
                {isLoggingIn ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          </main>
        ) : (
          <main className="space-y-6">
            <section className="rounded-[14px] border border-border-soft bg-paper p-6 shadow-[var(--shadow-polaroid-resting)] sm:p-8">
              <div className="flex items-center gap-2 text-chocolate">
                <Cake className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <h2 className="font-serif text-xl font-semibold text-espresso">
                  Celebration details
                </h2>
              </div>
              <p className="mt-1 text-sm leading-relaxed text-walnut">
                Shown at the top of the birthday memory wall and host invite messages.
              </p>

              <form onSubmit={handleSaveBirthdayDetails} className="mt-5 grid gap-4 sm:grid-cols-[1fr_180px_auto] sm:items-end">
                <div>
                  <label htmlFor="honoree-name-input" className="mb-1.5 block text-xs font-medium text-walnut">
                    Birthday person&apos;s name
                  </label>
                  <input
                    id="honoree-name-input"
                    name="honoreeName"
                    type="text"
                    maxLength={80}
                    value={honoreeName}
                    onChange={(event) => {
                      setHonoreeName(event.target.value)
                      if (birthdaySaved) setBirthdaySaved(false)
                    }}
                    placeholder="Maya"
                    className="h-10 w-full rounded-[8px] border border-border-strong bg-cream/60 px-3.5 text-sm text-espresso placeholder:text-caramel focus-visible:border-chocolate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate/25"
                  />
                </div>

                <div>
                  <label htmlFor="birthday-date-input" className="mb-1.5 block text-xs font-medium text-walnut">
                    Birthday date
                  </label>
                  <input
                    id="birthday-date-input"
                    name="birthdayDate"
                    type="date"
                    value={birthdayDate}
                    onChange={(event) => {
                      setBirthdayDate(event.target.value)
                      if (birthdaySaved) setBirthdaySaved(false)
                    }}
                    className="h-10 w-full rounded-[8px] border border-border-strong bg-cream/60 px-3 text-sm text-espresso tabular-nums focus-visible:border-chocolate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate/25"
                  />
                </div>

                <Button
                  type="submit"
                  isDisabled={isSavingBirthday}
                  className="h-10 rounded-[8px] bg-chocolate px-5 text-sm font-medium text-paper transition-colors duration-150 hover:bg-espresso data-[disabled=true]:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate"
                >
                  {isSavingBirthday ? 'Saving…' : 'Save details'}
                </Button>
              </form>

              {birthdaySaved ? (
                <p
                  role="status"
                  aria-live="polite"
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-sage"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Saved celebration details.</span>
                </p>
              ) : null}
            </section>

            <section className="rounded-[14px] border border-border-soft bg-paper p-6 shadow-[var(--shadow-polaroid-resting)] sm:p-8">
              <h1 className="font-serif text-2xl font-semibold tracking-[-0.015em] text-espresso sm:text-[1.9rem]">
                Token management
              </h1>
              <p className="mt-1.5 text-[15px] leading-relaxed text-walnut">
                Mint a single-use link for the birthday host, issue 6-digit guest codes, or revoke active tokens before expiry.
              </p>

              {panelError ? (
                <p
                  role="alert"
                  className="mt-4 rounded-[6px] border border-rust/35 bg-rust-tint px-3.5 py-2.5 text-sm text-rust"
                >
                  {panelError}
                </p>
              ) : null}

              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <div className="rounded-[10px] border border-border-soft bg-cream/55 p-4">
                  <div className="flex items-center gap-2 text-chocolate">
                    <Link2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <h2 className="font-serif text-lg font-semibold text-espresso">
                      Birthday host link
                    </h2>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-walnut">
                    Single-use magic link allowing the host to generate guest codes at /host.
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <label htmlFor="host-expiry-select" className="sr-only">
                      Host link lifetime
                    </label>
                    <select
                      id="host-expiry-select"
                      value={hostExpiryHours}
                      onChange={(event) => setHostExpiryHours(Number(event.target.value))}
                      className="h-10 rounded-[8px] border border-border-strong bg-paper px-3 text-xs font-medium text-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate"
                    >
                      <option value={24}>24 hours</option>
                      <option value={72}>72 hours</option>
                      <option value={168}>7 days</option>
                    </select>

                    <Button
                      type="button"
                      isDisabled={isBusy}
                      onPress={handleGenerateHostToken}
                      className="h-10 flex-1 rounded-[8px] bg-chocolate px-4 text-xs font-medium text-paper transition-colors duration-150 hover:bg-espresso data-[disabled=true]:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate sm:text-sm"
                    >
                      Generate host link
                    </Button>
                  </div>

                  {generatedHostToken ? (
                    <div className="mt-4 rounded-[8px] border border-border-strong bg-paper p-3">
                      <p className="text-[11px] font-medium text-walnut">
                        Host link #{generatedHostToken.id}, expires {formatTimestamp(generatedHostToken.expiresAt)}
                      </p>
                      <p className="mt-1 break-all font-mono text-xs text-espresso">
                        {hostShareUrl}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleCopy('hostLink', hostShareUrl)}
                        className="mt-2.5 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-border-soft bg-cream px-3 text-xs font-medium text-chocolate transition-colors duration-150 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate"
                      >
                        {copiedTarget === 'hostLink' ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-sage" aria-hidden="true" />
                            <span>Copied link</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy host link</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="rounded-[10px] border border-border-soft bg-cream/55 p-4">
                  <div className="flex items-center gap-2 text-chocolate">
                    <KeyRound className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <h2 className="font-serif text-lg font-semibold text-espresso">
                      Guest 6-digit code
                    </h2>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-walnut">
                    Single-use 6-digit code for a guest on the main memory wall (24h expiry).
                  </p>

                  <div className="mt-4">
                    <Button
                      type="button"
                      isDisabled={isBusy}
                      onPress={handleGenerateGuestCode}
                      className="h-10 w-full rounded-[8px] border border-border-strong bg-paper px-4 text-xs font-medium text-chocolate transition-colors duration-150 hover:border-chocolate hover:bg-cream data-[disabled=true]:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate sm:text-sm"
                    >
                      Generate guest code
                    </Button>
                  </div>

                  {generatedGuestCode ? (
                    <div className="mt-4 flex items-center justify-between gap-3 rounded-[8px] border border-border-strong bg-paper p-3">
                      <div>
                        <p className="text-[11px] font-medium text-walnut">
                          Guest code #{generatedGuestCode.id}
                        </p>
                        <p className="font-serif text-2xl font-semibold tracking-[0.2em] text-espresso tabular-nums">
                          {generatedGuestCode.code}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy('guestCode', generatedGuestCode.code)}
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-border-soft bg-cream px-3 text-xs font-medium text-chocolate transition-colors duration-150 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate"
                      >
                        {copiedTarget === 'guestCode' ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-sage" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            </section>

            <section className="rounded-[14px] border border-border-soft bg-paper p-6 shadow-[var(--shadow-polaroid-resting)] sm:p-8">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-xl font-semibold text-espresso">Host tokens</h2>
                <span className="text-xs font-medium text-walnut tabular-nums">
                  {tokens.hostTokens.length} total
                </span>
              </div>

              {tokens.hostTokens.length === 0 ? (
                <p className="mt-3 text-sm text-walnut">No host tokens generated yet.</p>
              ) : (
                <ul className="mt-4 divide-y divide-border-soft">
                  {tokens.hostTokens.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-medium text-espresso tabular-nums">
                            Host #{item.id}
                          </span>
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(item)}`}
                          >
                            {statusLabel(item)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-walnut tabular-nums">
                          Created {formatTimestamp(item.createdAt)}, expires {formatTimestamp(item.expiresAt)}
                          {item.verifiedAt ? `, claimed ${formatTimestamp(item.verifiedAt)}` : ''}
                        </p>
                      </div>

                      {item.status !== 'revoked' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRevokeToken(item.id)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[6px] border border-rust/30 bg-rust-tint px-3 text-xs font-medium text-rust transition-colors duration-150 hover:bg-rust/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rust disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Revoke</span>
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-[14px] border border-border-soft bg-paper p-6 shadow-[var(--shadow-polaroid-resting)] sm:p-8">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-xl font-semibold text-espresso">
                  Guest access codes
                </h2>
                <span className="text-xs font-medium text-walnut tabular-nums">
                  {tokens.guestCodes.length} total
                </span>
              </div>

              {tokens.guestCodes.length === 0 ? (
                <p className="mt-3 text-sm text-walnut">No guest codes generated yet.</p>
              ) : (
                <ul className="mt-4 divide-y divide-border-soft">
                  {tokens.guestCodes.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-medium text-espresso tabular-nums">
                            Code #{item.id}
                          </span>
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(item)}`}
                          >
                            {statusLabel(item)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-walnut tabular-nums">
                          Created {formatTimestamp(item.createdAt)}, expires {formatTimestamp(item.expiresAt)}
                          {item.verifiedAt ? `, used ${formatTimestamp(item.verifiedAt)}` : ''}
                        </p>
                      </div>

                      {item.status !== 'revoked' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRevokeToken(item.id)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[6px] border border-rust/30 bg-rust-tint px-3 text-xs font-medium text-rust transition-colors duration-150 hover:bg-rust/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rust disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Revoke</span>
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
