import {
  ArrowLeftIcon,
  Columns2Icon,
  FileImageIcon,
  FileTextIcon,
  Loader2Icon,
  RotateCcwIcon,
  SaveIcon,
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
import { Appeal } from '../../shared/Appeal'
import { AppealsController } from '../../shared/AppealsController'
import type { Citizen } from '../../shared/Citizen'
import { ExecutorAvatar } from '@/components/ExecutorAvatar'
import { CitizenPicker } from './CitizenPicker'

const repo = remult.repo(Appeal)

/** One appeal: its metadata and its scan. */
export function AppealPage() {
  const { id = '' } = useParams()
  const [appeal, setAppeal] = useState<Appeal | null>()
  const [error, setError] = useState<string>()
  const [picking, setPicking] = useState(false)
  // Incremented to load the appeal again after assigning a citizen or refreshing it from DocNet.
  const [reloads, setReloads] = useState(0)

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
                    {appeal.executorId ? (
                      <ExecutorAvatar
                        id={appeal.executorId}
                        name={appeal.executorName ?? appeal.executor ?? ''}
                        withName
                      />
                    ) : (
                      (appeal.executor ?? 'Не призначено')
                    )}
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
              <h2 className="font-semibold">Резолюції</h2>
              <ResolutionTree appealId={appeal.id} reloads={reloads} />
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
  correctedAt: string | null
}

/** Calls the appeal's text route; an error answer's plain text becomes the thrown error's message. */
async function textRequest(appealId: string, init?: RequestInit): Promise<DocumentTextResult> {
  const r = await fetch(`/api/appeals/${appealId}/text`, init)
  if (!r.ok) throw new Error((await r.text()) || `${r.status} ${r.statusText}`)
  return (await r.json()) as DocumentTextResult
}

/**
 * The text of the appeal's document, as the server's OCR model read it or as someone corrected it, editable to fix what
 * the model misread. The first reading of a document takes a while; after that the server returns the stored text.
 */
function DocumentText({ appealId }: { appealId: string }) {
  const [result, setResult] = useState<DocumentTextResult | { error: string }>()
  // The text being edited; undefined until loaded.
  const [draft, setDraft] = useState<string>()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let current = true
    textRequest(appealId)
      .then((t) => {
        if (!current) return
        setResult(t)
        setDraft(t.text)
      })
      .catch((err: unknown) => current && setResult({ error: errorText(err) }))
    return () => {
      current = false
    }
  }, [appealId])

  const save = async (text: string | null) => {
    setSaving(true)
    try {
      const t = await textRequest(appealId, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      })
      setResult(t)
      setDraft(t.text)
      toast.success(text === null ? 'Повернуто розпізнаний текст' : 'Текст збережено')
    } catch (err) {
      toast.error(`Не вдалося зберегти текст: ${errorText(err)}`)
    } finally {
      setSaving(false)
    }
  }

  if (result === undefined) {
    return (
      <p className="flex h-[80vh] items-center justify-center gap-2 rounded-lg border text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" /> Розпізнаю текст документа; перший раз це може тривати до
        хвилини…
      </p>
    )
  }
  if ('error' in result) {
    return (
      <p className="flex h-[80vh] items-center justify-center rounded-lg border p-4 text-sm text-destructive">
        Не вдалося отримати текст: {result.error}
      </p>
    )
  }

  const changed = draft !== result.text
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
            if (changed && !saving) void save(draft ?? '')
          }
        }}
        disabled={saving}
      />
      {/* Unsaved changes bring up the save bar; without them, a reminder to check the text against the scan. */}
      {changed ? (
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
        </div>
      )}
    </div>
  )
}
