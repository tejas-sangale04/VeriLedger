import { Check, ClipboardList, PackageCheck, ReceiptText, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BrandMark } from '@/components/BrandMark'
import { cn } from '@/lib/utils'

const documents = [
  { label: 'Purchase order', reference: 'PO-015', icon: ClipboardList, paper: 'bg-[#c7e0dd]' },
  { label: 'Delivery receipt', reference: 'GR-042', icon: PackageCheck, paper: 'bg-[#e3f1ef]' },
  { label: 'Supplier invoice', reference: 'INV-0187', icon: ReceiptText, paper: 'bg-white' },
] satisfies { label: string; reference: string; icon: LucideIcon; paper: string }[]

// Static sample. The text below explains the workflow independently of the illustration.
function MatchingIllustration() {
  return (
    <div aria-hidden="true" className="grid grid-cols-[6%_6%_1fr_6%_6%] grid-rows-[3.5rem_3.5rem_auto] text-[#10343d] tabular-nums">
      {documents.map(({ label, reference, icon: Icon, paper }, index) => (
        <div key={label} style={{ gridColumn: `${index + 1} / span 3`, gridRow: `${index + 1} / 4` }}
          className={cn('rounded-lg border border-[#113c48]/15 shadow-[0_2px_4px_#113c4808,0_12px_24px_-14px_#113c4830]', paper)}>
          <div className="flex h-14 items-center gap-2.5 px-4 xl:px-5">
            <Icon className="size-[18px] text-brand" strokeWidth={1.7} />
            <span className="font-semibold tracking-tight">{label}</span>
            <span className="ml-auto font-mono text-xs text-[#446368]">{reference}</span>
          </div>
          {index === 2 && <InvoiceExample />}
        </div>
      ))}
    </div>
  )
}

function InvoiceExample() {
  return (
    <div className="px-4 xl:px-5">
      <table className="w-full border-y text-right text-[13px]">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="pt-3 pb-1 text-left font-medium">Item</th>
            <th className="pt-3 pb-1 font-medium">Qty</th>
            <th className="pt-3 pb-1 font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr><td className="py-1.5 text-left">Ball bearings 6204</td><td>20</td><td>₹5,800.00</td></tr>
          <tr><td className="pt-1 pb-4 text-left">Hex nuts M10</td><td className="pt-1 pb-4">500</td><td className="pt-1 pb-4">₹2,500.00</td></tr>
        </tbody>
      </table>
      <div className="flex items-center justify-between gap-2 py-4">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
          <Check className="size-4" strokeWidth={2.25} />Matched
        </span>
        <span className="flex items-baseline gap-3 text-xs text-muted-foreground">
          Subtotal <strong className="text-base font-semibold tracking-tight text-foreground">₹8,300.00</strong>
        </span>
      </div>
    </div>
  )
}

export function AuthLayout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="grid min-h-svh grid-cols-1 bg-background lg:grid-cols-[minmax(36rem,1.15fr)_1fr]">
      <div className="flex min-w-0 flex-col justify-center px-5 py-8 sm:px-10">
        <div className={cn('mx-auto w-full wrap-anywhere', wide ? 'max-w-lg' : 'max-w-[24rem]')}>
          <Link to="/" className="mb-8 inline-flex items-center gap-2.5 text-xl font-semibold tracking-tight text-[#113c48]">
            <BrandMark className="size-8" />VeriLedger
          </Link>
          {children}
        </div>
      </div>
      <aside className="hidden bg-brand-soft text-[#113c48] lg:block">
        <div className="sticky top-0 flex min-h-svh items-center justify-center px-8 py-10 xl:px-12">
          <div className="w-full max-w-[27.25rem]">
            <MatchingIllustration />
            <h2 className="mt-10 text-[clamp(1.45rem,2vw,1.6875rem)] leading-tight font-semibold tracking-[-0.032em]">Three-way invoice matching</h2>
            <p className="mt-3 text-[15px] leading-6 text-[#355960]">
              VeriLedger checks what was billed against what you ordered and received. Matching invoices can be approved automatically. Managers review any differences.
            </p>
          </div>
        </div>
      </aside>
    </main>
  )
}

export function AuthHeading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
      <p className="mt-2 text-sm leading-5 text-muted-foreground">{children}</p>
    </header>
  )
}
