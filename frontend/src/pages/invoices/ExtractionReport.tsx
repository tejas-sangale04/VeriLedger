import { Check, ChevronDown } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { ExtractionAttempt } from '@/lib/types'

const labels: Record<string, string> = {
  document: 'Document', supplier_name: 'Supplier', supplier_gstin: 'Supplier GSTIN',
  invoice_no: 'Invoice number', invoice_date: 'Invoice date', po_number: 'PO number',
  line_items: 'Line items', gst: 'GST', totals: 'Totals',
}

const outcome = {
  passed: 'Checks passed', fallback: 'Sent to Veriagent',
  retry: 'Retry requested', review: 'Manual review',
}

function validationReason(reason: string) {
  if (reason.startsWith('Recognition score ')) return 'The field could not be read reliably.'
  if (reason.startsWith('Weakest OCR reading ')) return 'OCR could not reliably read part of the document.'
  if (/^Below the [\d.]+% minimum\.$/.test(reason)) return 'The field needs manual verification.'
  return reason.replace(/^Gemini /, 'Veriagent ')
}

export function ExtractionReport({ attempts }: { attempts?: ExtractionAttempt[] }) {
  if (!attempts?.length) return null
  const gemini = attempts.findIndex(a => a.provider === 'Gemini')
  const last = attempts[attempts.length - 1]
  const route = gemini < 0 ? 'Veriagent was not called.'
    : gemini === 0 ? 'Veriagent was the primary reader.' : 'Veriagent was called after local checks failed.'

  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="pb-4">
        <CardTitle className="text-base">Extraction report</CardTitle>
        <p className="text-sm text-muted-foreground">{route}</p>
      </CardHeader>
      <CardContent className="divide-y border-t px-0 text-sm">
        {attempts.map((a, index) => {
          const passed = a.outcome === 'passed'
          const fields = [...new Set([...Object.keys(a.problems), ...Object.keys(a.scores)])]
          const status = a.outcome === 'retry' && a.provider !== 'Gemini' ? outcome.fallback : outcome[a.outcome]
          return (
            <details key={index} open={!passed || attempts.length === 1}
              className="group">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-(--card-space) py-3 hover:bg-canvas">
                <span className="mr-auto font-medium">{index + 1}. {a.provider === 'Gemini' ? 'Veriagent' : a.provider}</span>
                <Badge variant={passed ? 'success' : 'warning'}>{status}</Badge>
                <ChevronDown className="size-4 group-open:rotate-180" />
              </summary>
              <dl className="mx-(--card-space) divide-y border-t pb-2">
                {fields.map(field => {
                  const problems = a.problems[field]
                  return (
                    <div key={field} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 py-2 text-[13px] wrap-anywhere">
                      <dt className={problems?.length ? 'font-medium' : 'text-secondary-foreground'}>
                        {labels[field] ?? field}
                      </dt>
                      <dd className={problems?.length ? 'text-xs font-medium text-warning' : 'flex items-center gap-1.5 text-xs text-muted-foreground'}>
                        {problems?.length ? 'Needs review' : <><Check className="size-3.5 text-success" />No issues flagged</>}
                      </dd>
                      {problems?.map(reason => (
                        <dd key={reason} className="col-span-2 mt-1 rounded bg-amber-50 px-2 py-1 text-xs leading-5 text-warning">
                          {validationReason(reason)}
                        </dd>
                      ))}
                    </div>
                  )
                })}
              </dl>
            </details>
          )
        })}
        <p className="px-(--card-space) py-3 text-xs leading-5 text-muted-foreground">
          {last.outcome === 'passed' ? 'Extraction checks passed. ' : ''}
          Supplier identity and purchase order matching are checked separately.
        </p>
      </CardContent>
    </Card>
  )
}

