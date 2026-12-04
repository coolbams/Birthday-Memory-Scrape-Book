import { Button } from '@heroui/react'
import { Cake, Loader2, X } from 'lucide-react'
import { type ClipboardEvent, type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { ApiError, verifyAccessCode } from '../api/client'
import type { SessionStatus } from '../types/memory'

interface AccessCodeDialogProps {
  isOpen: boolean
  onClose: () => void
  onVerified: (session: SessionStatus) => void
}

const EMPTY_DIGITS = ['', '', '', '', '', '']

export function AccessCodeDialog({ isOpen, onClose, onVerified }: AccessCodeDialogProps) {
  const [digits, setDigits] = useState<string[]>(EMPTY_DIGITS)
  const [guestError, setGuestError] = useState<string | null>(null)
  const [isVerifying, setIsVerifying] = useState(false)
  const [verifiedSession, setVerifiedSession] = useState<SessionStatus | null>(null)

  const digitRefs = useRef<Array<HTMLInputElement | null>>([])
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  const handleClose = () => {
    setDigits(EMPTY_DIGITS)
    setGuestError(null)
    setVerifiedSession(null)
    onClose()
  }

  useEffect(() => {
    if (!isOpen) return

    const timer = window.setTimeout(() => {
      digitRefs.current[0]?.focus()
    }, 30)

    return () => {
      window.clearTimeout(timer)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !isVerifying) {
        setDigits(EMPTY_DIGITS)
        setGuestError(null)
        setVerifiedSession(null)
        onCloseRef.current()
      }
    }
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, isVerifying])

  if (!isOpen) return null

  const codeString = digits.join('')
  const isVerified = Boolean(verifiedSession?.authenticated)

  const handleDigitChange = (index: number, rawValue: string) => {
    if (isVerifying || isVerified) return
    const cleaned = rawValue.replace(/\D/g, '')
    setGuestError(null)

    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev]
        next[index] = ''
        return next
      })
      return
    }

    if (cleaned.length > 1) {
      const next = [...digits]
      for (let offset = 0; offset < cleaned.length && index + offset < 6; offset++) {
        next[index + offset] = cleaned[offset]
      }
      setDigits(next)
      const nextFocus = Math.min(index + cleaned.length, 5)
      digitRefs.current[nextFocus]?.focus()
      return
    }

    setDigits((prev) => {
      const next = [...prev]
      next[index] = cleaned
      return next
    })
    if (index < 5) {
      digitRefs.current[index + 1]?.focus()
    }
  }

  const handleDigitKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace') {
      if (!digits[index] && index > 0) {
        event.preventDefault()
        setDigits((prev) => {
          const next = [...prev]
          next[index - 1] = ''
          return next
        })
        digitRefs.current[index - 1]?.focus()
      }
    } else if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault()
      digitRefs.current[index - 1]?.focus()
    } else if (event.key === 'ArrowRight' && index < 5) {
      event.preventDefault()
      digitRefs.current[index + 1]?.focus()
    }
  }

  const handleDigitPaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    if (isVerifying || isVerified) return
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '')
    if (!pasted) return
    event.preventDefault()
    setGuestError(null)

    const startAt = pasted.length >= 6 ? 0 : index
    const next = [...digits]
    for (let offset = 0; offset < pasted.length && startAt + offset < 6; offset++) {
      next[startAt + offset] = pasted[offset]
    }
    setDigits(next)
    const targetIdx = Math.min(startAt + pasted.length - 1, 5)
    digitRefs.current[targetIdx]?.focus()
  }

  const handleGuestSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isVerified && verifiedSession) {
      onVerified(verifiedSession)
      handleClose()
      return
    }

    if (codeString.length < 6) {
      setGuestError('Enter all 6 digits of your invite code.')
      const firstEmpty = digits.findIndex((d) => !d)
      digitRefs.current[firstEmpty === -1 ? 0 : firstEmpty]?.focus()
      return
    }

    setIsVerifying(true)
    setGuestError(null)
    try {
      const session = await verifyAccessCode(codeString)
      setVerifiedSession(session)
      onVerified(session)
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        const waitHint = error.retryAfterSeconds
          ? ` Wait about ${Math.ceil(error.retryAfterSeconds / 60)} minute(s) before trying again.`
          : ''
        setGuestError(`${error.message}${waitHint}`)
      } else {
        setGuestError(
          error instanceof Error
            ? error.message
            : 'That code is invalid or already used. Check the 6 digits and try again.'
        )
      }
    } finally {
      setIsVerifying(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-espresso/35 px-4 py-6 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isVerifying) {
          handleClose()
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="access-dialog-title"
        className="relative w-full max-w-[440px] rounded-[14px] border border-border-soft bg-paper p-6 shadow-[var(--shadow-dialog)] sm:p-8"
      >
        <button
          type="button"
          onClick={handleClose}
          disabled={isVerifying}
          aria-label="Close invite code dialog"
          className="absolute top-4 right-4 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-walnut transition-colors duration-150 hover:bg-cream hover:text-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate disabled:opacity-45"
        >
          <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>

        <div className="mb-5 flex flex-col items-start gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-border-soft bg-cream text-chocolate">
            <Cake className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </span>

          <div>
            <h2
              id="access-dialog-title"
              className="font-serif text-[1.65rem] font-semibold leading-tight tracking-[-0.015em] text-espresso text-balance sm:text-[1.75rem]"
            >
              {isVerified ? 'Invite code verified' : 'Enter your invite code'}
            </h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-walnut sm:text-[15px]">
              Enter the 6-digit code shared with you to pin a photograph and birthday wish.
            </p>
          </div>
        </div>

        <form noValidate onSubmit={handleGuestSubmit} className="space-y-5">
          <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
            {digits.map((digit, idx) => (
              <input
                key={idx}
                ref={(el) => {
                  digitRefs.current[idx] = el
                }}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={idx === 0 ? 6 : 1}
                spellCheck={false}
                autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                aria-label={`Digit ${idx + 1} of 6`}
                disabled={isVerifying || isVerified}
                value={digit}
                onChange={(event) => handleDigitChange(idx, event.target.value)}
                onKeyDown={(event) => handleDigitKeyDown(idx, event)}
                onPaste={(event) => handleDigitPaste(idx, event)}
                className={`h-13 w-full rounded-[6px] border text-center font-serif text-2xl font-semibold tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 sm:h-15 ${
                  isVerified
                    ? 'border-sage bg-sage-tint text-sage focus-visible:ring-sage'
                    : guestError
                      ? 'border-rust bg-rust-tint text-rust focus-visible:ring-rust'
                      : 'border-border-strong bg-cream text-espresso focus-visible:border-chocolate focus-visible:ring-chocolate/25'
                }`}
              />
            ))}
          </div>

          {guestError ? (
            <p
              role="alert"
              aria-live="polite"
              className="rounded-[6px] border border-rust/35 bg-rust-tint px-3.5 py-2.5 text-[13px] leading-snug text-rust"
            >
              {guestError}
            </p>
          ) : isVerified ? (
            <p
              role="status"
              aria-live="polite"
              className="rounded-[6px] border border-sage/35 bg-sage-tint px-3.5 py-2.5 text-[13px] leading-snug text-sage"
            >
              Code verified. You can now add memories to the wall.
            </p>
          ) : (
            <p className="text-xs text-walnut">Single-use code, valid for 24 hours</p>
          )}

          <Button
            type="submit"
            isDisabled={isVerifying}
            fullWidth
            className="h-11 rounded-[8px] bg-chocolate text-sm font-medium text-paper transition-colors duration-150 hover:bg-espresso data-[disabled=true]:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
          >
            {isVerifying ? (
              <span className="inline-flex items-center gap-2">
                <Loader2
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Verifying…</span>
              </span>
            ) : isVerified ? (
              'Continue to upload'
            ) : (
              'Unlock memory wall'
            )}
          </Button>
        </form>
      </div>
    </div>
  )
}
