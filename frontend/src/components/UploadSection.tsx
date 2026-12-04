import type { AccessStatus, MemoryUploadPayload } from '../types/memory'
import { PolaroidUpload } from './PolaroidUpload'

interface UploadSectionProps {
  accessStatus: AccessStatus
  isHost?: boolean
  onOpenAccessDialog: () => void
  onSignOut: () => Promise<void>
  onSubmitMemory: (payload: MemoryUploadPayload) => Promise<void>
}

export function UploadSection({
  accessStatus,
  isHost = false,
  onOpenAccessDialog,
  onSignOut,
  onSubmitMemory,
}: UploadSectionProps) {
  return (
    <section
      id="upload-memory"
      aria-labelledby="upload-heading"
      className="flex min-h-[100svh] w-full scroll-mt-0 flex-col items-center justify-center border-t border-border-soft bg-cream px-5 py-16 sm:px-8 md:py-20"
    >
      <div className="mx-auto mb-7 max-w-[540px] text-center">
        <h2
          id="upload-heading"
          className="font-serif text-[1.875rem] font-semibold leading-tight tracking-[-0.015em] text-espresso text-balance sm:text-[2.5rem]"
        >
          Leave a memory on the wall
        </h2>
        <p className="mt-2.5 text-[15px] leading-relaxed text-walnut text-pretty">
          Choose a favourite photograph and write a birthday wish. Once pinned, it joins the celebration above.
        </p>
      </div>

      <PolaroidUpload
        accessStatus={accessStatus}
        isHost={isHost}
        onOpenAccessDialog={onOpenAccessDialog}
        onSignOut={onSignOut}
        onSubmitMemory={onSubmitMemory}
      />
    </section>
  )
}
