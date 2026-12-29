import { useQueryClient } from '@tanstack/react-query'

import {
  onIdTokenChanged,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth'

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import type { Role } from '@/lib/api'
import { auth } from '@/lib/firebase'

interface AuthState {
  user: User | null
  role: Role | null
  canEditCompany: boolean
  loading: boolean
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({
  children,
}: {
  children: ReactNode
}) {
  const [user, setUser] = useState<User | null>(null)
  const [role, setRole] = useState<Role | null>(null)
  const [loading, setLoading] = useState(true)

  const queryClient = useQueryClient()
  const [canEditCompany, setCanEditCompany] = useState(false)
  const [workspaceRevision, setWorkspaceRevision] = useState(0)
  const userWasVerified = useRef(false)
  const lastWorkspace = useRef<string | null>(null)
  const lastUid = useRef<string | null>(null)

  useEffect(() => {
    let active = true
    let revision = 0

    const unsubscribe = onIdTokenChanged(
      auth,
      async (next) => {

        const currentRevision = ++revision

        const uid = next?.uid ?? null

        if (uid !== lastUid.current) {
          queryClient.clear()
          setCanEditCompany(false)
          setLoading(true)
          setRole(null)
        }

        lastUid.current = uid

        try {
          let nextWorkspace = uid
          let nextRole: Role | null = null

          if (next) {
            const { claims } =
              await next.getIdTokenResult()
            if (typeof claims.company_id === 'string') nextWorkspace = claims.company_id

            if (
              claims.role === 'staff' ||
              claims.role === 'manager' ||
              claims.role === 'admin'
            ) {
              nextRole = claims.role
            }
          }

          if (
            !active ||
            currentRevision !== revision
          ) {
            return
          }

          if (nextWorkspace !== lastWorkspace.current) {
            queryClient.clear()
            if (userWasVerified.current && lastWorkspace.current && nextWorkspace) {
              setWorkspaceRevision(value => value + 1)
            }
            lastWorkspace.current = nextWorkspace
          }
          userWasVerified.current = next?.emailVerified ?? false
          setUser(next)
          setRole(nextRole)
          setCanEditCompany(nextRole === "admin" || (!!uid && uid === nextWorkspace))

        } catch {
          if (
            active &&
            currentRevision === revision
          ) {
            setUser(next)
            setCanEditCompany(false)
            setRole(null)
          }
        } finally {
          if (
            active &&
            currentRevision === revision
          ) {
            setLoading(false)
          }
        }
      }
    )

    return () => {
      active = false
      unsubscribe()
    }
  }, [queryClient])

  return (
    <AuthContext.Provider
      key={workspaceRevision}
      value={{
        user,
        canEditCompany,
        role,
        loading,
        signOut: () => fbSignOut(auth),
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)

  if (!ctx) {
    throw new Error(
      'useAuth must be used inside <AuthProvider>'
    )
  }

  return ctx
}