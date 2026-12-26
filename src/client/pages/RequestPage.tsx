import { ArrowLeftIcon, CheckIcon, ChevronsUpDownIcon, DownloadIcon, RotateCcwIcon, SearchIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { remult } from 'remult'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { errorText } from '@/errors'
import { freshSeconds, useRefreshOnOpen } from '@/refreshOnOpen'
import { Provider } from '../../shared/Provider'
import { Appeal } from '../../shared/Appeal'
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
 * A request to a provider about an appeal, on a page of its own beside the assistant: the department's standard letter,
 * filled from the appeal, to edit beside its PDF. The letter lives in the page until it is downloaded or created in
 * DocNet as an unsigned outgoing document; leaving the page drops it. The provider comes from the address (?provider=,
 * as the assistant opens it) or is picked here. Once created, the page returns to the appeal's requests.
 */
export function RequestPage() {
  const { id: appealId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const providerId = params.get('provider') ?? undefined
  const navigate = useNavigate()
  const [regNumber, setRegNumber] = useState<string | null>()

  useEffect(() => {
    let current = true
    remult
      .repo(Appeal)
      .findId(appealId)
      .then((a) => current && setRegNumber(a?.regNumber ?? null))
      .catch(() => current && setRegNumber(null))
    return () => {
      current = false
    }
  }, [appealId])

  const onProviderChange = (p: string) => setParams({ provider: p }, { replace: true })
  const toRequests = `/appeals/${appealId}?tab=requests`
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
    <div className="flex h-[calc(100vh-var(--header-height)-3rem)] min-h-[40rem] flex-col gap-4">
      <Link
        to={toRequests}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" /> До звернення
      </Link>
      <div>
        <h1 className="text-lg font-semibold">
          Запит до постачальника{regNumber ? ` щодо звернення ${regNumber}` : ''}
        </h1>
        <p className="text-sm text-muted-foreground">
          Стандартний текст відділу, заповнений даними звернення. Праворуч — лист у PDF, як його буде створено.
        </p>
      </div>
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
                    onDone={() => void navigate(toRequests)}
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
 * The provider to write to, as one field: it shows the chosen provider and opens a search over those the department
 * writes to most, by name or ЄДРПОУ, with DocNet's directory for any it does not have.
 */
function ProviderPicker({ selected, onSelect }: { selected?: string; onSelect: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [providers, setProviders] = useState<Provider[]>()
  const [chosen, setChosen] = useState<Provider>()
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
      .find({ where, limit: 20 })
      .then((ps) => current && setProviders(ps))
      .catch((err: unknown) => toast.error(errorText(err)))
    return () => {
      current = false
    }
  }, [query, reloads])

  // The chosen provider's name for the field, as the address gives only its ID.
  useEffect(() => {
    let current = true
    if (!selected) return
    remult
      .repo(Provider)
      .findId(selected)
      .then((p) => current && setChosen(p ?? undefined))
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [selected])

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

  const pick = (p: Provider) => {
    setChosen(p)
    setOpen(false)
    onSelect(p.id)
  }

  const current = selected ? chosen : undefined

  return (
    <div className="grid gap-1.5 text-sm">
      <span className="text-muted-foreground">Постачальник</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" role="combobox" aria-expanded={open} className="justify-between font-normal">
            {current ? (
              <span className="truncate">
                {current.name}
                {current.edrpou && <span className="ml-2 text-muted-foreground">ЄДРПОУ {current.edrpou}</span>}
              </span>
            ) : (
              <span className="text-muted-foreground">Оберіть постачальника</span>
            )}
            <ChevronsUpDownIcon className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
          {/* Filtered on the server, by name or ЄДРПОУ, so the list keeps the server's order. */}
          <Command shouldFilter={false}>
            <CommandInput value={query} onValueChange={setQuery} placeholder="Назва або ЄДРПОУ" />
            <CommandList>
              <CommandEmpty>Серед постачальників відділу немає.</CommandEmpty>
              {providers?.map((p) => (
                <CommandItem key={p.id} value={p.id} onSelect={() => pick(p)}>
                  <CheckIcon className={p.id === selected ? 'opacity-100' : 'opacity-0'} />
                  <span className="flex-1 truncate">
                    {p.name}
                    {p.edrpou && <span className="ml-2 text-muted-foreground">ЄДРПОУ {p.edrpou}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {p.requestCount > 0 ? `запитів: ${p.requestCount}` : 'ще не писали'}
                  </span>
                </CommandItem>
              ))}
              {query.trim().length >= 2 && (
                <CommandItem value="docnet-search" disabled={searching} onSelect={() => void searchDocnet()}>
                  <SearchIcon />
                  {searching ? 'Шукаю в довіднику DocNet…' : `Шукати «${query.trim()}» у довіднику організацій DocNet`}
                </CommandItem>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}
