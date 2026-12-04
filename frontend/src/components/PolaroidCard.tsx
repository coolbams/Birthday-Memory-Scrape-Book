import { motion } from 'motion/react'
import type { CSSProperties } from 'react'
import type { MemoryContribution } from '../types/memory'

interface PolaroidCardProps {
  memory: MemoryContribution
  index: number
  revealed: boolean
  animationsEnabled: boolean
}

const CARD_ROTATIONS = [-3, 1.8, -2.4, 2.6, -1.9, 3]
const DESKTOP_OFFSETS = [
  'lg:translate-y-0',
  'lg:-translate-y-4',
  'lg:translate-y-2',
  'lg:translate-y-3',
  'lg:-translate-y-2',
  'lg:translate-y-1',
]
const RESTING_Z = ['z-10', 'z-20', 'z-10', 'z-20', 'z-10', 'z-20']

export function PolaroidCard({
  memory,
  index,
  revealed,
  animationsEnabled,
}: PolaroidCardProps) {
  const rotation = CARD_ROTATIONS[index % CARD_ROTATIONS.length]
  const desktopOffset = DESKTOP_OFFSETS[index % DESKTOP_OFFSETS.length]
  const restingZ = RESTING_Z[index % RESTING_Z.length]
  const hasTape = index % 2 === 0

  return (
    <motion.li
      initial={animationsEnabled ? { opacity: 0, y: 22, scale: 0.94 } : false}
      animate={
        revealed || !animationsEnabled
          ? { opacity: 1, y: 0, scale: 1 }
          : { opacity: 0, y: 22, scale: 0.94 }
      }
      transition={
        animationsEnabled
          ? {
              duration: 0.55,
              delay: Math.min(0.12 + index * 0.08, 0.72),
              ease: [0.22, 1, 0.36, 1],
            }
          : { duration: 0 }
      }
      className={`relative w-full max-w-[248px] min-[350px]:max-w-none sm:max-w-[248px] ${restingZ} hover:z-30`}
    >
      <div className={desktopOffset}>
        <article
          style={{ '--card-rot': `${rotation}deg` } as CSSProperties}
          className="polaroid-tilt relative rounded-[3px] border border-border-soft bg-paper p-3.5 pb-4 shadow-[var(--shadow-polaroid-resting)] transition-[translate,box-shadow] duration-200 hover:-translate-y-1.5 hover:shadow-[var(--shadow-polaroid-elevated)] min-[350px]:p-2 min-[350px]:pb-2.5 sm:p-3.5 sm:pb-4"
        >
          {hasTape ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -top-2 left-1/2 h-4 w-13 -translate-x-1/2 rounded-[1px] border border-border-soft/75 bg-linen/80 min-[350px]:-top-1.5 min-[350px]:h-3 min-[350px]:w-9 sm:-top-2 sm:h-4 sm:w-13"
            />
          ) : null}

          <div className="overflow-hidden rounded-[1px] bg-linen">
            <img
              src={memory.thumbnailUrl ?? memory.photoUrl}
              alt={
                memory.contributorName
                  ? `Birthday memory shared by ${memory.contributorName}`
                  : 'Shared birthday memory'
              }
              width={440}
              height={388}
              loading={index < 3 ? 'eager' : 'lazy'}
              fetchPriority={index < 3 ? 'high' : 'auto'}
              className="aspect-[220/194] w-full object-cover"
            />
          </div>

          <div className="mt-3 flex min-h-[76px] flex-col justify-between gap-2 min-[350px]:mt-2 min-[350px]:min-h-[58px] min-[350px]:gap-1.5 sm:mt-3 sm:min-h-[76px] sm:gap-2">
            <p className="break-words font-serif text-[14px] italic leading-[20px] text-espresso min-[350px]:text-[12px] min-[350px]:leading-[16px] sm:text-[14px] sm:leading-[20px]">
              {memory.wish}
            </p>
            {memory.contributorName ? (
              <p className="text-xs font-medium tracking-[0.01em] text-walnut min-[350px]:text-[11px] sm:text-xs">
                — {memory.contributorName}
              </p>
            ) : null}
          </div>
        </article>
      </div>
    </motion.li>
  )
}
