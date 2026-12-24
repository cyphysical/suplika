import type { CSSProperties } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router'
import { AppSidebar } from '@/components/app-sidebar'
import { SiteHeader } from '@/components/site-header'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AppealPage } from './pages/AppealPage'
import { AppealsPage } from './pages/AppealsPage'
import { CitizenPage } from './pages/CitizenPage'
import { CitizensPage } from './pages/CitizensPage'

/** The layout of shadcn's dashboard-01 block: a sidebar, and a header above each screen. */
export function App() {
  return (
    <TooltipProvider delayDuration={300}>
      <BrowserRouter>
        <SidebarProvider
          style={
            {
              '--sidebar-width': 'calc(var(--spacing) * 60)',
              '--header-height': 'calc(var(--spacing) * 12)',
            } as CSSProperties
          }
        >
          <AppSidebar variant="inset" />
          <SidebarInset>
            <SiteHeader />
            <main className="flex flex-1 flex-col gap-6 px-4 py-4 md:py-6 lg:px-6">
              <Routes>
                <Route path="/" element={<AppealsPage />} />
                <Route path="/appeals/:id" element={<AppealPage />} />
                <Route path="/citizens" element={<CitizensPage />} />
                <Route path="/citizens/:id" element={<CitizenPage />} />
                <Route path="*" element={<p>Сторінку не знайдено.</p>} />
              </Routes>
            </main>
          </SidebarInset>
        </SidebarProvider>
        <Toaster richColors position="top-right" />
      </BrowserRouter>
    </TooltipProvider>
  )
}
