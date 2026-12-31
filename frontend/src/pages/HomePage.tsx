import { ChevronRight, ShoppingCart, Truck, Upload } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { useMutation, useQueryClient, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'

import { NAV } from '@/components/nav'
import { ErrorState, LoadingState } from '@/components/States'
import { Card, CardContent } from '@/components/ui/card'
import { IndustrySelect } from '@/components/IndustrySelect'
import { Button } from '@/components/ui/button'
import type { Industry } from '@/lib/catalogue'
import { apiFetch, getMe } from '@/lib/api'
import { hasRole } from '@/lib/roles'

const BLURBS: Record<string, string> = {
  '/purchase-orders': 'Create and track what you ordered from suppliers.',
  '/deliveries/new': 'Record what actually arrived against a purchase order.',
  '/products': 'Find verified products, units and GST rates for purchase orders.',
  '/suppliers': 'Suppliers you buy from.',
  '/invoices/upload': 'Upload a supplier invoice PDF for checking.',
  '/invoices': 'Every invoice and where it is in the process.',
  '/approvals': 'Invoices waiting for a manager decision.',
  '/ledger': 'Invoices posted for payment.',
  '/dashboard': 'Volumes, decisions and money saved.',
  '/settings/company': 'Manage buyer details for purchase orders.',
  '/admin/users': 'Manage team members and access.',
  '/settings/rules': 'Price tolerance and approval limits.',
}

function IndustrySetup() {
  const qc = useQueryClient()
  const [industry, setIndustry] = useState<Industry | ''>('')
  const key = ['me', 'industry']
  const preference = useQuery({ queryKey: key, queryFn: () => apiFetch<{ industry: Industry } | null>('/me/industry') })
  const save = useMutation({
    mutationFn: () => apiFetch<{ industry: Industry }>('/me/industry', {
      method: 'PUT', body: JSON.stringify({ industry }),
    }),
    onSuccess: data => {
      qc.setQueryData(key, data)
      qc.invalidateQueries({ queryKey: ['products'] })
    },
  })
  if (preference.isError) return <ErrorState error={preference.error} />
  if (preference.data !== null) return null
  return (
    <Card>
      <CardContent className="grid max-w-md gap-3">
        <IndustrySelect value={industry} onChange={setIndustry} disabled={save.isPending} />
        <p className="text-sm">This is a one-time choice for your company.</p>
        <Button disabled={!industry || save.isPending} onClick={() => save.mutate()}>Save industry</Button>
        {save.error && <p role="alert">{save.error.message}</p>}
      </CardContent>
    </Card>
  )
}

export function HomePage() {
  const { canEditCompany } = useAuth()
  // The role used here comes from the backend, which verified the ID token and its claims.
  const me = useQuery({ queryKey: ['me'], queryFn: getMe })

  if (me.isPending) return <LoadingState label="Checking your access…" />
  if (me.isError) return <ErrorState error={me.error} />

  const role = me.data.role
  const groups = NAV.map(({ section, items }) => ({
    section,
    items: items.filter(i => i.minimum && hasRole(role, i.minimum)),
  })).filter(group => group.items.length)
  const workflow = [
    { to: '/purchase-orders/new', label: 'Create purchase order', icon: ShoppingCart },
    { to: '/deliveries/new', label: 'Record delivery', icon: Truck },
    { to: '/invoices/upload', label: 'Upload invoice', icon: Upload },
  ]

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Accounts payable</h1>
        <p className="mt-1 break-words text-sm text-muted-foreground">
          Signed in as {me.data.email}{role ? ` with the ${role} role.` : '.'}
        </p>
      </div>
      {role && canEditCompany && <IndustrySetup />}
      {role ? (
        <>
          <nav aria-label="Purchase workflow" className="flex flex-wrap gap-2">
            {workflow.map(({ to, label, icon: Icon }) => (
              <Button key={to} asChild variant={to === '/purchase-orders/new' ? 'default' : 'outline'}>
                <Link to={to}><Icon />{label}</Link>
              </Button>
            ))}
          </nav>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            {groups.map(({ section, items }) => (
              <section key={section} className="min-w-0 rounded-lg border bg-card shadow-xs">
                <h2 className="border-b px-5 py-3.5 font-semibold">{section}</h2>
                <div className="divide-y">
                  {items.map(({ to, label, icon: Icon }) => (
                    <Link key={to} to={to} className="group flex items-center gap-3 px-5 py-3 hover:bg-canvas">
                      <Icon strokeWidth={1.75} className="size-[18px] shrink-0 text-muted-foreground group-hover:text-brand" />
                      <div className="min-w-0">
                        <p className="font-medium group-hover:text-brand">{label}</p>
                        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{BLURBS[to]}</p>
                      </div>
                      <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground" />
                    </Link>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      ) : (
        <Card>
          <CardContent>You don't have a role yet. Ask an admin to assign you one.</CardContent>
        </Card>
      )}
    </div>
  )
}
