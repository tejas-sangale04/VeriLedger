import { cn } from '@/lib/utils'

export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn('flex size-9 shrink-0 items-center justify-center', className)} aria-hidden>
      <img src="/veriledger.svg" alt="" className="size-full object-contain" />
    </span>
  )
}
