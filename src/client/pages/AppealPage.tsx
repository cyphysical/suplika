import { ArrowLeftIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { remult } from 'remult'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { formatDate, formatDateTime, formatSize } from '@/format'
import { stateName } from '@/states'
import { Appeal } from '../../shared/Appeal'

const repo = remult.repo(Appeal)

/** One appeal: its metadata and its scan. */
export function AppealPage() {
  const { id = '' } = useParams()
  const [appeal, setAppeal] = useState<Appeal | null>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    let current = true
    repo
      .findId(id)
      .then((a) => current && setAppeal(a ?? null))
      .catch((err: unknown) => current && setError(err instanceof Error ? err.message : String(err)))
    return () => {
      current = false
    }
  }, [id])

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
      <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>{appeal.regNumber ? `Звернення ${appeal.regNumber}` : 'Звернення не зареєстровано'}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm">
              <Field label="Реєстраційний номер">{appeal.regNumber ?? 'Не зареєстровано'}</Field>
              <Field label="Дата реєстрації">{appeal.regDate ? formatDate(appeal.regDate) : 'Не зареєстровано'}</Field>
              <Field label="Стан">
                <Badge variant="secondary">{stateName(appeal.state)}</Badge>
              </Field>
              <Field label="Змінено в DocNet">{formatDateTime(appeal.modifiedAt)}</Field>
              <Field label="Синхронізовано">{formatDateTime(appeal.syncedAt)}</Field>
              <Field label="Основний документ">
                {appeal.fileMd5 === null
                  ? 'Немає'
                  : `${appeal.fileContentType ?? ''}, ${formatSize(appeal.fileSize ?? 0)}`}
              </Field>
            </dl>
          </CardContent>
        </Card>
        <Scan appeal={appeal} />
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
  const box = 'flex min-h-96 items-center justify-center rounded-lg border text-muted-foreground'

  if (appeal.fileMd5 === null) {
    return <div className={box}>У звернення немає основного документа.</div>
  }

  if (!appeal.scanStored) {
    return <div className={box}>Скан ще не завантажено з DocNet. Він завантажиться під час наступної синхронізації.</div>
  }

  return (
    <iframe
      title="Скан звернення"
      src={`/api/appeals/${appeal.id}/scan`}
      className="h-[80vh] w-full rounded-lg border"
    />
  )
}
