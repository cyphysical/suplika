import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronsUpDownIcon,
  DownloadIcon,
  Columns2Icon,
  FileTextIcon,
  PencilIcon,
  RotateCcwIcon,
  SaveIcon,
  SearchIcon,
  UndoIcon,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { remult } from 'remult'
import { toast } from 'sonner'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { errorText } from '@/errors'
import { freshSeconds, useRefreshOnOpen } from '@/refreshOnOpen'
import { Provider } from '../../shared/Provider'
import { Appeal } from '../../shared/Appeal'
import { ProvidersController, type RequestLetter } from '../../shared/ProvidersController'
import { RequestDraft } from '../../shared/RequestDraft'
import { CreateRequestButton } from './CreateRequestButton'

/** What the request page shows: the form, the document, or both side by side. */
type LetterView = 'form' | 'document' | 'both'

const viewKey = 'suplika.request.view'

/** The request page's view, remembered across requests and visits; both by default. */
function useLetterView(): [LetterView, (v: LetterView) => void] {
  const [view, setState] = useState<LetterView>(() => {
    const v = localStorage.getItem(viewKey)
    return v === 'form' || v === 'document' || v === 'both' ? v : 'both'
  })
  const set = (v: LetterView) => {
    localStorage.setItem(viewKey, v)
    setState(v)
  }
  return [view, set]
}

/** A saved draft's letter. */
const letterOf = (d: RequestDraft): RequestLetter => ({
  addressee: d.addressee,
  body: d.body,
  annex: d.annex,
  signerPosition: d.signerPosition,
  signerName: d.signerName,
  executor: d.executor,
})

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
  // A draft saved in Suplika, if the page edits one; the address keeps it, beside the provider.
  const draftId = params.get('draft') ?? undefined
  const [draftProvider, setDraftProvider] = useState<string>()
  // The provider picked here (the address, as the assistant opens it), else the saved draft's.
  const providerId = params.get('provider') ?? draftProvider
  const navigate = useNavigate()
  const [regNumber, setRegNumber] = useState<string | null>()
  const [view, setView] = useLetterView()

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

  const setParam = (k: string, v: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set(k, v)
        return next
      },
      { replace: true },
    )
  // Whether the user has just picked a provider, whose name then becomes the addressee.
  const picked = useRef(false)
  const onProviderChange = (p: string) => {
    picked.current = true
    setParam('provider', p)
  }
  const toRequests = `/appeals/${appealId}?tab=requests`
  const [letter, setLetter] = useState<RequestLetter>()
  // The standard letter as drafted: its provider as addressee and its executor as signer, to go back to.
  const [template, setTemplate] = useState<RequestLetter>()
  const [error, setError] = useState<string>()
  const [pdf, setPdf] = useState<string>()
  const [rendering, setRendering] = useState(false)

  // The standard letter for the appeal and the chosen provider; choosing another changes only the addressee.
  useEffect(() => {
    let current = true
    ProvidersController.draft(appealId, providerId)
      .then((l) => {
        if (!current) return
        setTemplate(l)
        // A new letter starts as the standard one; a saved draft keeps its own, loaded below.
        setLetter((prev) => (prev ? (picked.current ? { ...prev, addressee: l.addressee } : prev) : draftId ? prev : l))
        picked.current = false
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [appealId, providerId, draftId])

  // The saved draft's letter and provider.
  useEffect(() => {
    if (!draftId) return
    let current = true
    remult
      .repo(RequestDraft)
      .findId(draftId)
      .then((d) => {
        if (!current) return
        if (!d) return setError('Чернетку не знайдено')
        setLetter((prev) => prev ?? letterOf(d))
        setDraftProvider(d.providerId ?? undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [draftId])

  const [saving, setSaving] = useState(false)
  const saveDraft = async () => {
    if (!letter) return
    setSaving(true)
    try {
      const repo = remult.repo(RequestDraft)
      const fields = { ...letter, appealId, providerId: providerId ?? null }
      const saved = draftId ? await repo.update(draftId, fields) : await repo.insert(fields)
      if (!draftId) setParam('draft', saved.id)
      toast.success('Чернетку збережено в Супліці')
    } catch (err) {
      toast.error(`Не вдалося зберегти чернетку: ${errorText(err)}`)
    } finally {
      setSaving(false)
    }
  }

  // Once the request is in DocNet, its draft in Suplika has served.
  const fileName = `Запит ${regNumber ?? ''} ${letter?.addressee ?? ''}`.replace(/[\\/:*?"<>|«»]/g, '').trim()

  const created = async () => {
    if (draftId)
      await remult
        .repo(RequestDraft)
        .delete(draftId)
        .catch(() => undefined)
    void navigate(toRequests)
  }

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
      const l = await ProvidersController.draft(appealId, providerId)
      setTemplate(l)
      setLetter(l)
    } catch (err) {
      toast.error(errorText(err))
    }
  }

  return (
    <div className="flex h-[calc(100vh-var(--header-height)-3rem)] min-h-[40rem] flex-col gap-4">
      <Link
        to={toRequests}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" /> До звернення
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">
            Запит до постачальника{regNumber ? ` щодо звернення ${regNumber}` : ''}
          </h1>
          <p className="text-sm text-muted-foreground">
            Стандартний текст відділу, заповнений даними звернення, і лист у PDF, як його буде створено.
          </p>
        </div>
        {/* The view toggle and, to its right, the page's actions, so the document alone still has them. */}
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            aria-label="Що показувати"
            value={view}
            // Clicking the pressed item would unpress it; a view is always chosen.
            onValueChange={(v) => v && setView(v as LetterView)}
          >
            <ToggleGroupItem value="form" aria-label="Лише форма">
              <PencilIcon /> Форма
            </ToggleGroupItem>
            <ToggleGroupItem value="document" aria-label="Лише документ">
              <FileTextIcon /> Документ
            </ToggleGroupItem>
            <ToggleGroupItem value="both" aria-label="Форма й документ поруч">
              <Columns2Icon /> Поруч
            </ToggleGroupItem>
          </ToggleGroup>
          {letter && (
            <>
              <IconButton
                variant="outline"
                label={draftId ? 'Зберегти чернетку в Супліці' : 'Зберегти як чернетку в Супліці'}
                icon={<SaveIcon />}
                disabled={saving}
                onClick={() => void saveDraft()}
              />
              <IconButton
                variant="outline"
                label="Завантажити PDF"
                disabled={!pdf}
                asChild={!!pdf}
                icon={
                  pdf ? (
                    <a href={pdf} download={`${fileName}.pdf`}>
                      <DownloadIcon />
                    </a>
                  ) : (
                    <DownloadIcon />
                  )
                }
              />
              <CreateRequestButton
                appealId={appealId}
                providerId={providerId}
                letter={letter}
                regNumber={regNumber}
                onDone={() => void created()}
              />
            </>
          )}
        </div>
      </div>
      {error ? (
        <p className="text-destructive">Не вдалося підготувати запит: {error}</p>
      ) : (
        // Side by side, never one under the other; either alone takes the width.
        <div className={cn('grid min-h-0 flex-1 gap-4', view === 'both' && 'grid-cols-2')}>
          <div className={cn('min-h-0 min-w-0 space-y-4 overflow-y-auto pr-1', view === 'document' && 'hidden')}>
            <ProviderPicker selected={providerId} onSelect={onProviderChange} />
            {letter && (
              <>
                <Part
                  label="Адресат"
                  action={
                    <UseDefault
                      label="Постачальник"
                      value={template?.addressee}
                      current={letter.addressee}
                      onUse={set('addressee')}
                    />
                  }
                >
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
                  <Part
                    label="Підписант"
                    action={
                      <UseDefault
                        label="Виконавець"
                        value={template?.signerName}
                        current={letter.signerName}
                        onUse={set('signerName')}
                      />
                    }
                  >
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
                <div>
                  <Button variant="outline" onClick={() => void redraft()}>
                    <RotateCcwIcon /> Текст за шаблоном
                  </Button>
                </div>
              </>
            )}
          </div>
          <div className={cn('min-w-0 overflow-hidden rounded-xl border bg-muted', view === 'form' && 'hidden')}>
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

function Part({ label, action, children }: { label: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="relative">
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">{label}</span>
        {children}
      </label>
      {action && <div className="absolute top-0 right-0 -mt-1">{action}</div>}
    </div>
  )
}

/** A small button by a field's label that puts the standard letter's value back in it. */
function UseDefault({
  label,
  value,
  current,
  onUse,
}: {
  label: string
  value?: string
  current: string
  onUse: (v: string) => void
}) {
  if (!value) return null
  return (
    <Button variant="ghost" size="xs" disabled={current === value} title={value} onClick={() => onUse(value)}>
      <UndoIcon /> {label}
    </Button>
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
                  {searching ? 'Шукаю в довіднику DocNet…' : `Шукати «${query.trim()}» у DocNet`}
                </CommandItem>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}
