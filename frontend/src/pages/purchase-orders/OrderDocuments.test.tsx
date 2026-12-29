import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { apiFetch, previewOrderEmail, sendOrderEmail } from '@/lib/api'
import { OrderDocuments } from './OrderDocuments'

const access = vi.hoisted(() => ({ canEditCompany: true }))
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => access }))
vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
  getOrderPdf: vi.fn(), previewOrderEmail: vi.fn(), sendOrderEmail: vi.fn(),
}))

afterEach(() => { access.canEditCompany = true; cleanup(); vi.resetAllMocks() })

async function preview(enabled: boolean) {
  vi.mocked(apiFetch).mockResolvedValue({ name: 'Buyer Ltd' })
  vi.mocked(previewOrderEmail).mockResolvedValue({
    to: 'orders@example.com', subject: 'PO-14', body: 'Please quote ERP-55',
    version: 'preview-id', enabled,
  })
  const user = userEvent.setup()
  render(<QueryClientProvider client={new QueryClient()}>
    <OrderDocuments number="PO-14" reference="ERP-55" />
  </QueryClientProvider>)
  await user.click(await screen.findByRole('button', { name: 'Email supplier' }))
  expect(await screen.findByText('orders@example.com')).toBeVisible()
  expect(screen.getByText('PO-14.pdf')).toBeVisible()
  expect(sendOrderEmail).not.toHaveBeenCalled()
  return user
}

it('requires confirmation before sending the previewed order', async () => {
  const user = await preview(true)
  await user.click(screen.getByRole('button', { name: 'Send email' }))
  await waitFor(() => expect(sendOrderEmail).toHaveBeenCalledWith('PO-14', 'preview-id'))
})

it('keeps download available when supplier email is disabled', async () => {
  await preview(false)
  expect(screen.getByRole('button', { name: 'Send email' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Download PDF' })).toBeEnabled()
})


it('loads the signup company automatically without asking for a name', async () => {
  vi.mocked(apiFetch).mockResolvedValue({ name: 'Gear Works' })
  render(<QueryClientProvider client={new QueryClient()}>
    <OrderDocuments number="PO-1" reference={null} />
  </QueryClientProvider>)
  expect(await screen.findByText(/Gear Works/)).toBeVisible()
  expect(screen.queryByLabelText('Buyer company name')).toBeNull()
  expect(screen.getByRole('button', { name: 'Download PDF' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Email supplier' })).toBeEnabled()
  expect(apiFetch).toHaveBeenCalledWith('/me/company')
})

it('explains missing company details to employees without exposing the editor', async () => {
  access.canEditCompany = false
  vi.mocked(apiFetch).mockResolvedValue(null)
  render(<QueryClientProvider client={new QueryClient()}>
    <OrderDocuments number="PO-1" reference={null} />
  </QueryClientProvider>)
  expect(await screen.findByText(/Ask your administrator/)).toBeVisible()
  expect(screen.queryByLabelText('Buyer company name')).toBeNull()
})
