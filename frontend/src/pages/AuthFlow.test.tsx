import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { signInWithEmailAndPassword, type UserCredential } from 'firebase/auth'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { resetPassword, sendOTP, verifyResetOTP } from '@/lib/otp'
import { ForgotPasswordPage } from './ForgotPasswordPage'
import { LoginPage } from './LoginPage'

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('@/lib/firebase', () => ({ auth: {} }))
vi.mock('firebase/auth', () => ({ signInWithEmailAndPassword: vi.fn() }))
vi.mock('@/lib/otp', () => ({ sendOTP: vi.fn(), verifyResetOTP: vi.fn(), resetPassword: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

it.each([true, false])('preserves the sign-in destination for emailVerified=%s', async emailVerified => {
  const user = userEvent.setup()
  vi.mocked(signInWithEmailAndPassword).mockResolvedValue({ user: { emailVerified } } as UserCredential)
  render(
    <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: '/invoices' } }]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/invoices" element={<p>Invoices</p>} />
        <Route path="/signup" element={<p>Verify registration</p>} />
      </Routes>
    </MemoryRouter>,
  )
  await user.type(screen.getByLabelText('Email'), 'Staff@example.com')
  const password = screen.getByLabelText('Password')
  await user.type(password, 'example-password')
  await user.click(screen.getByLabelText('Show password'))
  expect(password).toHaveAttribute('type', 'text')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByText(emailVerified ? 'Invoices' : 'Verify registration')).toBeVisible()
  expect(signInWithEmailAndPassword).toHaveBeenCalledWith({}, 'staff@example.com', 'example-password')
})

it('requires a verified code and matching passwords before resetting', async () => {
  const user = userEvent.setup()
  vi.mocked(sendOTP).mockResolvedValue({ challenge_id: 'challenge', message: 'Code sent' })
  vi.mocked(verifyResetOTP).mockResolvedValueOnce({ verified: false }).mockResolvedValueOnce({ verified: true })
  vi.mocked(resetPassword).mockResolvedValue({ message: 'Updated' })
  const { container } = render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>)
  // jsdom lacks the native dialog methods. Keep this shim local to the rendered dialog.
  const modal = container.querySelector('dialog')!
  modal.showModal = () => { modal.open = true }
  modal.close = () => { modal.open = false }
  await user.type(screen.getByLabelText('Email address'), 'Staff@example.com')
  await user.click(screen.getByRole('button', { name: 'Send verification code' }))
  const first = await screen.findByLabelText('Verification digit 1')
  await user.click(first)
  await user.paste('123456')
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid or expired OTP')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(resetPassword).not.toHaveBeenCalled()
  await user.click(first)
  await user.paste('654321')
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  const dialog = within(await screen.findByRole('dialog'))
  await user.type(dialog.getByLabelText('New password'), 'example123')
  const confirm = dialog.getByLabelText('Confirm password')
  await user.type(confirm, 'example12')
  const submit = dialog.getByRole('button', { name: 'Reset password' })
  expect(submit).toBeDisabled()
  await user.type(confirm, '3')
  await user.click(submit)
  expect(await screen.findByText('Password reset successful')).toBeVisible()
  expect(resetPassword).toHaveBeenCalledWith('staff@example.com', 'challenge', '654321', 'example123')
})
