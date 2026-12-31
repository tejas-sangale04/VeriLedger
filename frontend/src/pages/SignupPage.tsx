import { LoadingScreen, Spinner } from '@/components/Loading'
import {
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth'

import {
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react'

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ClipboardEvent,
} from 'react'

import { Link, Navigate } from 'react-router-dom'

import { useAuth } from '@/auth/AuthProvider'
import { IndustrySelect } from '@/components/IndustrySelect'
import { AuthHeading, AuthLayout } from '@/components/AuthLayout'
import { PasswordInput } from '@/components/PasswordInput'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { policyVersion } from './Policies'
import { humanCheck } from '@/lib/captcha'
import { auth } from '@/lib/firebase'
import {
  sendSignupOTP,
  verifySignupOTP,
} from '@/lib/otp'

export function SignupPage() {
  const { user, loading: authLoading } = useAuth()

  const [step, setStep] = useState<
    'register' | 'verify' | 'success'
  >('register')

  const [accepted, setAccepted] = useState(false)
  const agreement = (
    <div className="grid gap-2 border-t pt-4 text-[13px] leading-5">
      {!accepted && <p className="text-muted-foreground">Public beta. Use sample invoices and verify all results.</p>}
      <div className="flex items-start gap-2">
        <input type="checkbox" id="agreement" required checked={accepted} className="mt-0.5 size-4 shrink-0 accent-brand"
          onChange={event => setAccepted(event.target.checked)} />
        <label htmlFor="agreement">{accepted ? 'Terms accepted and privacy policy acknowledged' : <>I agree to the <Link className="text-brand underline underline-offset-2" to="/terms" target="_blank" rel="noopener">Terms of use</Link> and acknowledge the <Link className="text-brand underline underline-offset-2" to="/privacy" target="_blank" rel="noopener">Privacy policy</Link>.</>}</label>
      </div>
    </div>
  )

  const [joining, setJoining] = useState(false)
  const [invitationCode, setInvitationCode] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [industry, setIndustry] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] =
    useState('')

  const [showPassword, setShowPassword] = useState(false)

  const [showConfirmPassword, setShowConfirmPassword] =
    useState(false)

  const [otp, setOtp] = useState<string[]>(
    Array(6).fill('')
  )

  const [challengeId, setChallengeId] = useState('')
  const [countdown, setCountdown] = useState(0)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const otpRefs = useRef<(HTMLInputElement | null)[]>([])

  // Resume an unfinished email verification
  useEffect(() => {
    if (user && !user.emailVerified) {
      setEmail(user.email ?? '')
      setStep('verify')
    }
  }, [user])

  // Resend countdown
  useEffect(() => {
    if (countdown <= 0) return

    const timer = window.setTimeout(() => {
      setCountdown((previous) => previous - 1)
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [countdown])

  // Focus first OTP box
  useEffect(() => {
    if (step === 'verify' && challengeId) {
      otpRefs.current[0]?.focus()
    }
  }, [step, challengeId])

  // Send signup verification code
  async function requestOTP(verification?: string) {
    const currentUser = auth.currentUser

    if (!currentUser || !currentUser.email) {
      setError('Please create your account first.')
      return
    }

    setLoading(true)
    setError(null)
    setMessage(null)

    try {
      const token = await currentUser.getIdToken()

      const response = await sendSignupOTP(
        currentUser.email,
        token,
        verification
      )

      setChallengeId(response.challenge_id)
      setOtp(Array(6).fill(''))
      setCountdown(60)
      setMessage('Verification code sent to your email.')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to send verification code.'
      )
    } finally {
      setLoading(false)
    }
  }

  // Create Firebase account
  async function handleSignup(e: FormEvent) {
    e.preventDefault()
    setError(null)

    if (!joining && !companyName.trim()) {
      setError('Please enter your company name.')
      return
    }

    if (!name.trim()) {
      setError('Please enter your full name.')
      return
    }

    if (password.length < 6 || password.length > 128) {
      setError('Password must contain 6 to 128 characters.')
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setLoading(true)

    try {
      if (!accepted) return
      const verification = await humanCheck('signup')
      const credential =
        await createUserWithEmailAndPassword(
          auth,
          email.trim().toLowerCase(),
          password
        )

      setStep('verify')
      setPassword('')
      setConfirmPassword('')

      await updateProfile(credential.user, {
        displayName: name.trim(),
      })

      await requestOTP(verification)

    } catch (err) {
      const code = (err as { code?: string }).code

      if (code === 'auth/email-already-in-use') {
        setError(
          'An account already exists. Please sign in to continue.'
        )
      } else if (code === 'auth/invalid-email') {
        setError('Please enter a valid email address.')
      } else if (code === 'auth/weak-password') {
        setError('Please choose a stronger password.')
      } else if (code === 'auth/operation-not-allowed') {
        setError('Email registration is currently unavailable.')
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to create account.'
        )
      }
    } finally {
      setLoading(false)
    }
  }

  // Handle OTP digits
  function handleOtpChange(index: number, value: string) {
    const digits = value.replace(/\D/g, '')

    if (!digits) {
      setOtp((previous) =>
        previous.map((digit, i) =>
          i === index ? '' : digit
        )
      )
      return
    }

    const nextOtp = [...otp]

    digits
      .slice(0, 6 - index)
      .split('')
      .forEach((digit, offset) => {
        nextOtp[index + offset] = digit
      })

    setOtp(nextOtp)
    setError(null)

    otpRefs.current[
      Math.min(index + digits.length, 5)
    ]?.focus()
  }

  // Handle OTP paste
  function handleOtpPaste(
    e: ClipboardEvent<HTMLInputElement>
  ) {
    e.preventDefault()

    const pasted = e.clipboardData
      .getData('text')
      .replace(/\D/g, '')
      .slice(0, 6)

    if (!pasted) return

    const nextOtp = Array(6).fill('')

    pasted.split('').forEach((digit, index) => {
      nextOtp[index] = digit
    })

    setOtp(nextOtp)
    setError(null)

    otpRefs.current[
      Math.min(pasted.length, 5)
    ]?.focus()
  }

  // Verify signup OTP
  async function handleVerifyOTP(e: FormEvent) {
    e.preventDefault()
    setError(null)

    if (!accepted) return
    const code = otp.join('')

    if (!/^\d{6}$/.test(code)) {
      setError('Please enter a valid six-digit code.')
      return
    }

    if (!challengeId) {
      setError('Please request a verification code first.')
      return
    }

    const currentUser = auth.currentUser

    if (!currentUser) {
      setError('Your session has expired. Please sign in again.')
      return
    }

    setLoading(true)

    try {
      const token = await currentUser.getIdToken()

      await verifySignupOTP(
        challengeId,
        code,
        token,
        industry,
        companyName,
        joining ? invitationCode : undefined,
        policyVersion
      )

      // Refresh Firebase verification status
      await currentUser.reload()

      // Refresh token to obtain updated claims
      await currentUser.getIdToken(true)

      setOtp(Array(6).fill(''))
      setChallengeId('')
      setCountdown(0)
      setMessage(null)

      // End registration session
      await signOut(auth)

      setStep('success')

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to verify your email.'
      )
    } finally {
      setLoading(false)
    }
  }

  async function cancelRegistration() {
    setLoading(true)

    try {
      await signOut(auth)

      setStep('register')
      setIndustry('')
      setName('')
      setEmail('')
      setPassword('')
      setConfirmPassword('')
      setOtp(Array(6).fill(''))
      setChallengeId('')
      setCountdown(0)
      setError(null)
      setMessage(null)
    } catch {
      setError('Unable to sign out. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const workspaceFields = (
    <>
      <div role="group" aria-label="Company access" className="flex rounded-lg border bg-muted p-1 text-[13px]">
        {['Create a company', 'Join a company'].map((label, index) => (
          <button key={label} type="button" disabled={loading} aria-pressed={joining === Boolean(index)}
            className="min-h-9 flex-1 rounded-md px-2 py-1.5 font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:text-accent-foreground aria-pressed:shadow-xs"
            onClick={() => setJoining(Boolean(index))}>{label}</button>
        ))}
      </div>
      {joining ? (
        <div className="grid gap-2">
          <Label htmlFor="invitation">Invitation code</Label>
          <Input id="invitation" value={invitationCode} required minLength={32} maxLength={32}
            title="Paste the 32-character code from your invitation" disabled={loading}
            onChange={event => setInvitationCode(event.target.value.trim())} />
          <p className="text-xs text-muted-foreground">Use the email address your admin invited. Your company, industry and role are assigned automatically.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="company-name">Company name</Label>
            <Input id="company-name" autoComplete="organization" maxLength={120} required
              placeholder="Company name" value={companyName} disabled={loading}
              onChange={e => setCompanyName(e.target.value)} pattern=".*\S.*" />
            <p className="text-xs leading-4 text-muted-foreground">You’ll be the workspace administrator.</p>
          </div>
          <IndustrySelect value={industry} onChange={setIndustry} disabled={loading} />
        </div>
      )}
    </>
  )

  if (authLoading) return <LoadingScreen />

  if (
    user?.emailVerified &&
    step === 'register' &&
    !loading
  ) {
    return <Navigate to="/" replace />
  }

  return (
    <AuthLayout wide={step !== 'success'}>
      {/* STEP 1: Registration */}
      {step === 'register' && (
        <>
          <AuthHeading title="Create your account">Create a workspace or join your team with an invitation.</AuthHeading>

          <form
            onSubmit={handleSignup}
            className="grid grid-cols-1 gap-4 [&_input:not([type=checkbox])]:h-10 [&_select]:h-10"
          >
            {workspaceFields}
            <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
              {/* Full name */}
              <div className="grid gap-2">
                <Label htmlFor="name">Full name</Label>

                <Input
                  id="name"
                  type="text"
                  autoComplete="name"
                  placeholder="Full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={loading}
                  maxLength={100}
                  required
                />
              </div>

              {/* Email */}
              <div className="grid gap-2">
                <Label htmlFor="email">Email address</Label>

                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={loading}
                  required
                />
              </div>

              {/* Password */}
              <div className="grid gap-2">
                <Label htmlFor="password">Password</Label>

                <PasswordInput
                  id="password" autoComplete="new-password" required disabled={loading}
                  minLength={6} maxLength={128} placeholder="At least 6 characters"
                  value={password} onChange={e => setPassword(e.target.value)}
                  visible={showPassword} onToggle={() => setShowPassword(s => !s)}
                />
              </div>

              {/* Confirm password */}
              <div className="grid gap-2">
                <Label htmlFor="confirm-password">
                  Confirm password
                </Label>

                <PasswordInput
                  id="confirm-password" autoComplete="new-password" required disabled={loading}
                  toggleLabel="confirm password" placeholder="Re-enter password"
                  value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}
                  visible={showConfirmPassword} onToggle={() => setShowConfirmPassword(s => !s)}
                />

                {confirmPassword && (
                  <p
                    className={`text-xs ${
                      password === confirmPassword
                        ? 'text-success'
                        : 'text-destructive'
                    }`}
                  >
                    {password === confirmPassword
                      ? 'Passwords match.'
                      : 'Passwords do not match.'}
                  </p>
                )}
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
              >
                {error}
              </p>
            )}

            {agreement}
            <Button
              type="submit"
              disabled={
                !accepted ||
                loading ||
                password.length < 6 ||
                password !== confirmPassword
              }
              className="h-10 w-full"
            >
              {loading && (
                <Spinner />
              )}

              {loading
                ? 'Creating account…'
                : 'Create account'}
            </Button>
          </form>

          <div className="mt-5 text-sm text-muted-foreground">
            Already have an account?{' '}

            <Link
              to="/login"
              className="font-semibold text-brand hover:underline"
            >
              Sign in
            </Link>
          </div>
        </>
      )}

      {/* STEP 2: Email verification */}
      {step === 'verify' && (
        <>
          <AuthHeading title="Verify your email">Enter the six-digit code for <strong className="font-medium text-foreground">{email}</strong>.</AuthHeading>

          <form
            onSubmit={handleVerifyOTP}
            className="grid grid-cols-1 gap-5"
          >
            {workspaceFields}
            <div className="grid gap-3">
              <Label id="signup-otp-label">
                Verification code
              </Label>

              <div
                role="group"
                aria-labelledby="signup-otp-label"
                className="grid grid-cols-6 gap-2"
              >
                {otp.map((digit, index) => (
                  <Input
                    key={index}
                    ref={(element) => {
                      otpRefs.current[index] = element
                    }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={
                      index === 0
                        ? 'one-time-code'
                        : 'off'
                    }
                    aria-label={`Verification digit ${index + 1}`}
                    maxLength={index === 0 ? 6 : 1}
                    placeholder="0"
                    value={digit}
                    disabled={loading || !challengeId}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) =>
                      handleOtpChange(
                        index,
                        e.target.value
                      )
                    }
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Backspace' &&
                        !otp[index] &&
                        index > 0
                      ) {
                        otpRefs.current[index - 1]?.focus()
                      }
                    }}
                    onPaste={handleOtpPaste}
                    className="h-12 px-0 text-center text-xl font-semibold tabular-nums md:text-xl"
                  />
                ))}
              </div>

              <p className="text-xs text-muted-foreground">
                The verification code expires in 5 minutes.
              </p>
            </div>

            {message && (
              <p
                role="status"
                className="rounded-md border border-brand/20 bg-brand/5 p-3 text-sm text-brand"
              >
                {message}
              </p>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
              >
                {error}
              </p>
            )}

            {agreement}
            <Button
              type="submit"
              disabled={
                !accepted ||
                loading ||
                !challengeId ||
                otp.join('').length !== 6
              }
              className="h-10 w-full"
            >
              {loading && (
                <Spinner />
              )}

              {loading
                ? 'Please wait…'
                : 'Verify email'}
            </Button>

            <div className="text-center text-sm text-muted-foreground">
              Didn't receive the code?{' '}

              <button
                type="button"
                disabled={countdown > 0 || loading}
                onClick={() => requestOTP()}
                className="font-semibold text-brand hover:underline disabled:opacity-50"
              >
                {countdown > 0
                  ? `Resend in ${countdown}s`
                  : challengeId
                    ? 'Resend code'
                    : 'Send code'}
              </button>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={cancelRegistration}
              className="flex items-center justify-center gap-2 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
              Use a different account
            </button>
          </form>
        </>
      )}

      {/* STEP 3: Verification successful */}
      {step === 'success' && (
        <div>
          <div className="mb-4 text-success">
            <CheckCircle2 className="size-8" />
          </div>

          <h1 className="text-2xl font-semibold tracking-tight">
            Email verified successfully
          </h1>

          <p className="mt-3 text-sm text-muted-foreground">
            Your account has been created and your email
            has been verified.
          </p>

          <p className="mt-2 text-sm text-muted-foreground">
            {joining ? 'Sign in to access your team workspace.' : 'Sign in to manage your company and invite employees.'}
          </p>

          <Button asChild className="mt-6 h-10 w-full">
            <Link to="/login">
              Continue to sign in
            </Link>
          </Button>
        </div>
      )}

    </AuthLayout>
  )
}