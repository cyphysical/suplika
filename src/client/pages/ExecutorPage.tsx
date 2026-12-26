import { ArrowLeftIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { remult } from 'remult'
import { appealColumns, appealLabel, useAppealColumnVisibility } from '@/appealColumns'
import { EntityTable } from '@/components/EntityTable'
import { NewAppealsButton, RefreshButton } from '@/components/RefreshButton'
import { freshSeconds, useRefreshOnOpen } from '@/refreshOnOpen'
import { ExecutorsController } from '../../shared/ExecutorsController'
import { ImportController } from '../../shared/ImportController'
import { appealDeletion } from '@/deletions'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { errorText } from '@/errors'
import { formatDateTime } from '@/format'
import { Appeal } from '../../shared/Appeal'
import { Executor } from '../../shared/Executor'
import { ResolutionExecutor } from '../../shared/Resolution'
import { colour, initials } from '@/components/ExecutorAvatar'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'

/** One executor: who they are, their stored appeals, and fetching their appeals from DocNet. */
export function ExecutorPage() {
  // The columns chosen on every table of appeals.
  const [columnVisibility, setColumnVisibility] = useAppealColumnVisibility()
  const { id = '' } = useParams()
  const [executor, setExecutor] = useState<Executor | null>()
  const [appeals, setAppeals] = useState<Appeal[]>()
  const [error, setError] = useState<string>()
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
          where: { $or: [{ executorId: id }, { id: { $in: ids } }] },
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

  // The executor and their appeals as DocNet has them now, read in the background while the copy shows.
  const refreshing = useRefreshOnOpen(
    appeals === undefined ? '' : [id, ...appeals.map((a) => a.id)].join(','),
    async () =>
      (await ExecutorsController.refresh([id], freshSeconds)).refreshed +
      (
        await ImportController.refresh(
          appeals!.map((a) => a.id),
          freshSeconds,
        )
      ).refreshed,
    () => setReloads((n) => n + 1),
  )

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
        empty="У Супліці немає звернень, які виконує цей виконавець або де його названо в резолюції. Отримайте нові звернення з DocNet."
        deletion={appealDeletion}
        onDeleted={() => setReloads((n) => n + 1)}
        actions={(selected) =>
          selected.length > 0 ? (
            <RefreshButton
              variant="default"
              appealIds={selected}
              label={`Оновити вибрані звернення з DocNet, з резолюціями (${selected.length})`}
              onRefreshed={() => setReloads((n) => n + 1)}
            />
          ) : (
            <NewAppealsButton onImported={() => setReloads((n) => n + 1)} running={refreshing} />
          )
        }
      />
    </div>
  )
}
