import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { SignupPage } from './SignupPage'
import { verifySignupOTP } from '@/lib/otp'

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ user: null, loading: false }) }))
vi.mock('@/lib/firebase', () => ({
  auth: { currentUser: { email: 'member@example.com', reload: vi.fn(), getIdToken: async () => 'token' } },
}))
vi.mock('firebase/auth', () => ({
  createUserWithEmailAndPassword: async () => ({ user: {} }), updateProfile: vi.fn(), signOut: vi.fn(),
}))
vi.mock('@/lib/captcha', () => ({ humanCheck: async () => 'captcha-token' }))
vi.mock('@/lib/otp', () => ({
  sendSignupOTP: async () => ({ challenge_id: 'test-challenge' }), verifySignupOTP: vi.fn(),
}))
afterEach(cleanup)

it('joins with the invitation and separate verification code', async () => {
  const user = userEvent.setup()
  render(<MemoryRouter><SignupPage /></MemoryRouter>)
  expect(screen.getByLabelText('Company name')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Join a company' }))
  expect(screen.queryByLabelText('Company industry')).toBeNull()
  for (const [label, value] of Object.entries({
    'Full name': 'Employee', 'Email address': 'member@example.com', 'Invitation code': 'A'.repeat(32),
    Password: 'test-password', 'Confirm password': 'test-password',
  })) await user.type(screen.getByLabelText(label), value)
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled()
  expect(screen.getByText(/Use sample invoices/)).toBeVisible()
  await user.click(screen.getByRole('checkbox'))
  expect(screen.queryByText(/Use sample invoices/)).toBeNull()
  expect(screen.queryByRole('link', { name: 'Privacy policy' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Create account' }))
  await user.click(await screen.findByLabelText('Verification digit 1'))
  await user.paste('123456')
  await user.click(screen.getByRole('button', { name: 'Verify email' }))
  expect(await screen.findByText(/Sign in to access your team/)).toBeVisible()
  expect(verifySignupOTP).toHaveBeenCalledWith('test-challenge','123456','token','','','A'.repeat(32),'beta-v1')
})
