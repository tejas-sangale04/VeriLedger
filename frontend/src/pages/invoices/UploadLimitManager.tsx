import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import { Spinner } from '@/components/Loading'
import { ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { apiFetch } from '@/lib/api'

type Usage = { used: number; limit: number }

export function UploadLimitManager() {
  const qc = useQueryClient()
  const registrations = useQuery({
    queryKey: ['analytics', 'registrations'],
    queryFn: () => apiFetch<{ registered_emails: number; emails: string[]; companies: number }>('/analytics/registrations'),
    staleTime: 60000,
    gcTime: 0,
    retry: false,
  })
  const [email, setEmail] = useState('')
  const lookup = useMutation({
    mutationFn: (email: string) => apiFetch<Usage>('/upload-limits/lookup', {
      method: 'POST', body: JSON.stringify({ email }),
    }),
  })
  const increase = useMutation({
    mutationFn: (body: { email: string; limit: number }) =>
      apiFetch<Usage>('/upload-limits', { method: 'PUT', body: JSON.stringify(body) }),
    onSuccess: (data, target) => {
      toast.success('Upload limit raised to ' + data.limit + ' for ' + target.email)
      lookup.reset()
      setEmail('')
      qc.invalidateQueries({ queryKey: ['me', 'upload-quota'] })
    },
  })
  const busy = lookup.isPending || increase.isPending
  const current = lookup.data
  return (
    <Card>
      <CardContent className="grid gap-4">
        <section className="flex items-center justify-between gap-3 border-b pb-4">
          <div>
            <h2 className="text-sm font-medium">Registered emails</h2>
            <div aria-live="polite" className="text-3xl font-semibold tabular-nums">
              {registrations.data?.registered_emails.toLocaleString()}
            </div>
            <p className="text-sm text-muted-foreground">Unique verified emails across {registrations.data?.companies ?? 0} companies</p>
            {registrations.isError && <p role="alert" className="text-sm text-destructive">Could not refresh registrations.</p>}
          </div>
          <Button variant="outline" size="sm" disabled={registrations.isFetching} onClick={() => registrations.refetch()}>
            {registrations.isFetching && <Spinner />}Refresh
          </Button>
        </section>
        {!!registrations.data?.emails?.length && (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">View email addresses</summary>
            <ul className="mt-2 max-h-64 divide-y overflow-y-auto rounded-md border">
              {registrations.data.emails.map(address => (
                <li key={address} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="break-all">{address}</span>
                  <Button size="sm" variant="outline" disabled={busy} aria-label={'Check limit for ' + address}
                    onClick={() => {
                      setEmail(address)
                      increase.reset()
                      lookup.mutate(address)
                    }}>
                    Check limit
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        )}
        <h2 className="font-semibold">Manage upload limits</h2>
        <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
          event.preventDefault()
          increase.reset()
          lookup.mutate(email.trim())
        }}>
          <label className="grid flex-1 gap-2 text-sm">Account email
            <Input type="email" required value={email} disabled={busy} onChange={(event) => {
              setEmail(event.target.value)
              lookup.reset()
              increase.reset()
            }} />
          </label>
          <Button type="submit" variant="outline" disabled={busy}>{lookup.isPending && <Spinner />}Look up account</Button>
        </form>
        {lookup.isError && <ErrorState error={lookup.error} />}
        {current && lookup.variables && (
          <form className="grid gap-3 text-sm" onSubmit={(event) => {
            event.preventDefault()
            const limit = Number(new FormData(event.currentTarget).get('limit'))
            if (lookup.variables) increase.mutate({ email: lookup.variables, limit })
          }}>
            <p>{lookup.variables} has used {current.used} of {current.limit} uploads.</p>
            {current.limit < 1000000 ? (
              <div className="flex flex-wrap items-end gap-3">
                <label className="grid gap-2">New total upload limit
                  <Input name="limit" type="number" required min={current.limit + 1} max={1000000} disabled={busy} />
                </label>
                <Button type="submit" disabled={busy}>{increase.isPending && <Spinner />}Increase limit</Button>
              </div>
            ) : <p>Maximum limit reached.</p>}
            {increase.isError && <ErrorState error={increase.error} />}
          </form>
        )}
      </CardContent>
    </Card>
  )
}
