import { Spinner } from '@/components/Loading'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { PageHeader } from '@/components/PageHeader'
import { ErrorState, LoadingState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { apiFetch, createPurchaseOrder, getPurchaseOrder, type POItemInput, listSuppliers, updatePurchaseOrder } from '@/lib/api'
import { orderable, useProducts, type Product } from '@/lib/products'
import { exampleProduct, type Industry } from '@/lib/catalogue'
import { formatPaise, lineAmounts, rupeesToPaise } from '@/lib/format'
import type { PurchaseOrder } from '@/lib/types'

const GST_RATES = ['0', '5', '12', '18', '28']

interface Line {
  product_code?: string
  product_revision?: number
  hsn?: string
  key: number
  name: string
  qty: string
  unit: string
  price: string // rupees, as typed
  tax_rate: string
}

let nextKey = 1
const blankLine = (): Line => ({ key: nextKey++, name: '', qty: '', unit: '', price: '', tax_rate: '' })

/** New PO, or (at /purchase-orders/:poNumber/edit) the lines of an existing one. */
export function CreatePurchaseOrderPage() {
  const { poNumber } = useParams()
  const products = useProducts()
  const [params] = useSearchParams()
  const preference = useQuery({
    queryKey: ['me', 'industry'],
    queryFn: () => apiFetch<{ industry: Industry } | null>('/me/industry'),
    enabled: !poNumber && params.has('product'),
  })
  const code = !poNumber && params.get('code')
  const existing = useQuery({ queryKey: ['purchase-order', poNumber], queryFn: () => getPurchaseOrder(poNumber!), enabled: !!poNumber })
  if (poNumber && existing.isPending) return <LoadingState />
  if (poNumber && existing.isError) return <ErrorState error={existing.error} />
  if (!poNumber && params.has('product') && preference.isPending) return <LoadingState />
  if (products.isPending) return <LoadingState />
  if (products.isError) return <ErrorState error={products.error} />
  const available = products.data.filter(orderable)
  const selected = available.find(p => p.code === code)
  if (code && !selected) return <ErrorState error={new Error('This product is unavailable. Choose an active, verified product.')} />
  return <PurchaseOrderForm key={poNumber || params.toString()} po={existing.data} products={available} selected={selected} industry={preference.data?.industry} />
}

function productFields(p: Product) {
  return { product_code: p.code, product_revision: p.revision, hsn: p.hsn,
    name: p.name, unit: p.unit, tax_rate: String(Number(p.tax_rate)) }
}

function PurchaseOrderForm({ po, products, selected, industry }: { industry?: Industry; po?: PurchaseOrder; products: Product[]; selected?: Product }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const starter = !po && exampleProduct(params.get('product'), industry)
  const qc = useQueryClient()
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers() })
  const [supplierId, setSupplierId] = useState(po?.supplier_id ?? '')
  const [poRef, setPoRef] = useState(po?.po_ref ?? '')
  const [lines, setLines] = useState<Line[]>(() =>
    po
      ? po.items.map((l) => ({ key: nextKey++, product_code: l.product_code ?? undefined, product_revision: l.product_revision ?? undefined, hsn: l.hsn ?? undefined, name: l.name, qty: l.qty, unit: l.unit, price: (l.unit_price_paise / 100).toFixed(2), tax_rate: String(Number(l.tax_rate)) }))
      : [selected ? { ...blankLine(), ...productFields(selected) } : starter ? { ...blankLine(), name: starter[0], unit: starter[1], tax_rate: '' } : blankLine()],
  )
  const [formError, setFormError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: (body: { supplier_id: string; po_ref?: string; items: POItemInput[] }) =>
      po ? updatePurchaseOrder(po.po_number, body.items, body.po_ref) : createPurchaseOrder(body),
    onSuccess: (saved) => {
      toast.success(`${saved.po_number} ${po ? 'updated' : 'created'}`)
      qc.invalidateQueries({ queryKey: ['purchase-orders'] })
      qc.invalidateQueries({ queryKey: ['purchase-order', saved.po_number] })
      navigate(`/purchase-orders/${saved.po_number}`)
    },
  })

  const update = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const computed = lines.map((l) => {
    const paise = rupeesToPaise(l.price)
    return paise === null || !l.tax_rate ? null : lineAmounts(l.qty, paise, l.tax_rate)
  })
  const subtotal = computed.reduce((s, c) => s + (c?.total ?? 0), 0)
  const tax = computed.reduce((s, c) => s + (c?.tax ?? 0), 0)

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    const items = []
    for (const [i, l] of lines.entries()) {
      if (!l.tax_rate) return setFormError('Select a verified GST rate for each product.')
      const price = rupeesToPaise(l.price)
      if (price === null) return setFormError(`Line ${i + 1}: enter the unit price in rupees, e.g. 60 or 60.50`)
      if (!computed[i] || Number(l.qty) <= 0) return setFormError(`Line ${i + 1}: enter a quantity above 0 (up to 3 decimals)`)
      items.push({ product_code: l.product_code, product_revision: l.product_revision, name: l.name, qty: l.qty.trim(), unit: l.unit, unit_price_paise: price, tax_rate: l.tax_rate })
    }
    mutation.mutate({ supplier_id: supplierId, po_ref: poRef.trim() || undefined, items })
  }

  return (
    <>
      <PageHeader
        title={po ? `Edit ${po.po_number}` : 'New purchase order'}
        description={po ? 'Change what is ordered. Not possible once an invoice has been posted against it.' : "Choose a supplier, then enter quantities and agreed prices."}
      />
      <form onSubmit={onSubmit} className="@container grid grid-cols-1 gap-5">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Order details</CardTitle>
          </CardHeader>
          <CardContent className="grid items-start gap-5 @2xl:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="supplier">Supplier {suppliers.isPending && <Spinner />}</Label>
              <NativeSelect id="supplier" required value={supplierId} onChange={(e) => setSupplierId(e.target.value)} disabled={suppliers.isPending || !!po}>
                <option value="">{suppliers.isPending ? 'Loading suppliers…' : 'Choose a supplier'}</option>
                {suppliers.data?.items.map((s) => (
                  <option key={s.supplier_id} value={s.supplier_id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
              {suppliers.data?.items.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No suppliers yet. Add one on the <Link to="/suppliers" className="underline">Suppliers</Link> page.
                </p>
              )}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="po-ref">External PO reference (optional)</Label>
              <Input id="po-ref" aria-describedby="po-ref-help" maxLength={40} placeholder="e.g. KF/ORD/88" value={poRef} onChange={(e) => setPoRef(e.target.value)} />
              <p id="po-ref-help" className="text-xs leading-5 text-muted-foreground">
                VeriLedger assigns a PO number. Enter a different PO reference only if the supplier will use it on the invoice.
              </p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Order items</CardTitle>
            <p className="text-xs leading-5 text-muted-foreground">Verified products fill in the unit and GST rate. For custom items, enter both manually.</p>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3">
            <div className="hidden grid-cols-[minmax(0,2.2fr)_1fr_1fr_1.2fr_1.2fr_1.3fr_auto] gap-3 border-b pb-2 text-xs font-medium text-muted-foreground @4xl:grid">
              <span>Product or custom item</span>
              <span>Quantity</span>
              <span>Unit</span>
              <span>Unit price (₹)</span>
              <span>GST %</span>
              <span className="text-right">Line total</span>
              <span className="w-9" />
            </div>
            {lines.map((l, i) => (
              <div key={l.key} className="grid grid-cols-2 items-start gap-3 rounded-md border p-3 @4xl:grid-cols-[minmax(0,2.2fr)_1fr_1fr_1.2fr_1.2fr_1.3fr_auto] @4xl:rounded-none @4xl:border-x-0 @4xl:border-t-0 @4xl:p-0 @4xl:pb-3">
                <div className="col-span-2 grid min-w-0 gap-2 @4xl:col-span-1">
                  <span className="text-xs font-medium text-muted-foreground @4xl:hidden">Item {i + 1}</span>
                  <NativeSelect aria-label={`Item ${i + 1} product`} value={l.product_code ?? ''}
                    disabled={Number(po?.items[i]?.qty_received ?? 0) > 0 && !!po?.items[i]?.product_code}
                    onChange={e => {
                      const product = products.find(p => p.code === e.target.value)
                      update(l.key, product ? productFields(product) : {
                        product_code: undefined, product_revision: undefined, hsn: undefined,
                        name: '', unit: '', tax_rate: '',
                      })
                    }}>
                    <option value="">Custom item</option>
                    {l.product_code && <option value={l.product_code}>{l.name}</option>}
                    {products.filter(p => p.code !== l.product_code).map(p =>
                      <option key={p.code} value={p.code}>{p.name}</option>)}
                  </NativeSelect>
                  {l.product_code ? <span className="text-xs text-muted-foreground">HSN {l.hsn} · Verified GST</span> :
                  <Input aria-label={`Item ${i + 1} name`} placeholder="Item name" required value={l.name} onChange={(e) => update(l.key, { name: e.target.value })} />}
                </div>
                <label className="grid min-w-0 gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground @4xl:hidden">Quantity</span>
                  <Input aria-label={`Item ${i + 1} quantity`} placeholder="Qty" inputMode="decimal" required value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} />
                </label>
                <label className="grid min-w-0 gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground @4xl:hidden">Unit</span>
                  <Input aria-label={`Item ${i + 1} unit`} placeholder="Nos, kg" className="read-only:bg-canvas" readOnly={!!l.product_code} required maxLength={20} value={l.unit} onChange={(e) => update(l.key, { unit: e.target.value })} />
                </label>
                <label className="grid min-w-0 gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground @4xl:hidden">Unit price (₹)</span>
                  <Input aria-label={`Item ${i + 1} unit price`} placeholder="0.00" inputMode="decimal" required value={l.price} onChange={(e) => update(l.key, { price: e.target.value })} />
                </label>
                <label className="grid min-w-0 gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground @4xl:hidden">GST rate</span>
                  {l.product_code ? <Input readOnly className="bg-canvas" aria-label={`Item ${i + 1} GST rate`} value={l.tax_rate + '%'} /> :
                  <NativeSelect required aria-label={`Item ${i + 1} GST rate`} value={l.tax_rate} onChange={(e) => update(l.key, { tax_rate: e.target.value })}>
                    <option value="" disabled>Select GST</option>
                    {GST_RATES.map((r) => (
                      <option key={r} value={r}>
                        {r}%
                      </option>
                    ))}
                  </NativeSelect>}
                </label>
                <span className="py-2 font-medium wrap-anywhere tabular-nums @4xl:text-right"><span className="block text-xs text-muted-foreground @4xl:hidden">Line total</span>{computed[i] ? formatPaise(computed[i]!.total + computed[i]!.tax) : '—'}</span>
                <Button type="button" variant="ghost" size="icon" className="justify-self-end text-muted-foreground hover:bg-red-50 hover:text-destructive" aria-label={`Remove item ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <div>
              <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, blankLine()])}>
                <Plus /> Add item
              </Button>
            </div>
          </CardContent>

          <CardFooter className="flex-col items-stretch gap-5 border-t pt-5">
            <dl className="ml-auto grid w-full max-w-xs grid-cols-[auto_1fr] gap-y-2 tabular-nums [&>dd]:pl-6">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd className="text-right">{formatPaise(subtotal)}</dd>
              <dt className="text-muted-foreground">GST</dt>
              <dd className="text-right">{formatPaise(tax)}</dd>
              <dt className="border-t pt-2 text-base font-semibold">Total</dt>
              <dd className="border-t pt-2 text-right text-base font-semibold" data-testid="po-total">
                {formatPaise(subtotal + tax)}
              </dd>
            </dl>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" asChild>
                <Link to={po ? `/purchase-orders/${po.po_number}` : '/purchase-orders'}>Cancel</Link>
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? <><Spinner /> Saving…</> : po ? 'Save changes' : 'Create purchase order'}
              </Button>
            </div>
          </CardFooter>
        </Card>
        {(formError || mutation.isError) && (
          <div className="mt-4">
            <ErrorState error={formError ? new Error(formError) : mutation.error!} />
          </div>
        )}
      </form>
    </>
  )
}
