import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import { apiFetch } from '@/lib/api'
import { CompanySettingsPage } from './CompanySettingsPage'

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ canEditCompany: true }) }))
vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))

it('loads the signup company and saves its optional details', async () => {
  const profile = { name: 'Pioneer Tools', gstin: '27ABCDE1234F1Z5', address: 'Pune' }
  vi.mocked(apiFetch).mockResolvedValueOnce({ name: profile.name }).mockResolvedValue(profile)
  const user = userEvent.setup()
  render(<QueryClientProvider client={new QueryClient()}><CompanySettingsPage /></QueryClientProvider>)
  expect(await screen.findByDisplayValue(profile.name)).toBeVisible()
  await user.type(screen.getByLabelText(/GSTIN/), profile.gstin.toLowerCase())
  await user.type(screen.getByLabelText(/Company address/), profile.address)
  await user.click(screen.getByRole('button', { name: 'Save company details' }))
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/me/company', {
    method: 'PUT', body: JSON.stringify(profile),
  }))
})
