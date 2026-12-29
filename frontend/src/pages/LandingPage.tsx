import { ArrowRight, CheckCircle2, FileCheck2, ScanLine, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { BrandMark } from '@/components/BrandMark'
import './landing.css'

function Preview() {
  return (
    <div className="vl-preview" role="img" aria-label="Example invoice for ₹12,600 matched with a purchase order and delivery">
      <div className="vl-screen" aria-hidden="true">
        <aside><BrandMark className="rounded-sm bg-white" />VeriLedger<br/><br/>Overview<strong>Invoices</strong>Purchase orders<br/>Deliveries<br/>Suppliers<br/>Approvals<br/>Ledger</aside>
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
        <div className="flex items-center gap-2 text-xl font-bold tracking-tight"><BrandMark/>VeriLedger</div>
        <Link to="/login" className="font-semibold hover:underline">Sign in</Link>
      </header>
      <main>
        <section>
          <div className="vl-tag" aria-label="Invoice automation"><i/>𝖨𝗇𝗏𝗈𝗂𝖼𝖾 𝖺𝗎𝗍𝗈𝗆𝖺𝗍𝗂𝗈𝗇</div>
          <h1><span>Invoice checks</span><br/>made simple.</h1>
          <p>
            <span className="sr-only">VeriLedger reads supplier invoices and checks them against purchase orders and deliveries. Approve matching invoices automatically and send discrepancies to a manager for review.</span>
            <span aria-hidden="true" style={{ fontFamily: '"Cambria Math", "STIX Two Math", math' }}>𝖵𝖾𝗋𝗂𝖫𝖾𝖽𝗀𝖾𝗋 𝗋𝖾𝖺𝖽𝗌 𝗌𝗎𝗉𝗉𝗅𝗂𝖾𝗋 𝗂𝗇𝗏𝗈𝗂𝖼𝖾𝗌 𝖺𝗇𝖽 𝖼𝗁𝖾𝖼𝗄𝗌 𝗍𝗁𝖾𝗆 𝖺𝗀𝖺𝗂𝗇𝗌𝗍 𝗉𝗎𝗋𝖼𝗁𝖺𝗌𝖾 𝗈𝗋𝖽𝖾𝗋𝗌 𝖺𝗇𝖽 𝖽𝖾𝗅𝗂𝗏𝖾𝗋𝗂𝖾𝗌. 𝖠𝗉𝗉𝗋𝗈𝗏𝖾 𝗆𝖺𝗍𝖼𝗁𝗂𝗇𝗀 𝗂𝗇𝗏𝗈𝗂𝖼𝖾𝗌 𝖺𝗎𝗍𝗈𝗆𝖺𝗍𝗂𝖼𝖺𝗅𝗅𝗒 𝖺𝗇𝖽 𝗌𝖾𝗇𝖽 𝖽𝗂𝗌𝖼𝗋𝖾𝗉𝖺𝗇𝖼𝗂𝖾𝗌 𝗍𝗈 𝖺 𝗆𝖺𝗇𝖺𝗀𝖾𝗋 𝖿𝗈𝗋 𝗋𝖾𝗏𝗂𝖾𝗐.</span>
          </p>
          <ul>{['GST checks', 'Duplicate detection', 'Audit trail'].map(item => <li key={item}><CheckCircle2 size={16}/>{item}</li>)}</ul>
          <Link className="vl-start" to="/signup">Get started <ArrowRight size={19}/></Link>
        </section>
        <Preview/>
      </main>
      <footer className="mx-auto flex w-[89%] max-w-[1380px] flex-wrap gap-4 border-t py-5 text-sm">
        <strong>Public beta</strong>
        <span>Try VeriLedger with sample invoices.</span>
        <Link className="underline" to="/privacy">Privacy policy</Link>
        <Link className="underline" to="/terms">Terms of use</Link>
      </footer>
    </div>
  )
}
