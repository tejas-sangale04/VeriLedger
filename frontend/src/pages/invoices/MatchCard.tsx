import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { Fragment } from 'react'
import { Link } from 'react-router-dom'

import { EmptyState } from '@/components/States'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatPaise, formatQty } from '@/lib/format'
import type { Invoice, MatchIssueKind } from '@/lib/types'
import { cn } from '@/lib/utils'

// Red only for what blocks payment outright; everything else is amber (needs attention).
const PROBLEM: MatchIssueKind[] = ['duplicate']

function Amount({ label, paise, difference }: { label: string; paise: number; difference?: boolean }) {
  const excess = difference && paise > 0
  return (
    <div className="flex flex-wrap items-center justify-between gap-1 bg-canvas px-4 py-3 @xl:block">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('text-base font-semibold @xl:mt-1', excess && 'text-destructive')}>
        {excess && '+'}{formatPaise(paise)}
      </dd>
    </div>
  )
}

/** The 3-way match: each billed line against its PO line and what was received. */
export function MatchCard({ inv }: { inv: Invoice }) {
  const match = inv.match_result
  const generalIssues = match?.issues.filter((i) => i.line === null) ?? []
  const total = inv.extracted?.total_paise

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          3-way match
          {match?.matched_po && (
            <>
              {' '}
              against{' '}
              <Link to={`/purchase-orders/${match.matched_po}`} className="text-brand underline-offset-4 hover:underline">
                {match.matched_po}
              </Link>
            </>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="@container grid grid-cols-1 gap-4 text-sm">
        {!match && <EmptyState title="Not matched yet" />}

        {inv.resolution?.proposed_po && (
          <div className="grid gap-1 rounded-md border bg-muted/40 p-3">
            <p className="font-medium">
              {inv.resolution.verified
                ? `No PO number on the invoice. The agent found ${inv.resolution.proposed_po} and the checks confirmed it fits.`
                : `No PO number on the invoice. The agent suggested ${inv.resolution.proposed_po}, but the checks didn't confirm it.`}
            </p>
            {inv.resolution.reasoning && <p className="text-muted-foreground">{inv.resolution.reasoning}</p>}
          </div>
        )}

        {generalIssues.length > 0 && (
          <ul className="grid gap-2">
            {generalIssues.map((issue) => (
              <li
                key={issue.message}
                className={cn(
                  'flex items-start gap-2 rounded-md border p-3',
                  PROBLEM.includes(issue.kind)
                    ? 'border-destructive/30 bg-destructive/5 text-destructive'
                    : 'border-amber-200 bg-amber-50 text-warning',
                )}
              >
                <AlertTriangle
                  className={cn('mt-0.5 size-4 shrink-0', !PROBLEM.includes(issue.kind) && 'text-amber-700')}
                />
                {issue.message}
              </li>
            ))}
          </ul>
        )}

        {match && match.per_line.length > 0 && (
          <>
            <dl className="grid gap-px overflow-hidden rounded-md border bg-border tabular-nums @xl:grid-flow-col @xl:auto-cols-fr">
              {total != null && <Amount label="Invoice total" paise={total} />}
              <Amount label="Correct amount (with GST)" paise={match.correct_amount_paise} />
              <Amount label="Difference" paise={match.difference_paise} difference />
            </dl>
            <Table className="border-y">
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">Billed</TableHead>
                  <TableHead className="text-right">Can bill</TableHead>
                  <TableHead className="text-right">Unit price / PO</TableHead>
                  <TableHead className="text-right">GST / PO</TableHead>
                  <TableHead className="text-right">Payable</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {match.per_line.map((l) => (
                  <Fragment key={l.line}>
                    <TableRow className={cn(l.issue && 'border-b-0 bg-amber-50 hover:bg-amber-50')}>
                      <TableCell className="min-w-36 wrap-anywhere whitespace-normal">
                        <span className="font-medium">{l.name}</span>
                        {l.po_item_name && l.po_item_name !== l.name && (
                          <p className="text-xs text-muted-foreground">PO: {l.po_item_name}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatQty(l.billed_qty)} {l.unit}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {l.po_line_id ? (
                          <>
                            {formatQty(l.available_qty)}
                            <p className="text-xs text-muted-foreground">received {formatQty(l.received_qty)}</p>
                            {Number(l.already_billed_qty) > 0 && (
                              <p className="text-xs text-muted-foreground">billed {formatQty(l.already_billed_qty)}</p>
                            )}
                          </>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatPaise(l.billed_unit_price_paise)}
                        {l.po_unit_price_paise !== null && (
                          <p className="text-xs text-muted-foreground">{formatPaise(l.po_unit_price_paise)}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatQty(l.billed_tax_rate)}%
                        {l.po_tax_rate !== null && (
                          <p className="text-xs text-muted-foreground">{formatQty(l.po_tax_rate)}%</p>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{formatPaise(l.correct_amount_paise)}</TableCell>
                    </TableRow>
                    {l.issue && (
                      <TableRow className="bg-amber-50 hover:bg-amber-50">
                        <TableCell colSpan={6} className="pt-0 whitespace-normal text-[13px] leading-5 text-warning">
                          <span className="sticky left-3 flex max-w-[calc(100cqw-1.5rem)] items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{l.issue}</span>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
            <p className="px-2 text-xs text-muted-foreground">
              “Can bill” is the quantity received minus quantities already billed. The second price and GST rate come from the PO. Payable excludes GST and is capped at the PO price.
            </p>
            {match.issues.length === 0 && (
              <p className="flex items-center gap-2 px-2 text-green-700">
                <CheckCircle2 className="size-4" /> Quantities, prices and GST all match.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
