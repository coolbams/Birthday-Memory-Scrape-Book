import { motion } from 'motion/react'

interface BirthdayTypographyProps {
  revealed: boolean
  animationsEnabled: boolean
}

export function BirthdayTypography({
  revealed,
  animationsEnabled,
}: BirthdayTypographyProps) {
  return (
    <div
      aria-hidden="false"
      className="pointer-events-none absolute inset-0 z-0 flex items-center justify-start px-5 sm:px-10 md:px-14"
    >
      <motion.h1
        id="birthday-heading"
        initial={animationsEnabled ? { opacity: 0.25, scale: 0.96, y: 8 } : false}
        animate={
          revealed || !animationsEnabled
            ? { opacity: 1, scale: 1, y: 0 }
            : { opacity: 0.25, scale: 0.96, y: 8 }
        }
        transition={
          animationsEnabled
            ? { duration: 0.85, ease: [0.22, 1, 0.36, 1] }
            : { duration: 0 }
        }
        className="select-none text-left font-serif text-[clamp(3.75rem,11.5vw,10.25rem)] font-bold uppercase leading-[0.93] tracking-[-0.02em] text-chocolate/[0.13] text-balance"
      >
        HAPPY
        <br />
        BIRTHDAY
      </motion.h1>
    </div>
  )
}
