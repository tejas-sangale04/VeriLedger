import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Search } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { useAuth } from '@/auth/AuthProvider'
import { LoadingState, ErrorState } from '@/components/States'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { apiFetch } from '@/lib/api'
import { industries, type Industry } from '@/lib/catalogue'
import { orderable, type useProducts, type Product } from '@/lib/products'

function ProductEditor({ product, industry, close }: {
  product?: Product; industry?: Industry; close: () => void
}) {
  const qc = useQueryClient()
  const [confirmed, setConfirmed] = useState(false)
  const save = useMutation({
    mutationFn: (body: object) => apiFetch<Product>(product ? '/products/' + product.code : '/products', {
      method: product ? 'PUT' : 'POST', body: JSON.stringify(body),
    }),
    onSuccess: saved => {
      qc.invalidateQueries({ queryKey: ['products'] })
      toast.success(saved.name + (saved.verified ? ' verified and saved' : ' saved as unverified'))
      close()
    },
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    save.mutate({
      ...Object.fromEntries(values),
      industry,
      revision: product?.revision,
      tax_rate: values.get('tax_rate') || null,
      source: String(values.get('source')).trim() || null,
      verified: confirmed,
    })
  }
  return (
    <form className="grid grid-cols-1 gap-4 rounded-md border bg-canvas p-4 text-sm" onSubmit={submit}>
      <h3 className="font-semibold">{product ? 'Edit ' + product.name : 'Add product'}</h3>
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        onChange={() => setConfirmed(false)}>
        <label className="grid min-w-0 gap-2 font-medium">Product name
          <Input required name="name" maxLength={200} defaultValue={product?.name} />
        </label>
        <label className="grid min-w-0 gap-2 font-medium">HSN code
          <Input name="hsn" required inputMode="numeric" pattern="[0-9]{4}([0-9]{2}){0,2}"
            title="Enter 4, 6 or 8 digits" placeholder="4, 6 or 8 digits" defaultValue={product?.hsn} />
        </label>
        <label className="grid min-w-0 gap-2 font-medium">Unit
          <Input required name="unit" maxLength={20} defaultValue={product?.unit} placeholder="Nos, kg, L" />
        </label>
        <label className="grid min-w-0 gap-2 font-medium">GST rate (%)
          <Input type="number" name="tax_rate" required={confirmed} min="0" max="28" step="0.01"
            placeholder="Unverified" defaultValue={product?.tax_rate ?? ''} />
        </label>
        <label className="grid min-w-0 gap-2 font-medium sm:col-span-2 xl:col-span-4">Verification source
          <Input name="source" required={confirmed} pattern=".*\S.*" maxLength={200}
            placeholder="Reference used by your finance team" defaultValue={product?.source ?? ''} />
        </label>
      </fieldset>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        I verified this product’s HSN and GST rate against the source above.
      </label>
      <p className="text-xs text-muted-foreground">Saving without verification removes this product from new PO selections. Existing orders keep their original terms.</p>
      {save.error && <p role="alert" className="text-destructive">{save.error.message}</p>}
      <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
        <Button disabled={save.isPending}>{confirmed ? 'Save verified product' : 'Save unverified'}</Button>
        <Button type="button" variant="outline" disabled={save.isPending} onClick={close}>Cancel</Button>
      </div>
    </form>
  )
}

export function ProductMaster({ industry, products }: {
  industry?: Industry
  products: ReturnType<typeof useProducts>
}) {
  const { role } = useAuth()
  const admin = role === 'admin'
  const qc = useQueryClient()
  const [editor, setEditor] = useState<Product | 'new' | null>(null)
  const [search, setSearch] = useState('')
  const status = useMutation({
    mutationFn: (p: Product) => apiFetch<Product>('/products/' + p.code + '/status', {
      method: 'PATCH', body: JSON.stringify({ active: !p.active, revision: p.revision }),
    }),
    onSuccess: p => {
      qc.invalidateQueries({ queryKey: ['products'] })
      toast.success(p.name + (p.active ? ' reactivated' : ' deactivated'))
    },
    onError: error => toast.error(error.message),
  })
  if (products.isPending) return <LoadingState />
  if (products.isError) return <ErrorState error={products.error} />
  const visible = products.data.filter(p => (industry === p.industry)
    && [p.name, p.hsn].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <section className="@container grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-base font-semibold">Saved products</h2>
        {admin && <Button disabled={!!editor} onClick={() => setEditor('new')}><Plus /> Add product</Button>}
      </div>
      {admin && editor && <ProductEditor product={editor === 'new' ? undefined : editor}
        industry={industry} close={() => setEditor(null)} />}
      <div className="relative max-w-sm">
        <Search aria-hidden className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
        <Input className="pl-9" type="search" aria-label="Find products" placeholder="Search by name or HSN"
          value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      {!visible.length && <p className="border-t pt-5 text-sm text-muted-foreground">No saved products in this view.</p>}
      <ul className="divide-y">
        {visible.map(p => (
          <li key={p.code} className="grid items-center gap-3 py-4 first:border-t last:pb-0 @4xl:grid-cols-[minmax(0,1fr)_8rem_10rem_16rem]">
            <div className="min-w-0 wrap-anywhere">
              <p className="font-medium">{p.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">{industries[p.industry]} · HSN {p.hsn}</p>
            </div>
            <dl className="flex gap-6 tabular-nums">
              <div><dt className="text-xs text-muted-foreground">Unit</dt><dd className="mt-1 wrap-anywhere">{p.unit}</dd></div>
              <div><dt className="text-xs text-muted-foreground">GST</dt><dd className="mt-1">{p.tax_rate === null ? 'Unset' : p.tax_rate + '%'}</dd></div>
            </dl>
            <div>
              <Badge variant={!p.active ? 'secondary' : p.verified ? 'success' : 'warning'}>
                {!p.active ? 'Inactive' : p.verified ? 'Admin verified' : 'Awaiting verification'}
              </Badge>
              {p.active && p.verified && p.verified_at && <p className="mt-1 text-xs text-muted-foreground">{new Date(p.verified_at).toLocaleDateString('en-IN')}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 @4xl:justify-end">
              {orderable(p) && <Button size="sm" variant="outline" asChild>
                <Link to={'/purchase-orders/new?code=' + encodeURIComponent(p.code)}>Create PO</Link>
              </Button>}
              {admin && <>
                <Button size="sm" variant="ghost" disabled={!!editor} onClick={() => setEditor(p)}>Edit</Button>
                <Button size="sm" variant="ghost" disabled={status.isPending || !!editor} onClick={() => {
                  if (!p.active || window.confirm('Deactivate ' + p.name + ' for new purchase orders?')) status.mutate(p)
                }}>{p.active ? 'Deactivate' : 'Reactivate'}</Button>
              </>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
