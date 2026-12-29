import { afterEach, expect, it, vi } from 'vitest'
import { humanCheck } from './captcha'
import { sendOTP, sendSignupOTP } from './otp'

vi.mock('./captcha', () => ({ humanCheck: vi.fn() }))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('sends the signup token once and obtains fresh tokens for resend and reset', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ challenge_id: 'id' }) })
  vi.stubGlobal('fetch', fetcher)
  vi.mocked(humanCheck).mockResolvedValueOnce('resend').mockResolvedValueOnce('reset')
  const email = 'test@example.com'
  await sendSignupOTP(email, 'auth', 'first')
  expect(humanCheck).not.toHaveBeenCalled()
  await sendSignupOTP(email, 'auth')
  await sendOTP(email)
  expect(vi.mocked(humanCheck).mock.calls).toEqual([['signup'], ['forgot-password']])
  expect(fetcher.mock.calls.map(([, init]) => JSON.parse(init.body).captcha_token))
    .toEqual(['first', 'resend', 'reset'])
})

it('does not send OTP requests after cancellation', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  vi.mocked(humanCheck).mockRejectedValueOnce(new Error('cancelled'))
  await expect(sendOTP('test@example.com')).rejects.toThrow('cancelled')
  expect(fetcher).not.toHaveBeenCalled()
})
