import { Cake, ChevronDown, KeyRound } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { AccessStatus, BirthdayInfo, MemoryContribution } from '../types/memory'
import { AnimationToggle } from './AnimationToggle'
import { BirthdayTypography } from './BirthdayTypography'
import { Confetti } from './Confetti'
import { MemoryWall } from './MemoryWall'

interface CelebrationSectionProps {
  birthday: BirthdayInfo
  memories: MemoryContribution[]
  animationsEnabled: boolean
  onToggleAnimations: () => void
  accessStatus: AccessStatus
  isHost?: boolean
  onOpenAccessDialog: () => void
  isLoadingMemories: boolean
  loadError: string | null
  onRetryLoad: () => void
}

function formatBirthdayDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) {
    return isoDate
  }
  return new Intl.DateTimeFormat(undefined, {
    month: 'long',
    day: 'numeric',
  }).format(parsed)
}

export function CelebrationSection({
  birthday,
  memories,
  animationsEnabled,
  onToggleAnimations,
  accessStatus,
  isHost = false,
  onOpenAccessDialog,
  isLoadingMemories,
  loadError,
  onRetryLoad,
}: CelebrationSectionProps) {
  const [isRevealed, setIsRevealed] = useState(!animationsEnabled)
  const effectiveRevealed = isRevealed || !animationsEnabled
  const formattedDate = formatBirthdayDate(birthday.birthdayDate)

  const handleBurst = useCallback(() => {
    setIsRevealed(true)
  }, [])

  useEffect(() => {
    if (!animationsEnabled || isRevealed) return
    const timer = window.setTimeout(() => {
      setIsRevealed(true)
    }, 1450)
    return () => window.clearTimeout(timer)
  }, [animationsEnabled, isRevealed])

  return (
    <section
      aria-labelledby="birthday-heading"
      className="relative flex h-[100svh] w-full flex-col justify-between overflow-hidden bg-cream px-4 py-4 min-[350px]:px-3 sm:px-10 sm:py-6 md:px-14 md:py-7"
    >
      <BirthdayTypography
        revealed={effectiveRevealed}
        animationsEnabled={animationsEnabled}
      />
      <Confetti enabled={animationsEnabled} onBurst={handleBurst} />

      <header className="relative z-30 mx-auto flex w-full max-w-[1328px] shrink-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5 text-chocolate">
          <Cake className="h-5 w-5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <p className="truncate font-serif text-base italic sm:text-lg">
            For {birthday.honoreeName}
            <span className="hidden sm:inline">, {formattedDate}</span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <AnimationToggle enabled={animationsEnabled} onToggle={onToggleAnimations} />
          {isHost ? (
            <a
              href="/host"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-sage/35 bg-paper/90 px-3.5 text-xs font-medium text-chocolate transition-colors duration-150 hover:border-chocolate hover:bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-cream sm:px-4 sm:text-sm"
            >
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-sage" />
              <span>Invite friends</span>
            </a>
          ) : null}
          <button
            type="button"
            onClick={onOpenAccessDialog}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border-soft bg-paper/85 px-3.5 text-xs font-medium text-chocolate transition-colors duration-150 hover:border-border-strong hover:bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-cream sm:px-4 sm:text-sm"
          >
            {accessStatus === 'verified' ? (
              <>
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-sage" />
                <span>Guest active</span>
              </>
            ) : (
              <>
                <KeyRound className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Invite code</span>
              </>
            )}
          </button>
          <a
            href="#upload-memory"
            className="hidden h-9 items-center justify-center rounded-full border border-border-soft bg-paper/85 px-4 text-sm font-medium text-chocolate transition-colors duration-150 hover:border-border-strong hover:bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-cream sm:inline-flex"
          >
            Add a memory
          </a>
        </div>
      </header>

      <div
        role="region"
        aria-label="Birthday memories"
        aria-live="polite"
        tabIndex={0}
        className="memory-wall-scroll relative z-20 mx-auto my-1 flex w-full max-w-[1328px] flex-1 min-h-0 flex-col overflow-y-auto overflow-x-clip rounded-sm px-1 py-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate/40 sm:my-2 sm:px-4 sm:py-6"
      >
        {loadError && memories.length === 0 ? (
          <div className="relative z-20 mx-auto my-auto max-w-md rounded-[3px] border border-rust/35 bg-paper/95 px-6 py-7 text-center shadow-[var(--shadow-polaroid-resting)]">
            <p className="font-serif text-lg text-espresso">Could not load memories</p>
            <p className="mt-1.5 text-sm text-walnut">{loadError}</p>
            <button
              type="button"
              onClick={onRetryLoad}
              className="mt-4 inline-flex h-9 cursor-pointer items-center justify-center rounded-[8px] bg-chocolate px-4 text-sm font-medium text-paper transition-colors duration-150 hover:bg-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate"
            >
              Try again
            </button>
          </div>
        ) : isLoadingMemories && memories.length === 0 ? (
          <div className="relative z-20 mx-auto my-auto max-w-md rounded-[3px] border border-border-soft bg-paper/90 px-6 py-7 text-center shadow-[var(--shadow-polaroid-resting)]">
            <p className="font-serif text-lg text-espresso">Opening the memory scrapbook…</p>
          </div>
        ) : (
          <MemoryWall
            memories={memories}
            revealed={effectiveRevealed}
            animationsEnabled={animationsEnabled}
          />
        )}
      </div>

      <div className="relative z-30 flex shrink-0 justify-center pt-1">
        <a
          href="#upload-memory"
          className="group inline-flex flex-col items-center gap-1 rounded-md px-3 py-1.5 text-[13px] text-walnut transition-colors duration-150 hover:text-espresso focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
        >
          <span>Scroll to add a memory</span>
          <ChevronDown
            className="h-4 w-4 transition-transform duration-150 group-hover:translate-y-0.5"
            strokeWidth={1.5}
            aria-hidden="true"
          />
        </a>
      </div>
    </section>
  )
}
