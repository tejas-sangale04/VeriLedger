import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { apiFetch } from '@/lib/api'
import { PlatformPage } from './PlatformPage'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('./AccountPrivacy', () => ({ DeletionQueue: () => null }))
vi.mock('./invoices/UploadLimitManager', () => ({ UploadLimitManager: () => null }))

it('updates daily limits separately from emergency switches', async () => {
  const user = userEvent.setup()
  const controls = {
    ...Object.fromEntries(['ai', 'registrations', 'uploads', 'emails', 'reprocessing']
      .map(key => [key, { enabled: true, limit: 100 }])),
    revision: 0, budget_inr: 20,
  }
  const snapshot = { controls, date: '2026-12-29', usage: { ai: 10, metered: 9 } }
  const updated = { ...controls, revision: 1, budget_inr: 25 }
  const paused = { ...updated, ai: { enabled: false, limit: 100 } }
  vi.mocked(apiFetch).mockResolvedValueOnce(snapshot)
    .mockResolvedValueOnce({ ...snapshot, controls: updated })
    .mockResolvedValueOnce({ ...snapshot, controls: { ...paused, revision: 2 } })
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  const qc = new QueryClient()
  const { unmount } = render(<QueryClientProvider client={qc}><PlatformPage /></QueryClientProvider>)
  const threshold = await screen.findByLabelText('Daily AI threshold (INR)')
  expect(screen.getByText(/pending or missing/)).toBeVisible()
  await user.clear(threshold)
  await user.type(threshold, '25')
  await user.click(screen.getByText('Save limits'))
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/platform', {
    method: 'PUT', body: JSON.stringify({ ...controls, budget_inr: 25 }),
  }))
  await user.click(screen.getByRole('button', { name: 'Pause Veriagent requests' }))
  expect(await screen.findByText('Paused')).toBeVisible()
  expect(apiFetch).toHaveBeenCalledWith('/platform', { method: 'PUT', body: JSON.stringify(paused) })
  confirm.mockRestore()
  unmount()
  qc.clear()
})
