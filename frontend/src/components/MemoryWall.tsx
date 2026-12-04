import type { MemoryContribution } from '../types/memory'
import { PolaroidCard } from './PolaroidCard'

interface MemoryWallProps {
  memories: MemoryContribution[]
  revealed: boolean
  animationsEnabled: boolean
}

export function MemoryWall({
  memories,
  revealed,
  animationsEnabled,
}: MemoryWallProps) {
  if (memories.length === 0) {
    return (
      <div className="relative z-20 mx-auto my-auto max-w-md rounded-md border border-border-soft bg-paper/90 px-6 py-8 text-center shadow-(--shadow-polaroid-resting)">
        <p className="font-serif text-lg text-espresso">The memory wall is waiting for its first photograph</p>
        <p className="mt-1.5 text-sm text-walnut">
          Scroll down to pin the first Polaroid and birthday wish.
        </p>
      </div>
    )
  }

  return (
    <ul
      aria-label="Birthday memories"
      className="relative z-20 mx-auto my-auto grid w-full max-w-275 list-none grid-cols-1 justify-items-center gap-y-6 p-0 min-[350px]:grid-cols-2 min-[350px]:gap-x-2.5 min-[350px]:gap-y-5 min-[390px]:gap-x-3.5 sm:gap-x-8 sm:gap-y-9 lg:grid-cols-3 lg:gap-x-10 lg:gap-y-8  hide-scrollbar"
    >
      {memories.map((memory, index) => (
        <PolaroidCard
          key={memory.id}
          memory={memory}
          index={index}
          revealed={revealed}
          animationsEnabled={animationsEnabled}
        />
      ))}
    </ul>
  )
}
