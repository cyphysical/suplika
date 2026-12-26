import { DownloadIcon, RotateCcwIcon, SearchIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { remult } from 'remult'
import { toast } from 'sonner'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { errorText } from '@/errors'
import { freshSeconds, useRefreshOnOpen } from '@/refreshOnOpen'
import { Provider } from '../../shared/Provider'
import { ProvidersController, type RequestLetter } from '../../shared/ProvidersController'
import { CreateRequestButton } from './CreateRequestButton'

/** How long the dialog waits after the last edit before rendering the PDF again, in milliseconds. */
const renderDelay = 600

/** Renders the letter as a PDF on the server. */
async function renderPdf(letter: RequestLetter): Promise<Blob> {
  const resp = await fetch('/api/letters/request.pdf', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(letter),
  })
  if (!resp.ok) throw new Error(await resp.text())
  return resp.blob()
}

/**
 * A request to a provider about an appeal, in a dialog over the appeal: the department's standard letter, filled from
 * the appeal, to edit beside its PDF. The letter lives in the dialog until it is downloaded or created in DocNet as an
 * unsigned outgoing document; closing the dialog drops it. The provider is given (as the assistant opens it) or picked
 * here.
 */
export function RequestDialog({
  appealId,
  regNumber,
  providerId,
  onProviderChange,
  onClose,
  onCreated,
}: {
  appealId: string
  regNumber?: string | null
  providerId?: string
  onProviderChange: (providerId: string) => void
  onClose: () => void
  onCreated: () => void
}) {
  const [letter, setLetter] = useState<RequestLetter>()
  const [error, setError] = useState<string>()
  const [pdf, setPdf] = useState<string>()
  const [rendering, setRendering] = useState(false)

  // The standard letter for the appeal and the chosen provider; choosing another changes only the addressee.
  useEffect(() => {
    let current = true
    ProvidersController.draft(appealId, providerId)
      .then((l) => current && setLetter((prev) => (prev ? { ...prev, addressee: l.addressee } : l)))
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [appealId, providerId])

  // The PDF, once the edits pause.
  useEffect(() => {
    if (!letter) return
    let current = true
    const timer = setTimeout(() => {
      setRendering(true)
      renderPdf(letter)
        .then((blob) => {
          if (!current) return
          setPdf((old) => {
            if (old) URL.revokeObjectURL(old)
            return URL.createObjectURL(blob)
          })
        })
        .catch((err: unknown) => current && toast.error(`Не вдалося створити PDF: ${errorText(err)}`))
        .finally(() => current && setRendering(false))
    }, renderDelay)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [letter])

  const set = (k: keyof RequestLetter) => (value: string) => setLetter((l) => l && { ...l, [k]: value })

  const redraft = async () => {
    try {
      setLetter(await ProvidersController.draft(appealId, providerId))
    } catch (err) {
      toast.error(errorText(err))
    }
  }

  const fileName = `Запит ${regNumber ?? ''} ${letter?.addressee ?? ''}`.replace(/[\\/:*?"<>|«»]/g, '').trim()

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex h-[92vh] flex-col sm:max-w-[min(96rem,95vw)]">
        <DialogHeader>
          <DialogTitle>Запит до постачальника{regNumber ? ` щодо звернення ${regNumber}` : ''}</DialogTitle>
          <DialogDescription>
            Стандартний текст відділу, заповнений даними звернення. Праворуч — лист у PDF, як його буде створено.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-destructive">Не вдалося підготувати запит: {error}</p>
        ) : (
          <div className="grid min-h-0 flex-1 gap-4 xl:grid-cols-2">
            <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
              <ProviderPicker selected={providerId} onSelect={onProviderChange} />
              {letter && (
                <>
                  <Part label="Адресат">
                    <Input value={letter.addressee} onChange={(e) => set('addressee')(e.target.value)} />
                  </Part>
                  <Part label="Текст (абзаци через порожній рядок)">
                    <Textarea rows={14} value={letter.body} onChange={(e) => set('body')(e.target.value)} />
                  </Part>
                  <Part label="Додаток">
                    <Input value={letter.annex} onChange={(e) => set('annex')(e.target.value)} />
                  </Part>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Part label="Посада підписанта">
                      <Textarea
                        rows={2}
                        value={letter.signerPosition}
                        onChange={(e) => set('signerPosition')(e.target.value)}
                      />
                    </Part>
                    <Part label="Підписант">
                      <Input
                        value={letter.signerName}
                        placeholder="Ім'я ПРІЗВИЩЕ"
                        onChange={(e) => set('signerName')(e.target.value)}
                      />
                    </Part>
                  </div>
                  <Part label="Виконавець і телефон">
                    <Input value={letter.executor} onChange={(e) => set('executor')(e.target.value)} />
                  </Part>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => void redraft()}>
                      <RotateCcwIcon /> Текст за шаблоном
                    </Button>
                    <Button variant="outline" asChild disabled={!pdf}>
                      <a href={pdf} download={`${fileName}.pdf`}>
                        <DownloadIcon /> Завантажити PDF
                      </a>
                    </Button>
                    <CreateRequestButton
                      appealId={appealId}
                      providerId={providerId}
                      letter={letter}
                      regNumber={regNumber}
                      onDone={onCreated}
                    />
                  </div>
                </>
              )}
            </div>
            <div className="min-h-[60vh] overflow-hidden rounded-xl border bg-muted xl:min-h-0">
              {pdf ? (
                <iframe title="Запит, PDF" src={pdf} className={`size-full ${rendering ? 'opacity-60' : ''}`} />
              ) : (
                <p className="p-4 text-sm text-muted-foreground">Готую PDF…</p>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Part({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

/**
 * The provider to write to: those the department writes to most, filtered by name or ЄДРПОУ, and DocNet's directory
 * when they do not have it.
 */
function ProviderPicker({ selected, onSelect }: { selected?: string; onSelect: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [providers, setProviders] = useState<Provider[]>()
  const [reloads, setReloads] = useState(0)
  const [searching, setSearching] = useState(false)

  useEffect(() => {
    let current = true
    const q = query.trim()
    const where = !q
      ? {}
      : /^\d+$/.test(q)
        ? { edrpou: { $contains: q } }
        : { $or: [{ name: { $contains: q } }, { fullName: { $contains: q } }] }
    remult
      .repo(Provider)
      .find({ where, limit: 8 })
      .then((ps) => current && setProviders(ps))
      .catch((err: unknown) => toast.error(errorText(err)))
    return () => {
      current = false
    }
  }, [query, reloads])

  // The department's providers and their counts, from DocNet, in the background.
  useRefreshOnOpen(
    'providers',
    async () => (await ProvidersController.refresh(freshSeconds)).providers,
    () => setReloads((n) => n + 1),
  )

  const searchDocnet = async () => {
    setSearching(true)
    try {
      const found = await ProvidersController.search(query)
      if (found.length === 0) toast.info('У довіднику DocNet таких організацій немає')
      setReloads((n) => n + 1)
    } catch (err) {
      toast.error(errorText(err))
    } finally {
      setSearching(false)
    }
  }

  return (
    <div className="grid gap-1.5 text-sm">
      <span className="text-muted-foreground">Постачальник</span>
      <div className="flex gap-2">
        <Input value={query} placeholder="Назва або ЄДРПОУ" onChange={(e) => setQuery(e.target.value)} />
        <IconButton
          variant="outline"
          label="Шукати в довіднику організацій DocNet"
          icon={<SearchIcon />}
          disabled={searching || query.trim().length < 2}
          onClick={() => void searchDocnet()}
        />
      </div>
      <ul className="divide-y rounded-md border">
        {providers?.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-muted ${p.id === selected ? 'bg-muted font-medium' : ''}`}
              onClick={() => onSelect(p.id)}
            >
              <span>
                {p.name}
                {p.edrpou && <span className="ml-2 text-muted-foreground">ЄДРПОУ {p.edrpou}</span>}
              </span>
              <span className="shrink-0 text-muted-foreground">
                {p.requestCount > 0 ? `запитів: ${p.requestCount}` : 'ще не писали'}
              </span>
            </button>
          </li>
        ))}
        {providers?.length === 0 && (
          <li className="px-3 py-1.5 text-muted-foreground">Немає; пошукайте в довіднику DocNet</li>
        )}
      </ul>
    </div>
  )
}
