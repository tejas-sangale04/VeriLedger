import { Spinner } from '@/components/Loading'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { PageHeader } from '@/components/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '@/components/States'
import { StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { NativeSelect } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { listPurchaseOrders } from '@/lib/api'
import { formatDate, formatPaise } from '@/lib/format'
import type { POStatus } from '@/lib/types'

const STATUSES: POStatus[] = ['open', 'partially_billed', 'fully_billed', 'closed']

export function PurchaseOrdersPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const status = (params.get('status') as POStatus | null) ?? undefined

  const pos = useInfiniteQuery({
    queryKey: ['purchase-orders', status],
    queryFn: ({ pageParam }) => listPurchaseOrders({ status, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
  })
  const rows = pos.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <>
      <PageHeader
        title="Purchase orders"
        description="Track orders, deliveries and billing by supplier."
        actions={
          <Button asChild>
            <Link to="/purchase-orders/new">
              <Plus /> New purchase order
            </Link>
          </Button>
        }
      />
      <Card className="@container gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <h2 className="font-semibold">Orders <span className="ml-1 text-xs font-normal text-muted-foreground">{pos.isSuccess && `(${rows.length}${pos.hasNextPage ? '+' : ''})`}</span></h2>
          <div className="w-full sm:w-48">
            <NativeSelect
              aria-label="Filter by status"
              value={status ?? ''}
              onChange={(e) => setParams(e.target.value ? { status: e.target.value } : {})}
            >
              <option value="">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        <CardContent className="border-t px-0">
          {pos.isPending && <LoadingState />}
          {pos.isError && <ErrorState error={pos.error} />}
          {pos.isSuccess && rows.length === 0 && (
            <EmptyState title="No purchase orders">
              <Link to="/purchase-orders/new" className="underline">
                Create the first one
              </Link>
            </EmptyState>
          )}
          {rows.length > 0 && (
            <Table className="@max-2xl:block [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4">
              <TableHeader className="@max-2xl:sr-only">
                <TableRow>
                  <TableHead>PO</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Lines</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="@max-2xl:block">
                {rows.map((po) => (
                  <TableRow key={po.po_number} className="cursor-pointer @max-2xl:grid @max-2xl:grid-cols-[minmax(0,1fr)_auto] @max-2xl:items-center @max-2xl:gap-2 @max-2xl:py-3 @max-2xl:[&>td]:px-4 @max-2xl:[&>td]:py-0" onClick={() => navigate(`/purchase-orders/${po.po_number}`)}>
                    <TableCell className="font-semibold text-brand">
                      <Link to={`/purchase-orders/${po.po_number}`} onClick={(e) => e.stopPropagation()}>
                        {po.po_number}
                      </Link>
                      {po.po_ref && <span className="mt-0.5 block max-w-44 text-xs font-normal wrap-anywhere whitespace-normal text-muted-foreground">{po.po_ref}</span>}
                    </TableCell>
                    <TableCell className="col-span-2 row-start-2 min-w-36 font-medium wrap-anywhere whitespace-normal">{po.supplier_name}</TableCell>
                    <TableCell className="row-start-3 @max-2xl:text-xs">{po.items.length}<span className="@2xl:hidden"> line{po.items.length === 1 ? '' : 's'}</span></TableCell>
                    <TableCell className="col-start-2 row-start-3 text-right font-medium tabular-nums">{formatPaise(po.total_paise)}</TableCell>
                    <TableCell className="col-start-2 row-start-1 @max-2xl:text-right">
                      <StatusBadge status={po.status} />
                    </TableCell>
                    <TableCell className="col-span-2 text-muted-foreground @max-2xl:text-xs"><span className="@2xl:hidden">Created </span>{formatDate(po.created_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {pos.hasNextPage && (
            <div className="flex justify-center border-t p-3">
              <Button variant="outline" size="sm" onClick={() => pos.fetchNextPage()} disabled={pos.isFetchingNextPage}>
                {pos.isFetchingNextPage ? <><Spinner /> Loading…</> : 'Load more'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  )
}
