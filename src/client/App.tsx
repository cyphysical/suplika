import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { Toaster } from '@/components/ui/sonner'
import { AppealPage } from './pages/AppealPage'
import { AppealsPage } from './pages/AppealsPage'

export function App() {
  return (
    <BrowserRouter>
      <div className="mx-auto max-w-7xl space-y-6 p-6">
        <header className="flex items-baseline gap-3 border-b pb-4">
          <Link to="/" className="text-xl font-semibold">
            Супліка
          </Link>
          <span className="text-muted-foreground">Звернення громадян</span>
        </header>
        <main>
          <Routes>
            <Route path="/" element={<AppealsPage />} />
            <Route path="/appeals/:id" element={<AppealPage />} />
            <Route path="*" element={<p>Сторінку не знайдено.</p>} />
          </Routes>
        </main>
      </div>
      <Toaster richColors position="top-right" />
    </BrowserRouter>
  )
}
