import { ArrowLeftIcon, DownloadIcon, RotateCcwIcon, SearchIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { remult } from 'remult'
import { toast } from 'sonner'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { errorText } from '@/errors'
import { freshSeconds, useRefreshOnOpen } from '@/refreshOnOpen'
import { Appeal } from '../../shared/Appeal'
import { Provider } from '../../shared/Provider'
import { ProvidersController, type RequestLetter } from '../../shared/ProvidersController'
import { CreateRequestButton } from './CreateRequestButton'

/** How long the page waits after the last edit before rendering the PDF again, in milliseconds. */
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
 * A request to a provider about an appeal: the department's standard letter, filled from the appeal, to edit beside its
 * PDF. The letter lives in the page until it is downloaded or created in DocNet as an unsigned outgoing document. The provider comes
 * from the address (?provider=, as the assistant opens it) or is picked here.
 */
export function RequestPage() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const providerId = params.get('provider') ?? undefined
  const [appeal, setAppeal] = useState<Appeal | null>()
  const [letter, setLetter] = useState<RequestLetter>()
  const [error, setError] = useState<string>()
  const [pdf, setPdf] = useState<string>()
  const [rendering, setRendering] = useState(false)

  useEffect(() => {
    let current = true
    remult
      .repo(Appeal)
      .findId(id)
      .then((a) => current && setAppeal(a ?? null))
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [id])

  // The standard letter for the appeal and the chosen provider; choosing another changes only the addressee.
  useEffect(() => {
    let current = true
    ProvidersController.draft(id, providerId)
      .then((l) => current && setLetter((prev) => (prev ? { ...prev, addressee: l.addressee } : l)))
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [id, providerId])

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
      setLetter(await ProvidersController.draft(id, providerId))
    } catch (err) {
      toast.error(errorText(err))
    }
  }

  const back = (
    <Link
      to={`/appeals/${id}`}
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeftIcon className="size-4" /> До звернення
    </Link>
  )

  if (error) {
    return (
      <div className="space-y-4">
        {back}
        <p className="text-destructive">Не вдалося завантажити: {error}</p>
      </div>
    )
  }
  if (appeal === null) {
    return (
      <div className="space-y-4">
        {back}
        <p>Звернення не знайдено.</p>
      </div>
    )
  }

  const fileName = `Запит ${appeal?.regNumber ?? ''} ${letter?.addressee ?? ''}`.replace(/[\\/:*?"<>|«»]/g, '').trim()

  return (
    <div className="space-y-4">
      {back}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>
              Запит до постачальника{appeal?.regNumber ? ` щодо звернення ${appeal.regNumber}` : ''}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ProviderPicker selected={providerId} onSelect={(p) => setParams({ provider: p })} />
            {letter && (
              <>
                <Part label="Адресат">
                  <Input value={letter.addressee} onChange={(e) => set('addressee')(e.target.value)} />
                </Part>
                <Part label="Текст (абзаци через порожній рядок)">
                  <Textarea rows={16} value={letter.body} onChange={(e) => set('body')(e.target.value)} />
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
                    appealId={id}
                    providerId={providerId}
                    letter={letter}
                    regNumber={appeal?.regNumber}
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>
        <div className="min-h-[80vh] overflow-hidden rounded-xl border bg-muted">
          {pdf ? (
            <iframe
              title="Запит, PDF"
              src={pdf}
              className={`size-full min-h-[80vh] ${rendering ? 'opacity-60' : ''}`}
            />
          ) : (
            <p className="p-4 text-sm text-muted-foreground">Готую PDF…</p>
          )}
        </div>
      </div>
    </div>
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
