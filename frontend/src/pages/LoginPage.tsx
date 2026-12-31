import { Spinner } from '@/components/Loading'
import { signInWithEmailAndPassword } from 'firebase/auth'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'

import { useAuth } from '@/auth/AuthProvider'
import { AuthHeading, AuthLayout } from '@/components/AuthLayout'
import { PasswordInput } from '@/components/PasswordInput'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { auth } from '@/lib/firebase'

// Only the local emulator has these users, so the shortcuts never show against real Firebase.
const DEMO_USERS = import.meta.env.VITE_USE_AUTH_EMULATOR === 'true' ? ['staff', 'manager', 'admin'] : []

export function LoginPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const from = (location.state as { from?: string } | null)?.from ?? '/'
  if (user && !user.emailVerified) {
    return <Navigate to="/signup" replace />
  }

  if (user) {
    return <Navigate to={from} replace />
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)

    try {
      const credential =
        await signInWithEmailAndPassword(
          auth,
          email.trim().toLowerCase(),
          password
        )

      if (!credential.user.emailVerified) {
        navigate('/signup', { replace: true })
        return
      }

      navigate(from, { replace: true })

    } catch {
      setError('Email or password is incorrect.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <AuthHeading title="Welcome back">Sign in to your VeriLedger workspace.</AuthHeading>
      <form onSubmit={onSubmit} className="grid gap-5">
        <div className="grid gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" required className="h-10"
            placeholder="name@company.com" value={email} onChange={e => setEmail(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="password">Password</Label>
            <Link to="/forgot-password" className="text-[13px] font-medium text-brand hover:underline">
              Forgot password?
            </Link>
          </div>
          <PasswordInput id="password" autoComplete="current-password" required
            visible={showPassword} onToggle={() => setShowPassword(s => !s)}
            value={password} onChange={e => setPassword(e.target.value)} />
        </div>
        {error && (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={submitting} size="lg" className="w-full">
          {submitting && <Spinner />}
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted-foreground">
        Don't have an account?{' '}
        <Link to="/signup" className="font-semibold text-brand hover:underline">Sign up</Link>
      </p>

      {DEMO_USERS.length > 0 && (
        <div className="mt-8 border-t pt-4">
          <p className="mb-2 text-xs text-muted-foreground">Local demo accounts (fills the form)</p>
          <div className="flex gap-2">
            {DEMO_USERS.map((u) => (
              <Button
                key={u}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEmail(`${u}@invoiceflow.test`)
                  setPassword('password123')
                }}
              >
                {u}
              </Button>
            ))}
          </div>
        </div>
      )}
    </AuthLayout>
  )
}
