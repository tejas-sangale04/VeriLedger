import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { createGoodsReceipt, createPurchaseOrder, updateSupplier } from '@/lib/api'
import { RecordDeliveryPage } from './deliveries/RecordDeliveryPage'
import { CreatePurchaseOrderPage } from './purchase-orders/CreatePurchaseOrderPage'
import { SuppliersPage } from './suppliers/SuppliersPage'

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ role: 'staff' }) }))
vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(), listSuppliers: vi.fn(), updateSupplier: vi.fn(), createSupplier: vi.fn(),
  createPurchaseOrder: vi.fn(), updatePurchaseOrder: vi.fn(), listPurchaseOrders: vi.fn(),
  createGoodsReceipt: vi.fn(), getPurchaseOrder: vi.fn(),
}))

afterEach(() => { cleanup(); vi.resetAllMocks() })

function mount(page: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, enabled: false } } })
  const supplier = { supplier_id: 'SUP-1', name: 'Vayora Gearworks', email: 'orders@example.com', gstin: null, created_at: '2026-01-10' }
  const order = { po_number: 'PO-15', supplier_name: supplier.name, items: [
    { line_id: '1', name: 'Spur gear M2 / 24T', qty: '20', unit: 'Nos', qty_received: '8' },
    { line_id: '2', name: 'Hex bolt', qty: '10', unit: 'Nos', qty_received: '10' },
  ] }
  client.setQueryData(['suppliers'], { items: [supplier] })
  client.setQueryData(['products'], [])
  client.setQueryData(['purchase-orders', 'not-closed'], [order])
  client.setQueryData(['purchase-order', order.po_number], order)
  render(<MemoryRouter initialEntries={['/?po=PO-15']}><QueryClientProvider client={client}>{page}</QueryClientProvider></MemoryRouter>)
  return userEvent.setup()
}

it('keeps PO totals and custom line amounts in paise when adding and removing rows', async () => {
  const user = mount(<CreatePurchaseOrderPage />)
  await user.selectOptions(screen.getByLabelText('Supplier'), 'SUP-1')
  await user.type(screen.getByLabelText('Item 1 name'), 'Bearing')
  await user.type(screen.getByLabelText('Item 1 quantity'), '2')
  await user.type(screen.getByLabelText('Item 1 unit'), 'Nos')
  await user.type(screen.getByLabelText('Item 1 unit price'), '100')
  await user.selectOptions(screen.getByLabelText('Item 1 GST rate'), '18')
  await user.click(screen.getByText('Add item'))
  await user.click(screen.getByLabelText('Remove item 2'))
  expect(screen.getByTestId('po-total')).toHaveTextContent('₹236.00')
  vi.mocked(createPurchaseOrder).mockRejectedValueOnce(new Error('Order not saved'))
  await user.click(screen.getByRole('button', { name: 'Create purchase order' }))
  await waitFor(() => expect(createPurchaseOrder).toHaveBeenCalledWith({
    supplier_id: 'SUP-1', po_ref: undefined,
    items: [expect.objectContaining({ name: 'Bearing', qty: '2', unit_price_paise: 10000, tax_rate: '18' })],
  }))
})

it('keeps completed lines locked and submits only the partial quantity received', async () => {
  const user = mount(<RecordDeliveryPage />)
  expect(screen.getByLabelText('Received now: Hex bolt')).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Record delivery' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter the quantity received')
  await user.type(screen.getByLabelText('Received now: Spur gear M2 / 24T'), '5')
  vi.mocked(createGoodsReceipt).mockRejectedValueOnce(new Error('Receipt not saved'))
  await user.click(screen.getByRole('button', { name: 'Record delivery' }))
  await waitFor(() => expect(vi.mocked(createGoodsReceipt).mock.calls[0]?.[0]).toMatchObject({
    po_number: 'PO-15', items: [{ line_id: '1', qty_received: '5' }],
  }))
})

it('keeps supplier editing available to staff and preserves the supplier ID', async () => {
  const user = mount(<SuppliersPage />)
  await user.click(screen.getByLabelText('Edit Vayora Gearworks'))
  const email = screen.getByLabelText('Accounts email')
  await user.clear(email)
  await user.type(email, 'finance@example.com')
  vi.mocked(updateSupplier).mockRejectedValueOnce(new Error('Supplier not saved'))
  await user.click(screen.getByText('Save changes'))
  await waitFor(() => expect(updateSupplier).toHaveBeenCalledWith('SUP-1', { email: 'finance@example.com', gstin: null }))
})
