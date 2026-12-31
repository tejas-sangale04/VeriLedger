import { ArrowRight, CheckCircle2, FileCheck2, ScanLine, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { BrandMark } from '@/components/BrandMark'
import { Button } from '@/components/ui/button'
import './landing.css'

function Preview() {
  return (
    <div className="vl-preview" role="img" aria-label="Example invoice for ₹12,600 matched with a purchase order and delivery">
      <div className="vl-screen" aria-hidden="true">
        <aside><BrandMark className="rounded-sm bg-white" />VeriLedger<br/><br/>Dashboard<strong>Invoices</strong>Purchase orders<br/>Deliveries<br/>Suppliers<br/>Approvals<br/>Ledger</aside>
        <div className="vl-paper">
          <div className="flex justify-between items-center"><b>Tax invoice</b><strong>✓ Matched</strong></div>
          <div className="flex justify-between my-[3cqw]"><div>SUPPLIER<h4>Mehta Paper Co.</h4>Ahmedabad, Gujarat</div><div className="text-right">INV-0248<h4>PO-1042</h4>12 Mar 2026</div></div>
          <table>
            <thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead>
            <tbody>
              <tr><td>A4 paper</td><td>20</td><td>₹350</td><td>₹7,000</td></tr>
              <tr><td>Folders</td><td>50</td><td>₹100</td><td>₹5,000</td></tr>
            </tbody>
          </table>
          <div className="text-right mt-[2cqw] leading-loose">Subtotal　 ₹12,000<br/>GST　 ₹600<h4>Total　 ₹12,600</h4></div>
          <div className="vl-barcode" />
        </div>
      </div>
      <div className="vl-phone" aria-hidden="true">
        <FileCheck2/><b>Invoice matched</b>INV-0248<h4>₹12,600</h4>
        {['Purchase order','Goods receipt','Invoice total'].map(label => <span key={label}><CheckCircle2/>{label}</span>)}
      </div>
      <div className="vl-caption" aria-hidden="true"><ScanLine/> AI extraction</div>
      <div className="vl-caption vl-bottom" aria-hidden="true"><ShieldCheck/> Three-way match</div>
    </div>
  )
}

export function LandingPage() {
  return (
    <div className="vl-landing">
      <header>
        <div className="flex items-center gap-2 text-xl font-semibold tracking-tight"><BrandMark className="size-8" />VeriLedger</div>
        <Button asChild variant="outline"><Link to="/login">Sign in</Link></Button>
      </header>
      <main>
        <section>
          <div className="vl-tag"><i aria-hidden="true" />Accounts payable</div>
          <h1><span>Invoice checks</span><br/>made simple.</h1>
          <p>
            VeriLedger matches supplier invoices against purchase orders and goods receipts.
            Automatically approve eligible matches and send discrepancies to a manager for review.
          </p>
          <ul>{['GST checks', 'Duplicate detection', 'Audit trail'].map(item => <li key={item}><CheckCircle2 size={16}/>{item}</li>)}</ul>
          <Button asChild size="lg" className="h-11 gap-4 has-[>svg]:px-6">
            <Link to="/signup">Get started <ArrowRight aria-hidden="true" /></Link>
          </Button>
        </section>
        <Preview/>
      </main>
      <footer className="mx-auto flex w-[89%] max-w-[1280px] flex-wrap items-center gap-4 border-t py-5 text-[13px] text-muted-foreground">
        <strong className="text-brand">Public beta</strong>
        <span>Try VeriLedger with sample invoices.</span>
        <Link className="underline" to="/privacy">Privacy policy</Link>
        <Link className="underline" to="/terms">Terms of use</Link>
      </footer>
    </div>
  )
}
