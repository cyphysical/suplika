import { ArrowLeftIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { remult } from 'remult'
import { appealColumns, appealLabel, useAppealColumnVisibility } from '@/appealColumns'
import { EntityTable } from '@/components/EntityTable'
import { AppealsDocnetButton } from '@/components/RefreshButton'
import { appealDeletion } from '@/deletions'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { errorText } from '@/errors'
import { formatDateTime } from '@/format'
import { Appeal } from '../../shared/Appeal'
import { Executor } from '../../shared/Executor'
import { ResolutionExecutor } from '../../shared/Resolution'
import { colour, initials } from '@/components/ExecutorAvatar'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { ImportDialog } from './ImportDialog'

/** One executor: who they are, their stored appeals, and fetching their appeals from DocNet. */
export function ExecutorPage() {
  // The columns chosen on every table of appeals.
  const [columnVisibility, setColumnVisibility] = useAppealColumnVisibility()
  const { id = '' } = useParams()
  const [executor, setExecutor] = useState<Executor | null>()
  const [appeals, setAppeals] = useState<Appeal[]>()
  const [error, setError] = useState<string>()
  const [importing, setImporting] = useState(false)
  const [reloads, setReloads] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    let current = true
    // The appeals they execute, and every appeal a resolution names them in, whatever their role.
    const named = remult
      .repo(ResolutionExecutor)
      .find({ where: { executorId: id } })
      .then((xs) => [...new Set(xs.map((x) => x.appealId))])
    Promise.all([
      remult.repo(Executor).findId(id),
      named.then((ids) =>
        remult.repo(Appeal).find({
          where: { $or: [{ executorId: id }, { assignedExecutorId: id }, { id: { $in: ids } }] },
          orderBy: { modifiedAt: 'desc', id: 'desc' },
        }),
      ),
    ])
      .then(([e, a]) => {
        if (!current) return
        setExecutor(e ?? null)
        setAppeals(a)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [id, reloads])

  const back = (
    <Link
      to="/executors"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeftIcon className="size-4" /> До списку виконавців
    </Link>
  )

  if (error) {
    return (
      <div className="space-y-4">
        {back}
        <p className="text-destructive">Не вдалося завантажити виконавця: {error}</p>
      </div>
    )
  }

  if (executor === undefined) return <div className="space-y-4">{back}</div>
  if (executor === null) {
    return (
      <div className="space-y-4">
        {back}
        <p>Виконавця не знайдено.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {back}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3">
            <Avatar size="lg">
              <AvatarFallback className={`font-medium ${colour(executor.id)}`}>
                {initials(executor.fullName || executor.shortName)}
              </AvatarFallback>
            </Avatar>
            {executor.fullName || executor.shortName || 'Без імені'}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-3">
            <div className="sm:col-span-3">
              <dt className="text-muted-foreground">Посади</dt>
              <dd>
                {executor.positions ? (
                  <ul>
                    {executor.positions.split('; ').map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                ) : (
                  'Невідомі'
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Звернень у Супліці</dt>
              <dd>{executor.appealCount}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Імпортовано з DocNet</dt>
              <dd>{formatDateTime(executor.importedAt)}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <EntityTable
        title={<h2 className="font-semibold">Звернення виконавця</h2>}
        columns={appealColumns}
        columnVisibility={columnVisibility}
        onColumnVisibilityChange={setColumnVisibility}
        data={appeals}
        getRowId={(a) => a.id}
        rowLabel={appealLabel}
        onRowClick={(a) => void navigate(`/appeals/${a.id}`)}
        empty="У Супліці немає звернень, які виконує цей виконавець або де його названо в резолюції. Отримайте їх з DocNet."
        deletion={appealDeletion}
        onDeleted={() => setReloads((n) => n + 1)}
        actions={(selected) => (
          <AppealsDocnetButton
            selected={selected}
            importLabel="Отримати звернення виконавця з DocNet і вибрати, які імпортувати"
            onImport={() => setImporting(true)}
            onRefreshed={() => setReloads((n) => n + 1)}
          />
        )}
      />

      <ImportDialog
        open={importing}
        onOpenChange={setImporting}
        onImported={() => setReloads((n) => n + 1)}
        executorId={executor.id}
      />
    </div>
  )
}
