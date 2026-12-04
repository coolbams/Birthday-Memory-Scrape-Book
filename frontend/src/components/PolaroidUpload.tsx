import { Button } from '@heroui/react'
import { Camera, Check, KeyRound, Loader2, X } from 'lucide-react'
import { type ChangeEvent, type DragEvent, type FormEvent, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import type { AccessStatus, MemoryUploadPayload } from '../types/memory'

interface PolaroidUploadProps {
  accessStatus: AccessStatus
  isHost?: boolean
  onOpenAccessDialog: () => void
  onSignOut: () => Promise<void>
  onSubmitMemory: (payload: MemoryUploadPayload) => Promise<void>
}

type UploadPhase = 'idle' | 'submitting' | 'success'

const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024
const MAX_WISH_LENGTH = 240
const MAX_NAME_LENGTH = 60

function validateImageFile(candidate: File): string | null {
  if (!ACCEPTED_IMAGE_TYPES.has(candidate.type)) {
    return 'Use a JPEG, PNG, or WebP photograph.'
  }
  if (candidate.size > MAX_FILE_SIZE_BYTES) {
    return 'Choose a photograph smaller than 10\u00A0MB.'
  }
  return null
}

export function PolaroidUpload({
  accessStatus,
  isHost = false,
  onOpenAccessDialog,
  onSignOut,
  onSubmitMemory,
}: PolaroidUploadProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [pinnedPreviewUrl, setPinnedPreviewUrl] = useState<string | null>(null)
  const [wish, setWish] = useState('')
  const [contributorName, setContributorName] = useState('')
  const [phase, setPhase] = useState<UploadPhase>('idle')
  const [isDragging, setIsDragging] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [wishError, setWishError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [isSigningOut, setIsSigningOut] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const photoButtonRef = useRef<HTMLButtonElement>(null)
  const wishInputRef = useRef<HTMLTextAreaElement>(null)
  const draftUrlRef = useRef<string | null>(null)

  const isSubmitting = phase === 'submitting'
  const isSuccess = phase === 'success'
  const hasUnsavedDraft =
    phase === 'idle' && (Boolean(selectedFile) || wish.trim().length > 0 || contributorName.trim().length > 0)

  useEffect(() => {
    return () => {
      if (draftUrlRef.current) {
        URL.revokeObjectURL(draftUrlRef.current)
        draftUrlRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (!hasUnsavedDraft) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasUnsavedDraft])

  const openFilePicker = () => {
    if (isSubmitting) return
    fileInputRef.current?.click()
  }

  const applySelectedFile = (candidate: File | undefined) => {
    if (!candidate) return
    const validationError = validateImageFile(candidate)
    if (validationError) {
      setPhotoError(validationError)
      setSubmitError(null)
      return
    }

    if (draftUrlRef.current) {
      URL.revokeObjectURL(draftUrlRef.current)
      draftUrlRef.current = null
    }

    const nextUrl = URL.createObjectURL(candidate)
    draftUrlRef.current = nextUrl
    setSelectedFile(candidate)
    setPreviewUrl(nextUrl)
    setPinnedPreviewUrl(null)
    setPhase('idle')
    setPhotoError(null)
    setSubmitError(null)
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    applySelectedFile(event.target.files?.[0])
    event.target.value = ''
  }

  const handleRemovePhoto = () => {
    if (isSubmitting) return
    if (draftUrlRef.current) {
      URL.revokeObjectURL(draftUrlRef.current)
      draftUrlRef.current = null
    }
    setSelectedFile(null)
    setPreviewUrl(null)
    setPhotoError(null)
    setSubmitError(null)
    window.requestAnimationFrame(() => {
      photoButtonRef.current?.focus()
    })
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (isSubmitting || isSuccess) return
    event.preventDefault()
    if (!isDragging) {
      setIsDragging(true)
    }
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false)
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    if (isSubmitting || isSuccess) return
    applySelectedFile(event.dataTransfer.files?.[0])
  }

  const handleResetForAnother = () => {
    if (draftUrlRef.current) {
      URL.revokeObjectURL(draftUrlRef.current)
      draftUrlRef.current = null
    }
    setPinnedPreviewUrl(null)
    setSelectedFile(null)
    setPreviewUrl(null)
    setWish('')
    setContributorName('')
    setPhotoError(null)
    setWishError(null)
    setSubmitError(null)
    setPhase('idle')
    window.requestAnimationFrame(() => {
      photoButtonRef.current?.focus()
    })
  }

  const handleSwitchGuest = async () => {
    if (isSigningOut || isSubmitting) return
    setIsSigningOut(true)
    try {
      await onSignOut()
    } finally {
      setIsSigningOut(false)
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting || isSuccess) return

    const trimmedWish = wish.trim()
    const nextPhotoError = selectedFile && previewUrl ? null : 'Select a photograph before pinning.'
    const nextWishError = trimmedWish.length > 0 ? null : 'Write a short birthday wish before pinning.'

    setPhotoError(nextPhotoError)
    setWishError(nextWishError)
    setSubmitError(null)

    if (nextPhotoError) {
      photoButtonRef.current?.focus()
      return
    }
    if (nextWishError) {
      wishInputRef.current?.focus()
      return
    }

    if (accessStatus === 'locked') {
      onOpenAccessDialog()
      return
    }

    if (!selectedFile || !previewUrl) return

    setPhase('submitting')
    try {
      const submittedUrl = previewUrl
      await onSubmitMemory({
        file: selectedFile,
        previewUrl: submittedUrl,
        wish: trimmedWish,
        contributorName: contributorName.trim() || null,
      })
      setPinnedPreviewUrl(submittedUrl)
      setSelectedFile(null)
      setPreviewUrl(null)
      setPhase('success')
    } catch (error) {
      setPhase('idle')
      if (error instanceof ApiError && error.status === 401) {
        setSubmitError('Your guest pass expired or was signed out. Enter a new invite code to pin.')
      } else {
        setSubmitError(
          error instanceof Error && error.message
            ? error.message
            : 'Could not save your memory. Please try again.'
        )
      }
    }
  }

  const activePhotoUrl = isSuccess ? pinnedPreviewUrl : previewUrl

  return (
    <form noValidate onSubmit={handleSubmit} className="flex w-full flex-col items-center">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />

      <div className="w-full max-w-[420px] rounded-[3px] border border-border-soft bg-paper p-4 shadow-[var(--shadow-polaroid-elevated)] sm:p-5">
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className="relative aspect-[380/310] w-full overflow-hidden rounded-[2px]"
        >
          {activePhotoUrl ? (
            <div className="relative h-full w-full bg-linen">
              <img
                src={activePhotoUrl}
                alt={
                  isSuccess
                    ? 'Pinned birthday memory photograph'
                    : 'Selected birthday memory preview'
                }
                width={380}
                height={310}
                className="h-full w-full object-cover"
              />

              {phase === 'idle' ? (
                <div className="absolute top-3 right-3 flex items-center gap-1.5">
                  <button
                    ref={photoButtonRef}
                    type="button"
                    onClick={openFilePicker}
                    className="cursor-pointer rounded-full border border-border-soft bg-paper/95 px-3 py-1.5 text-xs font-medium text-espresso shadow-sm transition-colors duration-150 hover:border-border-strong hover:bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
                  >
                    Change photo
                  </button>
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    aria-label="Remove selected photograph"
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border-soft bg-paper/95 text-walnut shadow-sm transition-colors duration-150 hover:border-border-strong hover:bg-paper hover:text-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              {isSubmitting ? (
                <div className="absolute inset-0 flex items-center justify-center bg-cream/65 backdrop-blur-[1px]">
                  <div
                    role="status"
                    aria-live="polite"
                    className="inline-flex items-center gap-2 rounded-full border border-border-strong bg-paper px-4 py-2 text-sm font-medium text-chocolate shadow-sm"
                  >
                    <Loader2
                      className="h-4 w-4 animate-spin motion-reduce:animate-none"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>Saving your memory…</span>
                  </div>
                </div>
              ) : null}

              {isSuccess ? (
                <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-3">
                  <div
                    role="status"
                    aria-live="polite"
                    className="inline-flex items-center gap-2 rounded-full border border-sage bg-sage-tint px-4 py-2 text-sm font-medium text-sage shadow-sm"
                  >
                    <Check className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                    <span>Pinned to the memory wall</span>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <button
              ref={photoButtonRef}
              type="button"
              onClick={openFilePicker}
              aria-describedby={photoError ? 'photo-error' : undefined}
              className={`group flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2.5 rounded-[2px] border-[1.5px] border-dashed px-6 py-6 text-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-paper ${
                photoError
                  ? 'border-rust bg-rust-tint/45 hover:bg-rust-tint/65'
                  : isDragging
                    ? 'border-chocolate bg-linen/80'
                    : 'border-caramel bg-cream hover:border-chocolate hover:bg-linen/60'
              }`}
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full border border-border-soft bg-paper transition-transform duration-150 group-hover:scale-105">
                <Camera className="h-7 w-7 text-chocolate" strokeWidth={1.5} aria-hidden="true" />
              </span>
              <span className="font-serif text-xl font-medium text-chocolate">Add a memory</span>
              <span className="max-w-[270px] text-[13px] leading-snug text-walnut">
                Click or drop a photo (JPG, PNG, or WebP, max 10&nbsp;MB)
              </span>
            </button>
          )}
        </div>

        {photoError ? (
          <p id="photo-error" role="alert" className="mt-2 text-xs font-medium text-rust">
            {photoError}
          </p>
        ) : null}

        <div className="my-4 h-px w-full bg-border-soft" role="separator" />

        <div className="space-y-3">
          <div>
            <div
              className={`rounded-[6px] border bg-paper px-3.5 py-2.5 transition-colors duration-150 focus-within:ring-2 ${
                wishError
                  ? 'border-rust focus-within:border-rust focus-within:ring-rust/20'
                  : 'border-border-soft focus-within:border-walnut focus-within:ring-chocolate/20'
              }`}
            >
              <label htmlFor="birthday-wish" className="sr-only">
                Birthday wish
              </label>
              <textarea
                ref={wishInputRef}
                id="birthday-wish"
                name="wish"
                rows={3}
                maxLength={MAX_WISH_LENGTH}
                autoComplete="off"
                disabled={isSubmitting || isSuccess}
                aria-invalid={Boolean(wishError)}
                aria-describedby={wishError ? 'wish-error' : undefined}
                value={wish}
                onChange={(event) => {
                  setWish(event.target.value)
                  if (wishError && event.target.value.trim().length > 0) {
                    setWishError(null)
                  }
                }}
                placeholder="Write your wishes…"
                className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-espresso placeholder:text-caramel focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-75"
              />
              <div className="mt-1 flex justify-end text-xs tabular-nums text-walnut">
                {wish.length} / {MAX_WISH_LENGTH}
              </div>
            </div>
            {wishError ? (
              <p id="wish-error" role="alert" className="mt-1.5 text-xs font-medium text-rust">
                {wishError}
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2 rounded-[6px] border border-border-soft bg-cream/45 px-3 py-2 transition-colors duration-150 focus-within:border-walnut focus-within:ring-2 focus-within:ring-chocolate/20">
            <label htmlFor="contributor-name" className="sr-only">
              Your name (optional)
            </label>
            <input
              id="contributor-name"
              name="contributorName"
              type="text"
              autoComplete="name"
              maxLength={MAX_NAME_LENGTH}
              disabled={isSubmitting || isSuccess}
              value={contributorName}
              onChange={(event) => setContributorName(event.target.value)}
              placeholder="Your name (optional)"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-espresso placeholder:text-caramel focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-75"
            />
            <span className="shrink-0 text-xs text-walnut">Optional</span>
          </div>
        </div>
      </div>

      {submitError ? (
        <p
          role="alert"
          aria-live="polite"
          className="mt-4 max-w-[420px] rounded-[6px] border border-rust/35 bg-rust-tint px-4 py-2.5 text-center text-xs font-medium text-rust"
        >
          {submitError}
        </p>
      ) : null}

      <div className="mt-7 flex flex-col items-center gap-3">
        {isSuccess ? (
          <div className="flex flex-wrap items-center justify-center gap-3">
            <a
              href="#main-content"
              className="inline-flex h-11 items-center justify-center rounded-[8px] bg-chocolate px-6 text-sm font-medium text-paper transition-colors duration-150 hover:bg-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
            >
              View on memory wall
            </a>
            <Button
              type="button"
              variant="ghost"
              onPress={handleResetForAnother}
              className="h-11 rounded-[8px] border border-border-strong bg-paper px-5 text-sm font-medium text-chocolate transition-colors duration-150 hover:border-chocolate hover:bg-linen/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
            >
              Add another memory
            </Button>
          </div>
        ) : (
          <Button
            type="submit"
            isDisabled={isSubmitting}
            className="h-11 rounded-[8px] bg-chocolate px-6 text-sm font-medium text-paper transition-colors duration-150 hover:bg-espresso data-[disabled=true]:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
          >
            {isSubmitting ? (
              <span className="inline-flex items-center gap-2">
                <Loader2
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Saving…</span>
              </span>
            ) : (
              'Pin to memory wall'
            )}
          </Button>
        )}

        {isHost ? (
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-walnut">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-sage" />
              <span>Host pass active, ready to pin your memory</span>
            </span>
            <a
              href="/host"
              className="font-medium text-chocolate underline decoration-border-strong underline-offset-4 transition-colors duration-150 hover:text-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate rounded-sm px-1"
            >
              Manage invites
            </a>
          </div>
        ) : accessStatus === 'verified' ? (
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-walnut">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-sage" />
              <span>Guest pass active, ready to pin your memory</span>
            </span>
            <button
              type="button"
              disabled={isSigningOut || isSubmitting}
              onClick={handleSwitchGuest}
              className="cursor-pointer font-medium text-chocolate underline decoration-border-strong underline-offset-4 transition-colors duration-150 hover:text-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate rounded-sm px-1"
            >
              {isSigningOut ? 'Signing out…' : 'Switch guest'}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-walnut">
            <span className="inline-flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-chocolate" strokeWidth={1.75} aria-hidden="true" />
              <span>Requires a 6-digit invite code</span>
            </span>
            <button
              type="button"
              onClick={onOpenAccessDialog}
              className="cursor-pointer font-medium text-chocolate underline decoration-border-strong underline-offset-4 transition-colors duration-150 hover:text-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate rounded-sm px-1"
            >
              Enter invite code
            </button>
          </div>
        )}
      </div>
    </form>
  )
}
