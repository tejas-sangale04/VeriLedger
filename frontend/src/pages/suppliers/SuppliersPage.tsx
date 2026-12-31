import { Spinner } from '@/components/Loading'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { useAuth } from '@/auth/AuthProvider'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { createSupplier, listSuppliers, updateSupplier } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { hasRole } from '@/lib/roles'
import type { Supplier } from '@/lib/types'

function AddSupplierForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [gstin, setGstin] = useState('')
  const mutation = useMutation({
    mutationFn: createSupplier,
    onSuccess: (s) => {
      toast.success(`Added ${s.name} (${s.supplier_id})`)
      qc.invalidateQueries({ queryKey: ['suppliers'] })
      onDone()
    },
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    mutation.mutate({ name, email, gstin: gstin || undefined })
  }

  return (
    <Card className="mb-5">
      <CardHeader>
        <CardTitle className="text-base">New supplier</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4 lg:grid-cols-3">
          <div className="grid gap-2">
            <Label htmlFor="s-name">Name</Label>
            <Input id="s-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="s-email">Accounts email</Label>
            <Input id="s-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="s-gstin">GSTIN (optional)</Label>
            <Input id="s-gstin" maxLength={15} placeholder="27ABCDE1234F1Z5" value={gstin} onChange={(e) => setGstin(e.target.value)} />
          </div>
          {mutation.isError && (
            <div className="lg:col-span-3">
              <ErrorState error={mutation.error} />
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2 border-t pt-4 lg:col-span-3">
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? <><Spinner /> Saving…</> : 'Add supplier'}
            </Button>
            <Button type="button" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function EditSupplierForm({ supplier, onDone }: { supplier: Supplier; onDone: () => void }) {
  const qc = useQueryClient()
  const [email, setEmail] = useState(supplier.email)
  const [gstin, setGstin] = useState(supplier.gstin ?? '')
  const mutation = useMutation({
    mutationFn: () => updateSupplier(supplier.supplier_id, { email, gstin: gstin.trim() || null }),
    onSuccess: (s) => {
      toast.success(`Saved ${s.name}`)
      qc.invalidateQueries({ queryKey: ['suppliers'] })
      onDone()
    },
  })

  return (
    <Card className="mb-5">
      <CardHeader>
        <CardTitle className="text-base">
          Edit {supplier.name} ({supplier.supplier_id})
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            mutation.mutate()
          }}
          className="grid gap-4 sm:grid-cols-2"
        >
          <div className="grid gap-2">
            <Label htmlFor="e-email">Accounts email</Label>
            <Input id="e-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="e-gstin">GSTIN (optional)</Label>
            <Input id="e-gstin" maxLength={15} placeholder="27ABCDE1234F1Z5" value={gstin} onChange={(e) => setGstin(e.target.value)} />
          </div>
          {mutation.isError && (
            <div className="sm:col-span-2">
              <ErrorState error={mutation.error} />
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2 border-t pt-4 sm:col-span-2">
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? <><Spinner /> Saving…</> : 'Save changes'}
            </Button>
            <Button type="button" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

export function SuppliersPage() {
  const { role } = useAuth()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Supplier | null>(null)
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers() })
  const isAdmin = hasRole(role, 'staff')

  return (
    <>
      <PageHeader
        title="Suppliers"
        description={isAdmin ? 'Manage supplier contacts and GST registration details.' : 'Manage supplier contacts and GST registration details. Only admins can add suppliers.'}
        actions={
          isAdmin &&
          !adding && (
            <Button onClick={() => setAdding(true)}>
              <Plus /> Add supplier
            </Button>
          )
        }
      />
      {adding && <AddSupplierForm onDone={() => setAdding(false)} />}
      {editing && <EditSupplierForm key={editing.supplier_id} supplier={editing} onDone={() => setEditing(null)} />}
      <Card className="@container overflow-hidden py-0">
        <CardContent className="px-0">
          {suppliers.isPending && <LoadingState />}
          {suppliers.isError && <ErrorState error={suppliers.error} />}
          {suppliers.data?.items.length === 0 && <EmptyState title="No suppliers yet" />}
          {!!suppliers.data?.items.length && (
            <Table className="@max-2xl:block">
              <TableHeader className="@max-2xl:sr-only">
                <TableRow>
                  <TableHead className="pl-5">Supplier</TableHead>
                  <TableHead>Accounts email</TableHead>
                  <TableHead>GSTIN</TableHead>
                  <TableHead>Added</TableHead>
                  {isAdmin && <TableHead className="w-14"><span className="sr-only">Actions</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody className="@max-2xl:block">
                {suppliers.data.items.map((s) => (
                  <TableRow key={s.supplier_id} className="@max-2xl:grid @max-2xl:grid-cols-[minmax(0,1fr)_auto] @max-2xl:gap-y-1 @max-2xl:p-4 @max-2xl:[&>td]:p-0">
                    <TableCell className="min-w-0 pl-5 @2xl:min-w-40 wrap-anywhere whitespace-normal">
                      <p className="font-medium">{s.name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{s.supplier_id}</p>
                    </TableCell>
                    <TableCell className="col-span-2 min-w-0 wrap-anywhere whitespace-normal @2xl:min-w-40">{s.email}</TableCell>
                    <TableCell className="col-span-2 font-mono text-[13px] text-secondary-foreground"><span className="font-sans text-xs text-muted-foreground @2xl:hidden">GSTIN </span>{s.gstin ?? '—'}</TableCell>
                    <TableCell className="col-span-2 text-muted-foreground @max-2xl:text-xs"><span className="@2xl:hidden">Added </span>{formatDate(s.created_at)}</TableCell>
                    {isAdmin && (
                      <TableCell className="col-start-2 row-start-1">
                        <Button variant="ghost" size="icon" aria-label={`Edit ${s.name}`} onClick={() => { setAdding(false); setEditing(s) }}>
                          <Pencil />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  )
}
