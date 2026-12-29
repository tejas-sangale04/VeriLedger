import { BrandMark } from '@/components/BrandMark'
import { cn } from '@/lib/utils'

export function Spinner({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn(
      'inline-block size-4 shrink-0 rounded-full border-2 border-[#78cde2] border-t-[#113c48] motion-safe:animate-spin',
      className,
    )} />
  )
}

export function LoadingPanel({ label }: { label: string }) {
  return (
    <div role="status" className="flex flex-col items-center gap-5 px-6 py-12 text-center">
      <div className="flex items-center gap-3 text-3xl font-semibold tracking-tight text-[#113c48]">
        <BrandMark className="size-12" />
        VeriLedger
      </div>
      <div className="flex items-center gap-2.5 text-sm text-[#47636c]">
        <Spinner />
        {label}
      </div>
    </div>
  )
}

export function LoadingScreen() {
  return (
    <main className="grid min-h-dvh place-items-center bg-gradient-to-b from-white to-[#e4eeed]">
      <LoadingPanel label="Checking your session&hellip;" />
    </main>
  )
}
