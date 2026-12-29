import { humanCheck } from './captcha'

const API_URL = (
  import.meta.env.VITE_API_URL ?? ''
).replace(/\/$/, '')

interface SendOTPResponse {
  message: string
  challenge_id: string
}

interface ResetPasswordResponse {
  message: string
}

interface VerifySignupResponse {
  message: string
}

async function post<T>(
  endpoint: string,
  body: object,
  token?: string
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  const response = await fetch(`${API_URL}${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })

  const data = await response.json().catch(() => null)

  if (!response.ok) {
    throw new Error(
      typeof data?.detail === 'string'
        ? data.detail
        : data?.error?.message ||
          'Something went wrong. Please try again.'
    )
  }

  return data as T
}

// Forgot password
export async function sendOTP(email: string) {
  return post<SendOTPResponse>('/otp/send', {
    email,
    purpose: 'forgot-password',
    captcha_token: await humanCheck('forgot-password'),
  })
}

export function verifyResetOTP(email: string, challengeId: string, otp: string) {
  return post<{ verified: boolean }>('/otp/verify-reset', {
    email,
    challenge_id: challengeId,
    otp,
  })
}

// Reset password
export function resetPassword(
  email: string,
  challengeId: string,
  otp: string,
  newPassword: string
) {
  return post<ResetPasswordResponse>(
    '/otp/reset-password',
    {
      email,
      challenge_id: challengeId,
      otp,
      new_password: newPassword,
    }
  )
}

// Send signup OTP
export async function sendSignupOTP(
  email: string,
  token: string,
  verification?: string
) {
  return post<SendOTPResponse>(
    '/otp/send',
    {
      email,
      purpose: 'signup',
      captcha_token: verification ?? await humanCheck('signup'),
    },
    token
  )
}

// Verify signup OTP
export function verifySignupOTP(
  challengeId: string,
  otp: string,
  token: string,
  industry: string,
  companyName: string,
  invitationCode: string | undefined,
  acceptedPolicy: string
) {
  return post<VerifySignupResponse>(
    '/otp/verify-signup',
    {
      challenge_id: challengeId,
      otp,
      accepted_policy: acceptedPolicy,
      ...(invitationCode ? { invitation_code: invitationCode.trim() } : { industry, company_name: companyName.trim() }),
    },
    token
  )
}