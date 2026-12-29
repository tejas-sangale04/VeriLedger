import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { apiFetch } from '@/lib/api'
import { ProductsPage } from './ProductsPage'
import { CreatePurchaseOrderPage } from './purchase-orders/CreatePurchaseOrderPage'

const product = { code: 'BOLT-10', industry: 'manufacturing', name: 'Hex bolt', unit: 'Nos',
  hsn: '731815', verified: true, active: true, tax_rate: '18', revision: 1 }

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ role: 'admin' }) }))
vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(), listSuppliers: async () => ({ items: [] }), getPurchaseOrder: vi.fn(),
  createPurchaseOrder: vi.fn(), updatePurchaseOrder: vi.fn(),
}))
afterEach(() => { cleanup(); vi.resetAllMocks() })

function mount(po = false, path = '/') {
  render(<MemoryRouter initialEntries={[path]}><QueryClientProvider client={new QueryClient()}>
    {po ? <CreatePurchaseOrderPage /> : <ProductsPage />}
  </QueryClientProvider></MemoryRouter>)
  return userEvent.setup()
}

it('records explicit verification with its source', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ industry: 'manufacturing' }).mockResolvedValueOnce([]).mockResolvedValueOnce(product).mockResolvedValue([])
  const user = mount()
  await user.click(await screen.findByText('Add product'))
  expect(screen.queryByLabelText('Product code')).toBeNull()
  for (const [label, value] of Object.entries({
    'Product name': 'Hex bolt', 'HSN code': '731815',
    Unit: 'Nos', 'GST rate (%)': '18', 'Verification source': 'Finance record',
  })) await user.type(screen.getByLabelText(label), value)
  await user.click(screen.getByRole('checkbox', { name: /I verified/ }))
  await user.click(screen.getByText('Save verified product'))
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/products', expect.objectContaining({
    method: 'POST', body: expect.stringContaining('"verified":true'),
  })))
})

it('fills and locks GST and unit and excludes unverified and inactive products', async () => {
  vi.mocked(apiFetch).mockResolvedValue([product, { ...product, code: 'DRAFT', verified: false },
    { ...product, code: 'INACTIVE', active: false }])
  const user = mount(true)
  const select = await screen.findByLabelText('Item 1 product')
  expect(screen.getAllByRole('option', { name: 'Hex bolt' })).toHaveLength(1)
  expect(screen.getByRole('option', { name: 'Hex bolt' })).toHaveValue('BOLT-10')
  await user.selectOptions(select, 'BOLT-10')
  expect(screen.getByLabelText('Item 1 unit')).toHaveValue('Nos')
  expect(screen.getByLabelText('Item 1 GST rate')).toHaveValue('18%')
  expect(screen.getByLabelText('Item 1 GST rate')).toHaveAttribute('readonly')
  expect(screen.getByText(/HSN 731815/)).toBeVisible()
  await user.selectOptions(select, '')
  expect(screen.getByLabelText('Item 1 GST rate')).toHaveValue('')
})

it('keeps a verified zero rate when opened from the catalogue', async () => {
  vi.mocked(apiFetch).mockResolvedValue([{ ...product, tax_rate: '0' }])
  mount(true, '/purchase-orders/new?code=BOLT-10')
  expect(await screen.findByLabelText('Item 1 GST rate')).toHaveValue('0%')
})

