import { useQuery } from '@tanstack/react-query'
import { ChevronRight, LogOut, Menu, PanelLeft, Search, ShieldCheck, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'

import { useAuth } from '@/auth/AuthProvider'
import { BrandMark } from '@/components/BrandMark'
import { NAV } from '@/components/nav'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/api'
import { hasRole } from '@/lib/roles'
import { cn } from '@/lib/utils'
import { BetaNotice, policyVersion } from '@/pages/Policies'

const platform = { to: '/platform', label: 'Platform administration', icon: ShieldCheck }

const pages = [...NAV.flatMap(group => group.items), platform]

function currentPage(pathname: string) {
  return pages.find(i => i.to === pathname) ?? pages.find(i => pathname.startsWith(i.to + '/'))
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { role, user, signOut } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [filter, setFilter] = useState('')
  const quota = useQuery({
    queryKey: ['me', 'upload-quota'],
    queryFn: () => apiFetch<{ can_manage: boolean }>('/me/upload-quota'),
    staleTime: 60000,
    retry: false,
  })
  const groups = NAV.map(({ section, items }) => ({
    section,
    items: items.filter(i => !i.minimum || hasRole(role, i.minimum)),
  }))
  if (quota.data?.can_manage) groups.push({ section: 'Platform', items: [platform] })
  const query = filter.trim().toLowerCase()
  const matches = groups.map(({ section, items }) => ({
    section,
    items: items.filter(i => (section + ' ' + i.label).toLowerCase().includes(query)),
  })).filter(group => group.items.length)
  const current = currentPage(pathname)

  function close() {
    setFilter('')
    onNavigate?.()
  }

  async function onSignOut() {
    close()
    navigate('/login', { replace: true })
    await signOut()
  }

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="flex h-16 shrink-0 items-center justify-between px-5">
        <Link to="/" onClick={close} className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
          <BrandMark className="size-8" /> VeriLedger
        </Link>
        {onNavigate && <Button variant="ghost" size="icon" aria-label="Close navigation" onClick={close}><X /></Button>}
      </div>
      <label className="mx-4 mb-3 flex h-9 shrink-0 items-center gap-2 rounded-md border bg-canvas px-2.5 text-muted-foreground focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/15">
        <Search className="size-4 shrink-0" />
        <input type="search" aria-label="Filter navigation" placeholder="Find a page" value={filter}
          onChange={e => setFilter(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground md:text-sm" />
      </label>
      <nav aria-label="Main" className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-3 pb-5">
        {matches.map(({ section, items }) => (
          <div key={section} className="grid gap-0.5">
            {section && <p className="px-3 pb-1 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{section}</p>}
            {items.map(({ to, label, icon: Icon }) => (
              <Link key={to} to={to} onClick={close} aria-current={current?.to === to ? 'page' : undefined}
                className={cn('flex min-h-9 items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium motion-safe:transition-colors',
                  current?.to === to ? 'bg-accent text-accent-foreground' : 'text-secondary-foreground hover:bg-muted')}>
                <Icon strokeWidth={1.75} className="size-4 shrink-0" />{label}
              </Link>
            ))}
          </div>
        ))}
        {!matches.length && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">No matching pages</p>}
      </nav>
      <div className="flex items-center gap-2 border-t p-3">
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft font-semibold text-accent-foreground uppercase">
          {user?.email?.[0] ?? '?'}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium" title={user?.email ?? undefined}>{user?.email}</p>
          <p className="text-xs text-muted-foreground capitalize">{role ?? 'no role'}</p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Sign out" title="Sign out" onClick={onSignOut}><LogOut /></Button>
      </div>
    </div>
  )
}

export function AppLayout() {
  const { user, role } = useAuth()
  const acceptance = useQuery({
    queryKey: ['me', 'policy-acceptance', user?.uid],
    queryFn: () => apiFetch<{ version: string | null }>('/me/policy-acceptance'),
    enabled: !!user && !!role,
    staleTime: Infinity,
    retry: false,
  })
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const { pathname } = useLocation()
  const page = currentPage(pathname)
  const detail = pathname.endsWith('/edit') ? 'Edit' : pathname.endsWith('/new') ? 'New' : 'Details'

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 48rem)')
    const close = () => drawer.current?.close()
    desktop.addEventListener('change', close)
    return () => desktop.removeEventListener('change', close)
  }, [])

  return (
    <div className="flex min-h-svh bg-canvas">
      <a className="sr-only focus:not-sr-only focus:fixed focus:z-40 focus:bg-card focus:p-3" href="#workspace">Skip to content</a>
      <aside id="sidebar" className={cn('sticky top-0 hidden h-dvh w-60 shrink-0 border-r', !collapsed && 'md:block')}>
        <Sidebar />
      </aside>
      <dialog ref={drawer} onClose={() => setMobileOpen(false)} aria-label="Navigation" className="m-0 h-dvh max-h-none w-72 max-w-[90vw] bg-background text-foreground backdrop:bg-slate-950/35"
        onClick={e => { if (e.target === e.currentTarget) drawer.current?.close() }}>
        {mobileOpen && <Sidebar onNavigate={() => drawer.current?.close()} />}
      </dialog>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background px-4 sm:px-6">
          <Button variant="ghost" size="icon" className="-ml-2 md:hidden" aria-label="Open navigation" onClick={() => { setMobileOpen(true); drawer.current?.showModal() }}><Menu /></Button>
          <Button variant="ghost" size="icon" className="-ml-2 hidden md:inline-flex" aria-controls="sidebar" aria-expanded={!collapsed}
            aria-label={collapsed ? 'Show sidebar' : 'Hide sidebar'} onClick={() => setCollapsed(!collapsed)}><PanelLeft /></Button>
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[13px]">
            <Link to="/" className="text-muted-foreground hover:text-foreground">Workspace</Link>
            <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
            {page && pathname !== page.to ? <>
              <Link to={page.to} className="truncate text-muted-foreground hover:text-foreground">{page.label}</Link>
              <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
              <span className="font-medium">{detail}</span>
            </> : <span className="truncate font-medium">{page?.label ?? 'Home'}</span>}
          </nav>
          {hasRole(role, 'staff') && pathname !== '/invoices/upload' &&
            <Button asChild size="sm" className="ml-auto"><Link to="/invoices/upload" aria-label="Upload invoice">
              <Upload /><span className="hidden sm:inline">Upload invoice</span>
            </Link></Button>}
        </header>
        <main id="workspace" tabIndex={-1} className="mx-auto max-w-[1360px] p-4 focus:outline-none sm:p-6 xl:p-8">
          {acceptance.data && acceptance.data.version !== policyVersion && <BetaNotice />}
          <Outlet />
        </main>
      </div>
    </div>
  )
}
