import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Spinner } from '@/components/Loading'
import { ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { apiFetch } from '@/lib/api'

type Ticket = {
  request_id: string
  requested_at: string
  status: 'pending' | 'reviewing' | 'closed' | 'withdrawn'
  note: string
  scope: 'account' | 'account_and_uploads'
}
type Entry = Ticket & { uid: string; email: string }
const queue = '/platform/deletion-requests'
const labels = { pending: 'Pending review', reviewing: 'Under review', closed: 'Closed', withdrawn: 'Withdrawn' }

function Summary({ row }: { row: Ticket }) {
  return (
    <div className="grid gap-1 text-sm">
      <strong>{labels[row.status]}</strong>
      <span>{row.scope === 'account' ? 'Account only' : 'Account and uploaded documents'} / {new Date(row.requested_at).toLocaleDateString()}</span>
      {row.note && <p className="whitespace-pre-wrap break-words">{row.note}</p>}
    </div>
  )
}

export function DeletionQueue() {
  const qc = useQueryClient()
  const list = useQuery({
    queryKey: [queue], queryFn: () => apiFetch<Entry[]>(queue),
    retry: false, gcTime: 0, refetchInterval: 60000,
  })
  const update = useMutation({
    mutationFn: ({ row, note }: { row: Entry; note: string }) => apiFetch(queue + '/' + encodeURIComponent(row.uid), {
      method: 'PUT', body: JSON.stringify({
        request_id: row.request_id, status: row.status === 'pending' ? 'reviewing' : 'closed', note,
      }),
    }),
    onSettled: () => qc.invalidateQueries({ queryKey: [queue] }),
  })
  return (
    <Card>
      <CardContent className="grid gap-4">
        <h2 className="font-semibold">Account deletion requests</h2>
        <p className="text-sm text-muted-foreground">Verify ownership and review shared records before acting. Closing a request records the result only. Account and file removal are manual.</p>
        {list.isPending && <Spinner />}
        {list.isError && <ErrorState error={list.error} />}
        {update.isError && <ErrorState error={update.error} />}
        {list.data?.length === 0 && <p className="text-sm">No open requests.</p>}
        {list.data?.map(row => (
          <form key={row.request_id} className="grid gap-3 border-t pt-4" onSubmit={event => {
            event.preventDefault()
            const note = String(new FormData(event.currentTarget).get('note') ?? '').trim()
            if (window.confirm(row.status === 'pending' ? 'Start review? The user can no longer withdraw.' : 'Close this request and share the outcome?')) update.mutate({ row, note })
          }}>
            <strong className="break-all">{row.email}</strong>
            <span className="break-all text-xs text-muted-foreground">Firebase UID {row.uid}</span>
            <Summary row={row} />
            {row.status === 'reviewing' && <label className="grid gap-2 text-sm">Outcome visible to the requester
              <Textarea name="note" required maxLength={400} />
            </label>}
            <Button variant="outline" disabled={update.isPending}>
              {update.isPending && <Spinner />}{row.status === 'pending' ? 'Start review' : 'Close request'}
            </Button>
          </form>
        ))}
      </CardContent>
    </Card>
  )
}
