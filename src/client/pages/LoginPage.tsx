import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useSession } from '@/session'

/** Sign-in with the person's DocNet login and password, before any page. For the demo it checks nothing (session.tsx). */
export function LoginPage() {
  const { signIn } = useSession()
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (login.trim() !== '' && password !== '') signIn(login.trim())
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-muted p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-2xl">Супліка</CardTitle>
          <CardDescription>Увійдіть з обліковим записом DocNet</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-2 text-sm font-medium">
              Логін
              <Input
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                autoComplete="username"
                autoFocus
                required
              />
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium">
              Пароль
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <Button type="submit" className="mt-2">
              Увійти
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
