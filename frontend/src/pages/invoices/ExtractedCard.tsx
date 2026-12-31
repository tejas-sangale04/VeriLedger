import { AlertTriangle } from 'lucide-react'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, formatPaise, formatQty } from '@/lib/format'
import type { Invoice } from '@/lib/types'

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="min-w-0 wrap-anywhere">
      <dt className="text-xs text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 font-medium">{value || '—'}</dd>
    </div>
  )
}

/** What the Extraction Agent read, after code converted it, plus any checks that failed. */
export function ExtractedCard({ inv }: { inv: Invoice }) {
  const e = inv.extracted
  const money = (p: number | null | undefined) => (p == null ? null : formatPaise(p))

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Extracted details</CardTitle>
      </CardHeader>
      <CardContent className="@container grid grid-cols-1 gap-4 text-sm">
        {inv.validation_issues.length > 0 && (
          <div className="rounded-md border border-amber-200 bg-amber-50 text-warning p-3">
            <p className="mb-1 flex items-center gap-2 font-medium">
              <AlertTriangle className="size-4 text-amber-700" /> Checks that didn't pass
            </p>
            <ul className="list-disc pl-6">
              {inv.validation_issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        )}
        {!e && <p className="text-muted-foreground">{inv.extraction_report?.length ? 'No usable reading. See the extraction report.' : 'Not read yet.'}</p>}
        <dl className="grid grid-cols-1 gap-4 @sm:grid-cols-2">
          <Field label="File" value={`${inv.file_name} (${Math.ceil(inv.file_size / 1024)} KB)`} />
          <Field label="Supplier" value={e?.supplier_name} />
          <Field label="Invoice number" value={e?.invoice_no} />
          <Field label="Invoice date" value={e?.invoice_date && formatDate(e.invoice_date)} />
          <Field label="PO number" value={e?.po_number} />
          <Field label="Supplier GSTIN" value={e?.supplier_gstin} />
        </dl>

        {e && e.items.length > 0 && (
          <div className="min-w-0">
            <p className="mb-2 text-sm font-semibold">
              Line items
            </p>
            <Table className="border-y [&_td]:px-2 [&_th]:px-2">
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Unit price</TableHead>
                  <TableHead className="text-right">GST</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {e.items.map((item, i) => (
                  <TableRow key={i}>
                    <TableCell className="min-w-28 font-medium wrap-anywhere whitespace-normal">{item.name}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatQty(item.qty)} {item.unit}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatPaise(item.unit_price_paise)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(item.tax_rate)}%</TableCell>
                    <TableCell className="text-right tabular-nums">{money(item.amount_paise) ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {e && (
          <dl className="ml-auto grid w-full max-w-xs grid-cols-[auto_1fr] gap-y-1.5 tabular-nums [&>dd]:pl-4">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="text-right">{money(e.subtotal_paise) ?? '—'}</dd>
            {e.igst_paise > 0 ? (
              <>
                <dt className="text-muted-foreground">IGST</dt>
                <dd className="text-right">{formatPaise(e.igst_paise)}</dd>
              </>
            ) : (
              <>
                <dt className="text-muted-foreground">CGST</dt>
                <dd className="text-right">{formatPaise(e.cgst_paise)}</dd>
                <dt className="text-muted-foreground">SGST</dt>
                <dd className="text-right">{formatPaise(e.sgst_paise)}</dd>
              </>
            )}
            <dt className="border-t pt-2 font-semibold">Total</dt>
            <dd className="border-t pt-2 text-right font-semibold">{money(e.total_paise) ?? '—'}</dd>
          </dl>
        )}

        {inv.ai_usage && inv.ai_usage.calls > 0 && (
          <p className="text-xs text-muted-foreground">
            Extraction ·{' '}
            {(inv.ai_usage.input_tokens + inv.ai_usage.output_tokens).toLocaleString('en-IN')} tokens ·{' '}
            {(inv.ai_usage.latency_ms / 1000).toFixed(1)} s
          </p>
        )}
      </CardContent>
    </Card>
  )
}
