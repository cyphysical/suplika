import {
  ArrowLeftIcon,
  Columns2Icon,
  FileImageIcon,
  FileTextIcon,
  Loader2Icon,
  RotateCcwIcon,
  SaveIcon,
  ScanTextIcon,
  FilePenLineIcon,
  UserPenIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { remult } from 'remult'
import { toast } from 'sonner'
import { IconButton } from '@/components/IconButton'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { RefreshButton } from '@/components/RefreshButton'
import { SplitView } from '@/components/SplitView'
import { ResolutionTree } from '@/resolutions'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime, formatDay, formatSize } from '@/format'
import { stateName } from '@/states'
import { errorText } from '@/errors'
import { EntityLink } from '@/components/EntityLink'
import { draftChanged, textRecognized } from '@/assistant/events'
import { ResolutionDraftCard, ResolutionDraftDialog, useResolutionDraft } from '@/resolutionDraft'
import { Appeal } from '../../shared/Appeal'
import { AppealsController } from '../../shared/AppealsController'
import type { Citizen } from '../../shared/Citizen'
import { ExecutorAvatar } from '@/components/ExecutorAvatar'
import { CitizenPicker } from './CitizenPicker'
import { ExecutorPicker } from './ExecutorPicker'

const repo = remult.repo(Appeal)

/** One appeal: its metadata and its scan. */
export function AppealPage() {
  const { id = '' } = useParams()
  const [appeal, setAppeal] = useState<Appeal | null>()
  const [error, setError] = useState<string>()
  const [picking, setPicking] = useState(false)
  const [assigning, setAssigning] = useState(false)
  const [writing, setWriting] = useState(false)
  // Incremented to load the appeal again after assigning a citizen or an executor, writing its draft resolution or
  // refreshing it from DocNet.
  const [reloads, setReloads] = useState(0)
  const resolution = useResolutionDraft(id, reloads)

  // The assistant wrote or deleted this appeal's draft: show it.
  useEffect(() => {
    const onChanged = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id) setReloads((n) => n + 1)
    }
    window.addEventListener(draftChanged, onChanged)
    return () => window.removeEventListener(draftChanged, onChanged)
  }, [id])

  const assign = async (citizen: Citizen) => {
    try {
      await AppealsController.assignCitizen(id, citizen.id)
      setPicking(false)
      toast.success(`Призначено громадянина: ${citizen.fullName}`)
      setReloads((n) => n + 1)
    } catch (err) {
      toast.error(`Не вдалося призначити громадянина: ${errorText(err)}`)
    }
  }

  useEffect(() => {
    let current = true
    repo
      .findId(id)
      .then((a) => current && setAppeal(a ?? null))
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [id, reloads])

  const [view, setView] = useDocumentView()
  // Whether the text has been shown on this page; until then it is not read.
  const [textShown, setTextShown] = useState(view !== 'scan')
  if (view !== 'scan' && !textShown) setTextShown(true)

  const back = (
    <Link to="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeftIcon className="size-4" /> До списку звернень
    </Link>
  )

  if (error) {
    return (
      <div className="space-y-4">
        {back}
        <p className="text-destructive">Не вдалося завантажити звернення: {error}</p>
      </div>
    )
  }

  if (appeal === undefined) {
    return <div className="space-y-4">{back}</div>
  }

  if (appeal === null) {
    return (
      <div className="space-y-4">
        {back}
        <p>Звернення не знайдено.</p>
      </div>
    )
  }

  const hasDocument = appeal.fileMd5 !== null

  return (
    <div className="space-y-4">
      {back}
      {/*
        The document on the left and the appeal's card on the right, as in Megapolis.DocNet, with a handle to share
        the width; narrow, the card comes first. The document is the scan, its text, or both side by side to compare
        them line by line, as the toggle above it says; side by side only where there is room for both, else one under
        the other.
      */}
      <SplitView
        id="suplika.appeal.split"
        side={
          <div className="space-y-6">
            <Card className="h-fit">
              <CardHeader>
                <CardTitle>
                  {appeal.regNumber ? `Звернення ${appeal.regNumber}` : 'Звернення не зареєстровано'}
                </CardTitle>
                <CardAction>
                  <RefreshButton
                    appealIds={[appeal.id]}
                    label={`Оновити з DocNet, з резолюціями. Оновлено ${formatDateTime(appeal.importedAt)}`}
                    onRefreshed={() => setReloads((n) => n + 1)}
                  />
                </CardAction>
              </CardHeader>
              <CardContent>
                <dl className="grid gap-3 text-sm">
                  <Field label="Громадянин">
                    <div className="flex items-center gap-2">
                      {appeal.citizenId ? (
                        <EntityLink to={`/citizens/${appeal.citizenId}`}>{appeal.citizenName}</EntityLink>
                      ) : (
                        <span className="text-muted-foreground">Невідомий</span>
                      )}
                      <IconButton
                        variant="ghost"
                        size="icon-sm"
                        className="ml-auto"
                        label="Призначити іншого громадянина"
                        icon={<UserPenIcon />}
                        onClick={() => setPicking(true)}
                      />
                    </div>
                    {appeal.citizenAssignedAt && (
                      <p className="text-xs text-muted-foreground">
                        Змінено в Супліці {formatDateTime(appeal.citizenAssignedAt)}, ще не надіслано в DocNet
                      </p>
                    )}
                    <CitizenPicker
                      open={picking}
                      onOpenChange={setPicking}
                      onPick={(c) => void assign(c)}
                      currentId={appeal.citizenId}
                    />
                  </Field>
                  <Field label="Реєстраційний номер">{appeal.regNumber ?? 'Не зареєстровано'}</Field>
                  <Field label="Дата реєстрації">
                    {appeal.regDate ? formatDate(appeal.regDate) : 'Не зареєстровано'}
                  </Field>
                  <Field label="Стан">
                    <Badge variant="secondary">{stateName(appeal.state)}</Badge>
                  </Field>
                  <Field label="Тип">{appeal.appealType ?? 'Не вказано'}</Field>
                  <Field label="Виконавець">
                    <div className="flex items-center gap-2">
                      {appeal.assignedExecutorId ? (
                        <ExecutorAvatar
                          id={appeal.assignedExecutorId}
                          name={appeal.assignedExecutorName ?? ''}
                          withName
                          pending
                        />
                      ) : appeal.executorId ? (
                        <ExecutorAvatar
                          id={appeal.executorId}
                          name={appeal.executorName ?? appeal.executor ?? ''}
                          withName
                        />
                      ) : (
                        <span className={cn(!appeal.executor && 'text-muted-foreground')}>
                          {appeal.executor ?? 'Не призначено'}
                        </span>
                      )}
                      <IconButton
                        variant="ghost"
                        size="icon-sm"
                        className="ml-auto"
                        label="Призначити виконавця, лише в Супліці"
                        icon={<UserPenIcon />}
                        onClick={() => setAssigning(true)}
                      />
                    </div>
                    {appeal.executorAssignedAt && (
                      <p className="text-xs text-muted-foreground">
                        Призначено в Супліці {formatDateTime(appeal.executorAssignedAt)}, ще не надіслано в DocNet
                        {appeal.executorId || appeal.executor
                          ? `; у DocNet: ${appeal.executorName ?? appeal.executor}`
                          : ''}
                      </p>
                    )}
                    <ExecutorPicker
                      open={assigning}
                      onOpenChange={setAssigning}
                      appealIds={[appeal.id]}
                      appeal={appeal}
                      onAssigned={() => setReloads((n) => n + 1)}
                    />
                  </Field>
                  <Field label="Термін виконання">
                    {appeal.executionTerm ? formatDay(appeal.executionTerm) : 'Не встановлено'}
                  </Field>
                  <Field label="Змінено в DocNet">{formatDateTime(appeal.modifiedAt)}</Field>
                  <Field label="Оновлено з DocNet">{formatDateTime(appeal.importedAt)}</Field>
                  <Field label="Основний документ">
                    {appeal.fileMd5 === null
                      ? 'Немає'
                      : `${appeal.fileContentType ?? ''}, ${formatSize(appeal.fileSize ?? 0)}`}
                  </Field>
                </dl>
              </CardContent>
            </Card>
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <h2 className="font-semibold">Резолюції</h2>
                {resolution.draft === null && (
                  <IconButton
                    variant="ghost"
                    size="icon-sm"
                    className="ml-auto"
                    label="Написати резолюцію в Супліці"
                    icon={<FilePenLineIcon />}
                    onClick={() => setWriting(true)}
                  />
                )}
              </div>
              {resolution.draft && (
                <ResolutionDraftCard
                  draft={resolution.draft}
                  names={resolution.names}
                  onEdit={() => setWriting(true)}
                  onDeleted={() => setReloads((n) => n + 1)}
                />
              )}
              <ResolutionTree appealId={appeal.id} reloads={reloads} />
              {resolution.draft !== undefined && (
                <ResolutionDraftDialog
                  open={writing}
                  onOpenChange={setWriting}
                  appeal={appeal}
                  draft={resolution.draft}
                  names={resolution.names}
                  onSaved={() => setReloads((n) => n + 1)}
                />
              )}
            </section>
          </div>
        }
        main={
          <div className="@container min-w-0 space-y-3">
            {hasDocument && (
              <div className="flex">
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  spacing={0}
                  className="ml-auto"
                  aria-label="Що показувати"
                  value={view}
                  // Clicking the pressed item would unpress it; a view is always chosen.
                  onValueChange={(v) => v && setView(v as DocumentView)}
                >
                  <ToggleGroupItem value="scan" aria-label="Лише скан">
                    <FileImageIcon /> Скан
                  </ToggleGroupItem>
                  <ToggleGroupItem value="text" aria-label="Лише текст">
                    <FileTextIcon /> Текст
                  </ToggleGroupItem>
                  <ToggleGroupItem value="both" aria-label="Скан і текст поруч">
                    <Columns2Icon /> Скан і текст
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            )}
            <div className={cn('grid gap-6', view === 'both' && '@3xl:grid-cols-2')}>
              <div className={cn('min-w-0', view === 'text' && 'hidden')}>
                <Scan appeal={appeal} />
              </div>
              {/* Kept mounted once shown, so switching views keeps unsaved edits; read only once someone shows it. */}
              {hasDocument && textShown && (
                <div className={cn('min-w-0', view === 'scan' && 'hidden')}>
                  <DocumentText appealId={appeal.id} />
                </div>
              )}
            </div>
          </div>
        }
      />
    </div>
  )
}

/** What the appeal page shows of the document: the scan, its text, or both side by side. */
type DocumentView = 'scan' | 'text' | 'both'

const viewKey = 'suplika.appeal.view'

/** The document view, remembered across appeals and visits; both by default. */
function useDocumentView(): [DocumentView, (v: DocumentView) => void] {
  const [view, setState] = useState<DocumentView>(() => {
    const v = localStorage.getItem(viewKey)
    return v === 'scan' || v === 'text' || v === 'both' ? v : 'both'
  })
  const set = (v: DocumentView) => {
    localStorage.setItem(viewKey, v)
    setState(v)
  }
  return [view, set]
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function Scan({ appeal }: { appeal: Appeal }) {
  const box = 'flex min-h-96 items-center justify-center rounded-lg border p-6 text-center text-muted-foreground'
  const url = `/api/appeals/${appeal.id}/scan`
  const [download, setDownload] = useState<{ url?: string; error?: string }>({})

  // A scan not stored yet is downloaded from DocNet by the first request for it, which can take a while: fetch it
  // here to say so, and to show why it failed.
  useEffect(() => {
    if (appeal.fileMd5 === null || appeal.scanStored) return

    let current = true
    let objectUrl: string | undefined
    fetch(url)
      .then(async (resp) => {
        if (!resp.ok) throw new Error(await resp.text())
        objectUrl = URL.createObjectURL(await resp.blob())
        if (current) setDownload({ url: objectUrl })
      })
      .catch((err: unknown) => current && setDownload({ error: errorText(err) }))
    return () => {
      current = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [appeal, url])

  if (appeal.fileMd5 === null) {
    return <div className={box}>У звернення немає основного документа.</div>
  }

  const src = appeal.scanStored ? url : download.url
  if (src === undefined) {
    return download.error ? (
      <div className={`${box} text-destructive`}>Не вдалося завантажити скан: {download.error}</div>
    ) : (
      <div className={`${box} gap-2`}>
        <Loader2Icon className="size-4 animate-spin" /> Завантажуємо скан з DocNet…
      </div>
    )
  }

  return <iframe title="Скан звернення" src={src} className="h-[80vh] w-full rounded-lg border" />
}

interface DocumentTextResult {
  text: string
  model: string
  recognizedAt: string
  /** What the person asked the model for; null for the whole text. */
  instructions: string | null
  correctedAt: string | null
}

/** Calls the appeal's text route; an error answer's plain text becomes the thrown error's message. */
async function textRequest(appealId: string, path = '', init?: RequestInit): Promise<DocumentTextResult | null> {
  const r = await fetch(`/api/appeals/${appealId}/text${path}`, init)
  if (!r.ok) throw new Error((await r.text()) || `${r.status} ${r.statusText}`)
  return (await r.json()) as DocumentTextResult | null
}

/**
 * The text of the appeal's document, as the OCR model read it or as someone corrected it, editable to fix what the
 * model misread. Nothing is read until someone asks, here or in the chat, optionally saying what to focus on or what
 * form to give; reading again replaces the text.
 */
function DocumentText({ appealId }: { appealId: string }) {
  // null: not read yet.
  const [result, setResult] = useState<DocumentTextResult | null | { error: string }>()
  // The text being edited; undefined until loaded.
  const [draft, setDraft] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [reading, setReading] = useState(false)
  // Whether the form to read again is open over the text.
  const [rereading, setRereading] = useState(false)
  const [instructions, setInstructions] = useState('')
  const [loads, setLoads] = useState(0)

  useEffect(() => {
    let current = true
    textRequest(appealId)
      .then((t) => {
        if (!current) return
        setResult(t)
        setDraft(t?.text)
      })
      .catch((err: unknown) => current && setResult({ error: errorText(err) }))
    return () => {
      current = false
    }
  }, [appealId, loads])

  // The chat may read the document too; show its reading, unless it would throw away unsaved edits.
  const unsaved = result != null && !('error' in result) && draft !== result.text
  useEffect(() => {
    const onRecognized = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== appealId) return
      if (unsaved) toast.info('Асистент розпізнав текст заново; збережіть або скасуйте зміни, щоб його побачити')
      else setLoads((n) => n + 1)
    }
    window.addEventListener(textRecognized, onRecognized)
    return () => window.removeEventListener(textRecognized, onRecognized)
  }, [appealId, unsaved])

  const save = async (text: string | null) => {
    setSaving(true)
    try {
      const t = await textRequest(appealId, '', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      })
      setResult(t)
      setDraft(t?.text)
      toast.success(text === null ? 'Повернуто розпізнаний текст' : 'Текст збережено')
    } catch (err) {
      toast.error(`Не вдалося зберегти текст: ${errorText(err)}`)
    } finally {
      setSaving(false)
    }
  }

  const recognize = async () => {
    setReading(true)
    try {
      const t = await textRequest(appealId, '/recognize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instructions: instructions.trim() || undefined, replace: true }),
      })
      setResult(t)
      setDraft(t?.text)
      setRereading(false)
      toast.success('Текст розпізнано')
    } catch (err) {
      toast.error(`Не вдалося розпізнати: ${errorText(err)}`)
    } finally {
      setReading(false)
    }
  }

  const frame = 'flex h-[80vh] flex-col items-center justify-center gap-4 rounded-lg border p-6 text-sm'
  if (result === undefined) return <div className={frame} />
  if (result !== null && 'error' in result) {
    return <p className={cn(frame, 'text-destructive')}>Не вдалося отримати текст: {result.error}</p>
  }

  const corrected = result?.correctedAt != null
  const form = (
    <div className="w-full max-w-md space-y-3">
      <Textarea
        aria-label="Вказівки для розпізнавання"
        placeholder="Необов’язково: на чому зосередитися або в якій формі видати текст. Напр.: «лише адреса й показники лічильника, таблицею»"
        className="min-h-20 bg-card"
        value={instructions}
        disabled={reading}
        onChange={(e) => setInstructions(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !reading) void recognize()
        }}
      />
      {corrected && (
        <p className="text-xs text-muted-foreground">Виправлення, зроблені в Супліці, буде замінено новим текстом.</p>
      )}
      <div className="flex justify-end gap-2">
        {result && (
          <Button variant="ghost" size="sm" disabled={reading} onClick={() => setRereading(false)}>
            Скасувати
          </Button>
        )}
        <Button size="sm" disabled={reading} onClick={() => void recognize()}>
          {reading ? <Loader2Icon className="animate-spin" /> : <ScanTextIcon />}
          {reading ? 'Розпізнаю… до хвилини' : 'Розпізнати'}
        </Button>
      </div>
    </div>
  )

  if (result === null || rereading) {
    return (
      <div className={frame}>
        <p className="text-muted-foreground">
          {result === null
            ? 'Текст документа ще не розпізнано.'
            : 'Розпізнати документ заново: новий текст замінить поточний.'}
        </p>
        {form}
      </div>
    )
  }

  return (
    <div className="flex h-[80vh] flex-col gap-2">
      <Textarea
        aria-label="Текст документа"
        className="min-h-0 flex-1 resize-none [field-sizing:fixed] bg-card"
        value={draft ?? ''}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 's') {
            e.preventDefault()
            if (unsaved && !saving) void save(draft ?? '')
          }
        }}
        disabled={saving}
      />
      {/* Unsaved changes bring up the save bar; without them, a reminder to check the text against the scan. */}
      {unsaved ? (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2">
          <p className="mr-auto text-sm">Є незбережені зміни</p>
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDraft(result.text)}>
            Скасувати
          </Button>
          <Button size="sm" disabled={saving} onClick={() => void save(draft ?? '')}>
            {saving ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
            Зберегти
            <kbd className="ml-1 text-xs opacity-70">⌘S</kbd>
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2 py-1">
          <p className="mr-auto text-xs text-muted-foreground">
            Розпізнано моделлю {result.model} {formatDateTime(new Date(result.recognizedAt))}
            {result.instructions && ` за вказівками «${result.instructions}»`}
            {result.correctedAt && `, виправлено в Супліці ${formatDateTime(new Date(result.correctedAt))}`}. Текст може
            містити помилки розпізнавання: звіряйте зі сканом і виправляйте тут.
          </p>
          {result.correctedAt && (
            <IconButton
              variant="ghost"
              size="icon-sm"
              label="Повернути текст, як його розпізнала модель"
              icon={<RotateCcwIcon />}
              disabled={saving}
              onClick={() => void save(null)}
            />
          )}
          <IconButton
            variant="ghost"
            size="icon-sm"
            label="Розпізнати заново, за потреби з вказівками"
            icon={<ScanTextIcon />}
            disabled={saving}
            onClick={() => {
              setInstructions(result.instructions ?? '')
              setRereading(true)
            }}
          />
        </div>
      )}
    </div>
  )
}
