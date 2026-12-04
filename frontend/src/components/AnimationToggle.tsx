import { Button } from '@heroui/react'

interface AnimationToggleProps {
  enabled: boolean
  onToggle: () => void
}

export function AnimationToggle({ enabled, onToggle }: AnimationToggleProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      onPress={onToggle}
      aria-pressed={enabled}
      aria-label={enabled ? 'Turn celebration motion off' : 'Turn celebration motion on'}
      className="h-9 min-w-0 gap-2 rounded-full border border-border-soft bg-paper/90 px-3.5 text-[13px] font-normal text-espresso transition-colors duration-150 hover:border-border-strong hover:bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocolate focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full transition-colors duration-150 ${
          enabled ? 'bg-sage' : 'bg-border-strong'
        }`}
      />
      <span>{enabled ? 'Motion on' : 'Motion off'}</span>
    </Button>
  )
}
