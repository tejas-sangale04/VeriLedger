import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'

import { PageHeader } from '@/components/PageHeader'
import { ErrorState, LoadingState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { apiFetch } from '@/lib/api'
import { DeletionQueue } from './AccountPrivacy'
import { UploadLimitManager } from './invoices/UploadLimitManager'

const categories = [
  ['registrations', 'New registrations'],
  ['uploads', 'Invoice uploads'],
  ['reprocessing', 'Manual reprocessing'],
  ['emails', 'Supplier email attempts'],
  ['ai', 'Veriagent requests'],
] as const

type Category = typeof categories[number][0]
type Controls = Record<Category, { limit: number; enabled: boolean }> & {
  revision: number
  budget_inr: number
}
type Snapshot = { date: string; controls: Controls; usage: Record<string, number> }

function rate(numerator: number, denominator: number) {
  return denominator ? Math.round(100 * numerator / denominator) + '%' : 'N/A'
}

export function PlatformPage() {
  const qc = useQueryClient()
  const dashboard = useQuery({
    queryKey: ['platform'],
    queryFn: () => apiFetch<Snapshot>('/platform'),
    retry: false,
    refetchInterval: query => query.state.error ? false : 30000,
    gcTime: 0,
  })
  const save = useMutation({
    mutationFn: (body: Controls) => apiFetch<Snapshot>('/platform', {
      method: 'PUT', body: JSON.stringify(body),
    }),
    onMutate: () => qc.cancelQueries({ queryKey: ['platform'] }),
    onSuccess: data => {
      qc.setQueryData(['platform'], data)
      toast.success('Platform controls updated')
    },
    onError: () => { void dashboard.refetch() },
  })
  if (dashboard.isPending) return <LoadingState />
  if (dashboard.isError) return <ErrorState error={dashboard.error} />
  const { date, controls, usage: u } = dashboard.data
  const metrics = [
    ['Estimated AI cost', 'INR ' + (u.cost_inr ?? 0).toFixed(3), 'Threshold INR ' + controls.budget_inr],
    ['Model tokens', ((u.input_tokens ?? 0) + (u.output_tokens ?? 0)).toLocaleString(),
      (u.input_tokens ?? 0) + ' input / ' + (u.output_tokens ?? 0) + ' output'],
    ['Docling checks passed', rate(u.docling_passed ?? 0, u.docling), (u.docling ?? 0) + ' Docling attempts'],
    ['Veriagent fallback', rate(u.fallback ?? 0, u.local), (u.local ?? 0) + ' local extraction runs'],
    ['Supplier emails sent', String(u.sent ?? 0), 'Accepted by the mail server'],
    ['Processing failures', String(u.failed ?? 0), 'After automatic retries'],
  ]
  return (
    <>
      <PageHeader title="Platform administration" description={'All companies / ' + date + ' / Resets at midnight IST'}
        actions={<Button variant="outline" disabled={dashboard.isFetching} onClick={() => dashboard.refetch()}>
          <RefreshCw className="size-4" /> Refresh usage
        </Button>} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {metrics.map(([name, value, detail]) => (
          <Card key={name}>
            <CardContent className="grid gap-1">
              <p className="text-sm text-muted-foreground">{name}</p>
              <strong className="text-2xl tabular-nums">{value}</strong>
              <p className="text-xs text-muted-foreground">{detail}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardContent className="grid gap-4">
          <div>
            <h2 className="font-semibold">Daily limits and emergency controls</h2>
            <p className="text-sm text-muted-foreground">Changes apply to all companies. Existing work can finish. Saving limits preserves today's usage.</p>
          </div>
          {save.isError && <ErrorState error={save.error} />}
          <form key={controls.revision} className="grid gap-4" onSubmit={event => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const next = { ...controls, budget_inr: Number(form.get('budget')) }
            for (const [key] of categories) next[key] = { ...controls[key], limit: Number(form.get(key)) }
            save.mutate(next)
          }}>
            {categories.map(([key, label]) => {
              const rule = controls[key]
              const used = u[key] ?? 0
              const action = rule.enabled ? 'Pause' : 'Resume'
              return (
                <div key={key} className="grid grid-cols-2 items-center gap-3 border-b pb-4 sm:grid-cols-[1fr_8rem_7rem]">
                  <div className="col-span-2 grid gap-1 sm:col-span-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {label}
                      {!rule.enabled && <span className="rounded bg-muted px-2 text-destructive">Paused</span>}
                    </div>
                    <div className="text-xs tabular-nums text-muted-foreground">
                      {used} of {rule.limit} used / {Math.max(0, rule.limit - used)} remaining
                    </div>
                    <progress aria-label={label} className="h-1.5 w-full max-w-md accent-brand" value={Math.min(used, rule.limit)} max={rule.limit} />
                  </div>
                  <Input type="number" required min={1} max={1000000} aria-label={label + ' daily limit'}
                    name={key} defaultValue={rule.limit} disabled={save.isPending} />
                  <Button type="button" variant={rule.enabled ? 'outline' : 'default'} disabled={save.isPending}
                    aria-label={action + ' ' + label}
                    onClick={() => {
                      if (window.confirm(action + ' ' + label.toLowerCase() + ' for all companies? Unsaved edits will be discarded.')) {
                        save.mutate({ ...controls, [key]: { ...rule, enabled: !rule.enabled } })
                      }
                    }}>{action}</Button>
                </div>
              )
            })}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <label className="grid gap-2 text-sm font-medium">Daily AI threshold (INR)
                <Input name="budget" type="number" min={1} max={1000000} required defaultValue={controls.budget_inr} disabled={save.isPending} />
              </label>
              <Button type="submit" disabled={save.isPending}>Save limits</Button>
            </div>
          </form>
          <p className="text-sm text-muted-foreground">New AI requests stop once recorded token costs reach the threshold. In-flight calls can exceed it. Local reading continues and unresolved extractions go to manual review.</p>
          {(u.ai ?? 0) > (u.metered ?? 0) && <p role="status" className="text-sm text-amber-700">Token data is pending or missing for {u.ai - (u.metered ?? 0)} requests. Estimated cost may be low.</p>}
        </CardContent>
      </Card>
      <DeletionQueue />
      <UploadLimitManager />
    </>
  )
}
