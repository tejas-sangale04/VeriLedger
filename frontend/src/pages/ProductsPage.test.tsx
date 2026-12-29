import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { apiFetch } from '@/lib/api'
import { ProductsPage } from './ProductsPage'

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ role: 'staff' }) }))
vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
afterEach(cleanup)

it('only shows products from the signup industry', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ industry: 'manufacturing' })
    .mockResolvedValueOnce([{ industry: 'groceries', name: 'Tea', code: 'TEA' }])
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <ProductsPage />
  </QueryClientProvider></MemoryRouter>)
  expect(await screen.findByText('Flat washers M10')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Create PO for Flat washers M10' }))
    .toHaveAttribute('href', '/purchase-orders/new?product=Flat%20washers%20M10')
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(screen.queryByText('All industries')).toBeNull()
  expect(screen.queryByText(/TEA/)).toBeNull()
  expect(screen.queryByText('Paneer')).toBeNull()
})
