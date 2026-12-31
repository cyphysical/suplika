import { useEffect, useState, type CSSProperties } from 'react'
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { AssistantPanel } from '@/assistant/AssistantPanel'
import { openPage } from '@/assistant/events'
import { AssistantLauncher } from '@/assistant/AssistantLauncher'
import { AppSidebar } from '@/components/app-sidebar'
import { SiteHeader } from '@/components/site-header'
import { ThemeProvider, useTheme } from '@/components/theme-provider'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AppealPage } from './pages/AppealPage'
import { AppealsPage } from './pages/AppealsPage'
import { CitizenPage } from './pages/CitizenPage'
import { CitizensPage } from './pages/CitizensPage'
import { ExecutorPage } from './pages/ExecutorPage'
import { ExecutorsPage } from './pages/ExecutorsPage'
import { LoginPage } from './pages/LoginPage'
import { QuestionsPage } from './pages/QuestionsPage'
import { RequestPage } from './pages/RequestPage'
import { SessionProvider, useSession } from './session'

/**
 * Pages without the assistant, by path prefix. It is on every other page; settings, once they exist, are meant to go
 * here.
 */
const withoutAssistant: string[] = []

export function App() {
  return (
    <ThemeProvider>
      <TooltipProvider delayDuration={300}>
        <SessionProvider>
          <BrowserRouter>
            <SignedIn />
            <ThemedToaster />
          </BrowserRouter>
        </SessionProvider>
      </TooltipProvider>
    </ThemeProvider>
  )
}

/** The sign-in until someone is signed in, then the application. */
function SignedIn() {
  const { login } = useSession()
  return login === undefined ? <LoginPage /> : <Shell />
}

/**
 * The layout of shadcn's dashboard-01 block, a sidebar and a header above each page, with the assistant's panel on the
 * right. The panel sits outside the pages, so it stays open, with its conversation, while the user moves between them.
 */
function Shell() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  // The assistant opens pages it prepared something on.
  useEffect(() => {
    const open = (e: Event) => void navigate((e as CustomEvent<string>).detail)
    window.addEventListener(openPage, open)
    return () => window.removeEventListener(openPage, open)
  }, [navigate])
  // Whether the user keeps the assistant open, across visits.
  const [open, setOpenState] = useState(() => localStorage.getItem('suplika.assistant') !== 'closed')
  const setOpen = (o: boolean) => {
    localStorage.setItem('suplika.assistant', o ? 'open' : 'closed')
    setOpenState(o)
  }
  const available = !withoutAssistant.some((p) => pathname.startsWith(p))

  return (
    <SidebarProvider
      style={
        {
          '--sidebar-width': 'calc(var(--spacing) * 60)',
          '--header-height': 'calc(var(--spacing) * 12)',
        } as CSSProperties
      }
    >
      <AppSidebar variant="inset" />
      {/* min-w-0: may shrink below its content, such as a wide table, which then scrolls on its own. */}
      <SidebarInset className="min-w-0">
        <SiteHeader />
        <main className="flex flex-1 flex-col gap-6 px-4 py-4 md:py-6 lg:px-6">
          <Routes>
            <Route path="/" element={<AppealsPage />} />
            <Route path="/appeals/:id" element={<AppealPage />} />
            <Route path="/appeals/:id/request" element={<RequestPage />} />
            <Route path="/citizens" element={<CitizensPage />} />
            <Route path="/citizens/:id" element={<CitizenPage />} />
            <Route path="/executors" element={<ExecutorsPage />} />
            <Route path="/executors/:id" element={<ExecutorPage />} />
            <Route path="/questions" element={<QuestionsPage />} />
            <Route path="*" element={<p>Сторінку не знайдено.</p>} />
          </Routes>
        </main>
      </SidebarInset>
      {available &&
        (open ? <AssistantPanel onClose={() => setOpen(false)} /> : <AssistantLauncher onOpen={() => setOpen(true)} />)}
    </SidebarProvider>
  )
}

/** Toasts in the user's theme: shadcn's Toaster reads next-themes, which Suplika does not use, so it is passed here. */
function ThemedToaster() {
  const { theme } = useTheme()
  return <Toaster richColors position="top-right" theme={theme} />
}
