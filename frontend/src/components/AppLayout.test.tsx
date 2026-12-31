import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { useAuth } from '@/auth/AuthProvider'
import { getMe, getDashboardMetrics, type Role } from '@/lib/api'
import { HomePage } from '@/pages/HomePage'
import { DashboardPage } from '@/pages/manager/DashboardPage'
import { AppLayout } from './AppLayout'

vi.mock('@/auth/AuthProvider', () => ({ useAuth: vi.fn() }))
vi.mock('@/lib/api', () => ({
  getMe: vi.fn(), getDashboardMetrics: vi.fn(),
  apiFetch: async (url: string) => url.endsWith('quota') ? { can_manage: false } : { version: 'beta-v1' },
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

function workspace(role: Role, path = '/') {
  vi.stubGlobal('matchMedia', () => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.mocked(useAuth).mockReturnValue({ role, user: null, canEditCompany: false, loading: false, signOut: vi.fn() })
  vi.mocked(getMe).mockResolvedValue({ role, email: 'staff@example.com', uid: 'example' })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<HomePage />} />
            <Route path="/invoices/:id" element={<p>Details</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return within(screen.getByRole('navigation', { name: 'Main' }))
}

it('keeps the staff workspace limited to purchasing, invoices and company settings', async () => {
  const nav = workspace('staff')
  const home = within(screen.getByRole('main'))
  expect(await home.findByRole('link', { name: /Create purchase order/ })).toHaveAttribute('href', '/purchase-orders/new')
  for (const name of ['Dashboard', 'Business rules', 'Approval queue', 'Platform administration']) {
    expect(nav.queryByText(name)).toBeNull()
    expect(home.queryByText(name)).toBeNull()
  }
})

it('filters admin links and highlights the invoice list for an invoice detail', async () => {
  const nav = workspace('admin', '/invoices/12')
  expect(nav.getByText('Invoices', { selector: 'a' })).toHaveAttribute('aria-current', 'page')
  const filter = screen.getByRole('searchbox', { name: 'Filter navigation' })
  await userEvent.type(filter, 'rules')
  expect(nav.getByText('Business rules')).toHaveAttribute('href', '/settings/rules')
  expect(nav.queryByText('Ledger')).toBeNull()
  await userEvent.clear(filter)
  expect(nav.getByText('Ledger')).toBeVisible()
})

it('links the dashboard to the approval queue and renders the empty charts', async () => {
  vi.mocked(getDashboardMetrics).mockResolvedValue({
    invoices_uploaded: 0, invoices_processed: 0, decision_counts: {}, status_counts: {},
    waiting_for_approval: 0, posted_count: 0, posted_paise: 0, money_saved_paise: 0,
    duplicates_blocked: 0, duplicates_blocked_paise: 0, avg_processing_seconds: null,
    avg_step_seconds: {}, avg_ai_calls: null, avg_tokens: null, avg_ai_latency_seconds: null,
    avg_ai_cost_paise: null, ai_price_note: 'test', retried_invoices: 0, daily: [],
  })
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><DashboardPage /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByRole('link', { name: 'Approval queue 0' })).toHaveAttribute('href', '/approvals')
  expect(screen.getByText('No invoices yet')).toBeVisible()
  expect(screen.getByText('No decisions yet')).toBeVisible()
})
