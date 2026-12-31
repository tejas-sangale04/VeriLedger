import { Spinner } from '@/components/Loading'
import { useMutation } from '@tanstack/react-query'
import { Download, FileText, Mail, Paperclip, Send } from 'lucide-react'
import { toast } from 'sonner'

import { useAuth } from '@/auth/AuthProvider'
import { useCompany } from '@/lib/company'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { getOrderPdf, previewOrderEmail, sendOrderEmail } from '@/lib/api'

export function OrderDocuments({ number, reference }: { number: string; reference: string | null }) {
  const { canEditCompany } = useAuth()
  const profile = useCompany()
  const download = useMutation({
    mutationFn: () => getOrderPdf(number),
    onSuccess: (file) => {
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = number + '.pdf'
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    },
    onError: (error) => toast.error(error.message),
  })
  const preview = useMutation({
    mutationFn: () => previewOrderEmail(number),
    onError: (error) => toast.error(error.message),
  })
  const send = useMutation({
    mutationFn: (version: string) => sendOrderEmail(number, version),
    retry: false,
    onSuccess: () => {
      toast.success('Purchase order sent to ' + preview.data?.to)
      preview.reset()
    },
  })
  const draft = preview.data
  return (
    <Card className="gap-4 py-4 wrap-anywhere">
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <FileText className="size-5 shrink-0 text-primary" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Supplier copy</h2>
            <p className="mt-1 text-xs text-muted-foreground">Invoice reference · {reference || number}</p>
          </div>
        </div>
        {profile.isPending ? (
          <span role="status" className="flex items-center gap-2 text-sm"><Spinner /> Loading buyer details</span>
        ) : profile.isError ? (
          <Button variant="outline" onClick={() => profile.refetch()}>Retry loading buyer details</Button>
        ) : !profile.data ? (
          <div className="w-full border-t pt-4 text-sm">
            <p>{canEditCompany
              ? 'No company profile was found for this workspace. Check Settings → Company details.'
              : 'Ask your administrator to check the company profile for this workspace.'}</p>
            <Button variant="outline" className="mt-2" disabled={profile.isFetching}
              onClick={() => profile.refetch()}>Refresh buyer details</Button>
          </div>
        ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-2 text-xs text-muted-foreground">Buyer · {profile.data.name}</span>
          <Button variant="outline" disabled={download.isPending} onClick={() => download.mutate()}>
            {download.isPending ? <Spinner /> : <Download />} {download.isPending ? 'Preparing…' : 'Download PDF'}
          </Button>
          <Button disabled={preview.isPending || !!draft} aria-expanded={!!draft}
            onClick={() => { send.reset(); preview.mutate() }}>
            {preview.isPending ? <Spinner /> : <Mail />} {preview.isPending ? 'Loading…' : 'Email supplier'}
          </Button>
        </div>
        )}
      </CardContent>
      {profile.data && draft && (
        <CardContent className="grid gap-4 border-t pt-4 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-muted-foreground">To</dt>
            <dd className="break-all font-medium">{draft.to}</dd>
            <dt className="text-muted-foreground">Subject</dt>
            <dd>{draft.subject}</dd>
          </dl>
          <p className="rounded-md border bg-canvas p-4 leading-6 whitespace-pre-wrap break-words">{draft.body}</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2"><Paperclip className="size-4" />{number}.pdf</span>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={send.isPending} onClick={() => preview.reset()}>Cancel</Button>
              <Button disabled={!draft.enabled || send.isPending} onClick={() => send.mutate(draft.version)}>
                {send.isPending ? <Spinner /> : <Send />} {send.isPending ? 'Sending…' : 'Send email'}
              </Button>
            </div>
          </div>
          {!draft.enabled && <p role="status">Email is not configured. You can still download the PDF.</p>}
          {send.error && <p role="alert" className="text-destructive">{send.error.message}</p>}
        </CardContent>
      )}
    </Card>
  )
}
