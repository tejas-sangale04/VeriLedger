import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { apiFetch } from '@/lib/api'
import { TeamInvitations } from './TeamInvitations'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
afterEach(() => { cleanup(); vi.resetAllMocks() })

it('invites a manager and can revoke their pending invitation', async () => {
  const member = { email: 'employee@example.com', role: 'manager' }
  const api = vi.mocked(apiFetch)
  api.mockResolvedValueOnce([]).mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce([{ ...member, id: 'invite', expires_at: '2027-01-01T00:00:00Z' }])
    .mockResolvedValue([])
  const user = userEvent.setup()
  render(<QueryClientProvider client={new QueryClient()}><TeamInvitations /></QueryClientProvider>)
  await user.type(screen.getByLabelText('Work email'), member.email)
  await user.selectOptions(screen.getByRole('combobox'), member.role)
  await user.click(screen.getByRole('button', { name: 'Send invitation' }))
  expect(api).toHaveBeenCalledWith('/admin/invitations', { method: 'POST', body: JSON.stringify(member) })
  expect(await screen.findByText(member.email)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Revoke' }))
  await waitFor(() => expect(api).toHaveBeenCalledWith('/admin/invitations/invite', { method: 'DELETE' }))
})
