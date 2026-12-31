import { Spinner } from '@/components/Loading'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, FileUp, X } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { AnalysisProgress } from '@/components/AnalysisProgress'
import { PageHeader } from '@/components/PageHeader'
import { ErrorState, NotLiveNotice } from '@/components/States'
import { StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { UploadLimitManager } from './UploadLimitManager'
import { apiFetch, getInvoice, uploadInvoice } from '@/lib/api'
import { FEATURES } from '@/lib/features'
import type { Invoice, InvoiceStatus } from '@/lib/types'
import { cn } from '@/lib/utils'

const ACCEPTED = ['application/pdf', 'image/png', 'image/jpeg']
const MAX_BYTES = 10 * 1024 * 1024

const PROCESSING: InvoiceStatus[] = ['received', 'extracting', 'extracted', 'validated', 'matched']

/** Shows the uploaded invoice's status, polling until the agent is done with it. */
function UploadedStatus({ uploaded }: { uploaded: Invoice }) {
  const inv = useQuery({
    queryKey: ['invoice', uploaded.invoice_id],
    queryFn: () => getInvoice(uploaded.invoice_id),
    initialData: uploaded,
    refetchInterval: (q) => (q.state.data && PROCESSING.includes(q.state.data.status) ? 1500 : false),
  }).data
  return (
    <div className="grid min-w-0 gap-2 border-t pt-4 text-sm wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>
          <span className="font-medium">{inv.invoice_id}</span> · {inv.file_name}
        </span>
        <div className="flex items-center gap-3">
          <StatusBadge status={inv.status} />
          <Link to={`/invoices/${inv.invoice_id}`} className="font-medium text-brand hover:underline">
            View
          </Link>
        </div>
      </div>
      {inv.status_reason && <p className="text-muted-foreground">{inv.status_reason}</p>}
      {PROCESSING.includes(inv.status) && (
        <div className="mt-2">
          <AnalysisProgress status={inv.status} />
        </div>
      )}
    </div>
  )
}

export function UploadInvoicePage() {
  const enabled = FEATURES.invoices.live
  const quota = useQuery({
    queryKey: ['me', 'upload-quota'],
    queryFn: () => apiFetch<{ used: number; limit: number; can_manage: boolean }>('/me/upload-quota'),
    enabled,
    refetchInterval: 30000,
  })
  const live = enabled && !!quota.data && quota.data.used < quota.data.limit
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: uploadInvoice,
    onSettled: () => qc.invalidateQueries({ queryKey: ['me', 'upload-quota'] }),
    onSuccess: () => {
      toast.success('Invoice uploaded. The agent is checking it now.')
      qc.invalidateQueries({ queryKey: ['invoices'] })
      setFile(null)
    },
  })

  function pick(f: File | undefined) {
    setFileError(null)
    mutation.reset()
    if (!f) return
    if (!ACCEPTED.includes(f.type)) return setFileError('Upload a PDF, PNG or JPEG file.')
    if (f.size > MAX_BYTES) return setFileError('Files must be 10 MB or smaller.')
    setFile(f)
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    if (live) pick(e.dataTransfer.files[0])
  }

  return (
    <>
      <PageHeader title="Upload invoice" description="Check a supplier invoice against the purchase order and recorded deliveries." />
      {!enabled && <NotLiveNotice feature="invoices">Upload is switched off until invoice intake is built.</NotLiveNotice>}
      <Card className="gap-0 py-0">
        <CardContent className="grid min-w-0 grid-cols-1 gap-4 py-5">
          <h2 className="font-semibold">Invoice file</h2>
          {enabled && quota.isPending && <span className="flex items-center gap-2"><Spinner /> Checking upload allowance...</span>}
          {quota.isError && <ErrorState error={quota.error} />}
          <button
            type="button"
            disabled={!live}
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              if (live) setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              'flex min-h-56 flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-canvas px-4 py-8 text-center motion-safe:transition-colors sm:min-h-64',
              live ? 'cursor-pointer hover:border-brand hover:bg-accent/50' : 'cursor-not-allowed opacity-60',
              dragging && 'border-brand bg-accent',
            )}
          >
            <FileUp className="mb-4 size-7 text-brand" strokeWidth={1.5} />
            <span className="font-medium">{dragging ? 'Drop to select this invoice' : 'Drag an invoice here'}</span>
            <span className="mt-1 text-xs text-muted-foreground">PDF, PNG or JPEG, up to 10 MB</span>
            <span className="mt-5 rounded-md border border-input bg-card px-3 py-2 text-sm font-medium shadow-xs">
              {file ? 'Choose another file' : 'Choose file'}
            </span>
          </button>
          <input ref={input} type="file" accept={ACCEPTED.join(',')} className="hidden" disabled={!live} onChange={(e) => pick(e.target.files?.[0])} />

          {file && (
            <div className="flex min-w-0 flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
              <FileText className="size-5 shrink-0 text-brand" />
              <span className="min-w-0 flex-1 wrap-anywhere">
                {file.name} <span className="text-muted-foreground">({(file.size / 1024).toFixed(0)} KB)</span>
              </span>
              <div className="ml-auto flex shrink-0 gap-2">
                <Button size="sm" variant="ghost" aria-label="Remove file" onClick={() => setFile(null)}>
                  <X />
                </Button>
                <Button size="sm" disabled={!live || mutation.isPending} onClick={() => mutation.mutate(file)}>
                  {mutation.isPending ? <><Spinner /> Uploading…</> : 'Upload'}
                </Button>
              </div>
            </div>
          )}
          {fileError && <ErrorState error={new Error(fileError)} />}
          {mutation.isError && <ErrorState error={mutation.error} />}
          {mutation.data && <UploadedStatus key={mutation.data.invoice_id} uploaded={mutation.data} />}
        </CardContent>
        {enabled && quota.data && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 border-t px-(--card-space) py-4">
            <div>
              <p className="font-medium tabular-nums">{quota.data.used} of {quota.data.limit} uploads used</p>
              <p className={cn('mt-1 text-xs leading-5', live ? 'text-muted-foreground' : 'text-warning')}>
                {live ? 'This allowance does not reset. Deleting an invoice does not restore an upload.'
                  : 'Upload limit reached. Contact VeriLedger to request more uploads.'}
              </p>
            </div>
            {quota.data.limit > 0 && (
              <progress aria-label="Uploads used" value={quota.data.used} max={quota.data.limit}
                className="h-1.5 w-full overflow-hidden rounded-full accent-brand sm:w-36" />
            )}
          </div>
        )}
      </Card>
      {enabled && quota.data?.can_manage && <UploadLimitManager />}
    </>
  )
}
