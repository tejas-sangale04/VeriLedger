import { useAuth } from '@/auth/AuthProvider'
import { Spinner } from '@/components/Loading'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { ErrorState, LoadingState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { apiFetch } from '@/lib/api'
import { companyKey, useCompany, type Company } from '@/lib/company'

export function CompanySettingsPage() {
  const { canEditCompany } = useAuth()
  const profile = useCompany()
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: (body: Company) => apiFetch<Company>('/me/company', {
      method: 'PUT', body: JSON.stringify(body),
    }),
    onSuccess: (company) => {
      cache.setQueryData(companyKey, company)
      toast.success('Company details saved')
    },
  })
  if (profile.isPending) return <LoadingState />
  if (profile.isError) return <ErrorState error={profile.error} />
  const company = profile.data
  return (
    <section className="max-w-2xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">Company details</h1>
        <p className="text-sm text-muted-foreground">
          Your company name appears in supplier emails. Orders you create use your latest company details
          each time someone downloads or emails the PDF.
        </p>
      </header>
      <form className="rounded-xl border bg-card p-6 shadow-sm" key={JSON.stringify(company)}
        onSubmit={event => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          const read = (key: string) => String(form.get(key) ?? '').trim()
          save.mutate({ name: read('name'), gstin: read('gstin').toUpperCase() || null, address: read('address') || null })
        }}>
        <fieldset className="grid gap-5 text-sm" disabled={!canEditCompany || save.isPending}>
          <label className="grid gap-2">Company name
            <Input name="name" autoComplete="organization" defaultValue={company?.name} required maxLength={120} pattern=".*\S.*" />
          </label>
          <label className="grid gap-2">GSTIN (optional)
            <Input name="gstin" className="uppercase" defaultValue={company?.gstin ?? ''} maxLength={15}
              placeholder="27ABCDE1234F1Z5" pattern="[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][1-9A-Za-z][Zz][0-9A-Za-z]"
              title="Enter a 15-character GSTIN such as 27ABCDE1234F1Z5" />
          </label>
          <label className="grid gap-2">Company address (optional)
            <Textarea name="address" defaultValue={company?.address ?? ''} autoComplete="street-address" rows={4} maxLength={400} />
          </label>
          {save.error && <p role="alert" className="text-destructive">{save.error.message}</p>}
          {canEditCompany ? <Button className="justify-self-start">{save.isPending ? <><Spinner /> Saving…</> : 'Save company details'}</Button> : <p>Contact your administrator to change these details.</p>}
        </fieldset>
      </form>
    </section>
  )
}
