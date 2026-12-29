import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { apiFetch } from '@/lib/api'
import { UploadLimitManager } from './UploadLimitManager'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))

test('looks up usage before raising the account total', async () => {
  const user = userEvent.setup()
  vi.mocked(apiFetch).mockResolvedValueOnce({ registered_emails: 1, emails: ['staff@example.com'] }).mockResolvedValueOnce({ used: 2, limit: 2 }).mockResolvedValueOnce({ used: 2, limit: 5 })
  render(<QueryClientProvider client={new QueryClient()}><UploadLimitManager /></QueryClientProvider>)
  expect(await screen.findByText('1')).toBeVisible()
  expect(apiFetch).toHaveBeenCalledWith('/analytics/registrations')
  const email = 'staff@example.com'
  await user.click(screen.getByText('View email addresses'))
  expect(screen.getByText(email)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Check limit for ' + email }))
  expect(screen.getByLabelText('Account email')).toHaveValue(email)
  await screen.findByText(/used 2 of 2/)
  await user.type(screen.getByLabelText('New total upload limit'), '5')
  await user.click(screen.getByText('Increase limit'))
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/upload-limits', {
    method: 'PUT', body: JSON.stringify({ email, limit: 5 }),
  }))
})
