import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { Spinner } from '@/components/Loading'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { apiFetch } from '@/lib/api'

type Invitation = { id: string; email: string; role: 'staff' | 'manager'; expires_at: string }
const path = '/admin/invitations'
const key = ['team-invitations']

export function TeamInvitations() {
  const cache = useQueryClient()
  const pending = useQuery({ queryKey: key, queryFn: () => apiFetch<Invitation[]>(path), refetchInterval: 60000 })
  function refresh() {
    cache.invalidateQueries({ queryKey: key })
    cache.invalidateQueries({ queryKey: ['admin-users'] })
  }
  const invite = useMutation({
    mutationFn: (form: HTMLFormElement) => apiFetch<void>(path, {
      method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))),
    }),
    onSuccess: (_, form) => {
      form.reset()
      toast.success('Invitation emailed')
      refresh()
    },
    onError: (e) => toast.error(e.message),
  })
  const cancel = useMutation({
    mutationFn: (id: string) => apiFetch<void>(path + '/' + id, { method: 'DELETE' }),
    onSuccess: () => toast.success('Invitation revoked'),
    onError: (e) => toast.error(e.message),
    onSettled: refresh,
  })
  return (
    <section className="space-y-4 rounded-xl border bg-card p-5 text-sm">
      <div>
        <h2 className="text-base font-semibold">Invite an employee</h2>
        <p className="mt-1 text-muted-foreground">
          New users can join this company with an emailed code valid for 48 hours.
          Managers can also review invoices and access the ledger.
        </p>
      </div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => {
        e.preventDefault()
        invite.mutate(e.currentTarget)
      }}>
        <label className="grid min-w-0 flex-auto gap-1">Work email
          <Input type="email" name="email" required placeholder="employee@example.com" readOnly={invite.isPending} />
        </label>
        <label className="grid gap-1">Role
          <NativeSelect name="role" defaultValue="staff">
            <option value="staff">Staff</option>
            <option value="manager">Manager</option>
          </NativeSelect>
        </label>
        <Button disabled={invite.isPending}>{invite.isPending && <Spinner />}Send invitation</Button>
      </form>
      {pending.isPending && <div role="status"><Spinner /> Loading invitations</div>}
      {pending.error && <p role="alert">{pending.error.message}</p>}
      {!!pending.data?.length && <div className="divide-y border-t">
        <h3 className="py-3 font-medium">Pending invitations</h3>
        {pending.data.map(item => (
          <div key={item.id} className="flex flex-wrap items-center gap-3 py-2">
            <div className="mr-auto min-w-0">
              <p className="break-all">{item.email}</p>
              <p className="text-xs text-muted-foreground">{item.role} &middot; Expires {new Date(item.expires_at).toLocaleString()}</p>
            </div>
            <Button size="sm" variant="outline" disabled={cancel.isPending} onClick={() => cancel.mutate(item.id)}>
              {cancel.isPending && cancel.variables === item.id && <Spinner />}Revoke
            </Button>
          </div>
        ))}
      </div>}
    </section>
  )
}
