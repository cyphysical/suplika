import { createContext, useContext, useState, type ReactNode } from 'react'

/**
 * Who is signed in: the DocNet login they entered. For the demo the sign-in checks nothing and keeps only the login,
 * in the browser; the password is dropped. Checking it against DocNet and keeping it safely come with the access model
 * (DECISIONS.md, «Planned»).
 */
interface Session {
  login: string | undefined
  signIn(login: string): void
  signOut(): void
}

const key = 'suplika.login'
const SessionContext = createContext<Session | undefined>(undefined)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [login, setLogin] = useState(() => localStorage.getItem(key) ?? undefined)
  const session: Session = {
    login,
    signIn(l) {
      localStorage.setItem(key, l)
      setLogin(l)
    },
    signOut() {
      localStorage.removeItem(key)
      setLogin(undefined)
    },
  }
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>
}

export function useSession(): Session {
  const s = useContext(SessionContext)
  if (s === undefined) throw new Error('useSession outside SessionProvider')
  return s
}
