import { Link } from 'react-router-dom'
import { BrandMark } from '@/components/BrandMark'

export const policyVersion = 'beta-v1'

export function BetaNotice() {
  return (
    <aside className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-[#e4eeed] px-4 py-3 text-sm text-[#103e48]">
      <strong>Public beta</strong>
      <span>Use sample invoices. Check extracted details and amounts before approving payments.</span>
      <Link className="underline underline-offset-2" to="/privacy">Privacy policy</Link>
      <Link className="underline underline-offset-2" to="/terms">Terms of use</Link>
    </aside>
  )
}

const privacy = [
  ['What we collect', 'When you sign up, we collect your name, email, company, industry, role and policy acknowledgement. Firebase Authentication manages your sign-in credentials. We store your account ID, verification status, invitations and usage limits to run the service.'],
  ['Business information', 'We process the files you upload and the records you enter, including supplier contacts, GSTINs, addresses, purchase orders, receipts, invoice lines, tax amounts, approvals and messages. We use this information to check invoices against orders and deliveries, maintain an audit trail and prepare supplier communications.'],
  ['Document processing and AI', 'Depending on configuration, Docling and RapidOCR read files on the application server. Veriagent uses Google Gemini through Vertex AI. The original invoice may be sent to Google for primary or fallback extraction. Invoice details, order information and matching results may also be sent for order lookup, explanations and email drafts. Use sample files and remove unnecessary personal or banking details.'],
  ['Who can see your data', 'Your workspace uses company membership and roles to restrict access to business records. The platform operator can view verified email addresses, account limits, aggregate usage and deletion requests. Google Cloud hosts the service and stores records and files. Our email provider processes verification messages, invitations and supplier emails. Sending an order shares its PDF and buyer contact details with the selected supplier.'],
  ['Abuse prevention', 'Cloudflare Turnstile uses browser and network signals to check signup and password-reset requests. We use IP addresses for rate limiting, store hashed identifiers and counters, and record operational events to diagnose failures.'],
  ['Retention and removal', 'Beta records have no fixed automatic deletion date. Account and business data remain stored until removed. Shared orders, ledger entries, audit records, usage limits and backups may remain after account removal. We cannot recall copies already delivered by email.'],
  ['Your choices', 'You can stop uploading files at any time. Ask your company administrator to correct workspace details. The platform operator reviews account removal requests manually.'],
]

const terms = [
  ['Using the beta', 'VeriLedger helps teams compare invoices, orders and deliveries. Use the service only if you are authorised to act for your company and share the records you submit. Keep account details accurate and never share passwords or verification codes.'],
  ['Check every decision', 'OCR, AI and matching rules can miss errors, misread amounts or select the wrong order. Verify supplier identity, prices, tax rates, receipt quantities and payment details against original records. Your organisation remains responsible for approvals, tax reporting and payments. A ledger entry does not confirm a bank transfer.'],
  ['Your documents and messages', 'You retain your rights in submitted content and allow VeriLedger and its providers to process it to deliver the service. Check recipients, attachments and draft messages before sending. Use sample data during the beta and keep independent copies of important records.'],
  ['Fair use', 'Do not send unsolicited messages, upload harmful files, access records belonging to another company, evade usage limits or create extra accounts to bypass restrictions. Access may be restricted to protect the platform or investigate misuse.'],
  ['Limits and availability', 'The default allowance is two accepted uploads per account. Deleting files does not restore it. Manual reprocessing is limited to two attempts per invoice. Supplier email attempts are limited to five per user per day. Platform-wide allowances also apply. Features, limits and availability may change during testing.'],
  ['Leaving the service', 'You can stop using VeriLedger at any time. Shared records may need to remain with the company. Review the privacy policy for processing, retention and removal details.'],
]

export function PolicyPage({ kind }: { kind: 'privacy' | 'terms' }) {
  const isPrivacy = kind === 'privacy'
  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <Link to="/" className="inline-flex items-center gap-2 font-semibold"><BrandMark /> VeriLedger</Link>
      <article className="my-8 space-y-7">
        <header className="rounded-xl bg-[#e4eeed] p-6 text-[#103e48]">
          <p className="text-sm">Public beta / {policyVersion}</p>
          <h1 className="mt-2 text-3xl font-semibold">{isPrivacy ? 'Privacy policy' : 'Terms of use'}</h1>
        </header>
        {(isPrivacy ? privacy : terms).map(([title, body]) => (
          <section key={title}>
            <h2 className="mb-2 text-lg font-semibold">{title}</h2>
            <p className="leading-7 text-muted-foreground">{body}</p>
          </section>
        ))}
      </article>
      <nav className="flex flex-wrap gap-5 border-t pt-5 text-sm underline">
        <Link to="/">Home</Link>
        <Link to={isPrivacy ? '/terms' : '/privacy'}>{isPrivacy ? 'Terms of use' : 'Privacy policy'}</Link>
      </nav>
    </main>
  )
}
