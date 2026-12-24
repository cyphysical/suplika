import { ArrowLeftIcon, Loader2Icon, UserPenIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { remult } from 'remult'
import { toast } from 'sonner'
import { IconButton } from '@/components/IconButton'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { formatDate, formatDateTime, formatDay, formatSize } from '@/format'
import { stateName } from '@/states'
import { errorText } from '@/errors'
import { EntityLink } from '@/components/EntityLink'
import { Appeal } from '../../shared/Appeal'
import { AppealsController } from '../../shared/AppealsController'
import type { Citizen } from '../../shared/Citizen'
import { CitizenPicker } from './CitizenPicker'

const repo = remult.repo(Appeal)

/** One appeal: its metadata and its scan. */
export function AppealPage() {
  const { id = '' } = useParams()
  const [appeal, setAppeal] = useState<Appeal | null>()
  const [error, setError] = useState<string>()
  const [picking, setPicking] = useState(false)
  // Incremented to load the appeal again after assigning a citizen.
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

  return (
    <div className="space-y-4">
      {back}
      {/* As in Megapolis.DocNet: the document on the left, its card on the right. Stacked, the card comes first. */}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card className="h-fit lg:order-2">
          <CardHeader>
            <CardTitle>{appeal.regNumber ? `Звернення ${appeal.regNumber}` : 'Звернення не зареєстровано'}</CardTitle>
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
                    Змінено в Супліці {formatDateTime(appeal.citizenAssignedAt)}, ще не експортовано в DocNet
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
              <Field label="Дата реєстрації">{appeal.regDate ? formatDate(appeal.regDate) : 'Не зареєстровано'}</Field>
              <Field label="Стан">
                <Badge variant="secondary">{stateName(appeal.state)}</Badge>
              </Field>
              <Field label="Тип">{appeal.appealType ?? 'Не вказано'}</Field>
              <Field label="Виконавець">
                {appeal.executorId ? (
                  <EntityLink to={`/executors/${appeal.executorId}`}>{appeal.executor}</EntityLink>
                ) : (
                  (appeal.executor ?? 'Не призначено')
                )}
              </Field>
              <Field label="Термін виконання">
                {appeal.executionTerm ? formatDay(appeal.executionTerm) : 'Не встановлено'}
              </Field>
              <Field label="Змінено в DocNet">{formatDateTime(appeal.modifiedAt)}</Field>
              <Field label="Імпортовано">{formatDateTime(appeal.importedAt)}</Field>
              <Field label="Основний документ">
                {appeal.fileMd5 === null
                  ? 'Немає'
                  : `${appeal.fileContentType ?? ''}, ${formatSize(appeal.fileSize ?? 0)}`}
              </Field>
            </dl>
          </CardContent>
        </Card>
        <div className="min-w-0 lg:order-1">
          <Scan appeal={appeal} />
        </div>
      </div>
    </div>
  )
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
