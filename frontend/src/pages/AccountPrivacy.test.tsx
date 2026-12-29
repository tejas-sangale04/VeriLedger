import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { apiFetch } from '@/lib/api'
import { DeletionQueue } from './AccountPrivacy'
import { PolicyPage } from './Policies'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

const ticket = { request_id: 'demo', status: 'pending', scope: 'account_and_uploads',
  requested_at: '2026-12-30T00:00:00Z', uid: 'test', email: 'member@example.com' }

it('requires an outcome when closing a review', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(apiFetch).mockResolvedValueOnce([{ ...ticket, status: 'reviewing' }])
    .mockResolvedValueOnce({}).mockResolvedValueOnce([])
  const user = userEvent.setup()
  render(<QueryClientProvider client={new QueryClient()}><DeletionQueue /></QueryClientProvider>)
  const close = await screen.findByText('Close request')
  await user.click(close)
  expect(apiFetch).toHaveBeenCalledTimes(1)
  await user.type(screen.getByRole('textbox'), 'Review complete')
  await user.click(close)
  expect(await screen.findByText('No open requests.')).toBeVisible()
  expect(apiFetch).toHaveBeenCalledWith('/platform/deletion-requests/test', {
    method: 'PUT', body: JSON.stringify({ request_id: 'demo', status: 'closed', note: 'Review complete' }),
  })
})

it('discloses AI use and links to terms without an authenticated session', () => {
  render(<MemoryRouter><PolicyPage kind="privacy" /></MemoryRouter>)
  expect(screen.getByText(/Google Gemini/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Terms of use' })).toHaveAttribute('href', '/terms')
})
