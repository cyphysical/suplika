/**
 * An appeal's resolutions as a tree: the head's resolution, its executors with their roles, and under an executor the
 * resolution by which they passed their part on. Shown on the appeal page and in a side panel from the appeals tables.
 */
import { useEffect, useState } from 'react'
import { remult } from 'remult'
import { EntityLink } from '@/components/EntityLink'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { errorText } from '@/errors'
import { formatDate, formatDateTime, formatDay } from '@/format'
import type { Appeal } from '../shared/Appeal'
import { Executor } from '../shared/Executor'
import { stateName } from '@/states'
import { ExecutorAvatar } from '@/components/ExecutorAvatar'
import { Resolution, ResolutionExecutor } from '../shared/Resolution'

/** A resolution's state in DocNet, in the department's words; others by DocNet's own names for them. */
const resolutionStates: Record<string, string> = {
  NEW: 'Проєкт',
  SIGNED: 'Підписано',
  CLOSED: 'Закрито',
  CANCELED: 'Скасовано',
}

export const resolutionStateName = (state: string) => resolutionStates[state] ?? stateName(state)

/** An executor's state in DocNet. */
const executorStates: Record<string, string> = {
  NEW: 'Не розпочато',
  ONEXECUTION: 'Виконує',
  EXECUTED: 'Виконано',
  DELEGATED: 'Доручено іншим',
  CANCELED: 'Скасовано',
}

/** An executor's role; the one answering for the resolution is «Відповідальний» whatever their role. */
const roles: Record<string, string> = {
  MAIN: 'Головний',
  COEXECUTOR: 'Співвиконавець',
  CONTROLLER: 'Контролер',
  INFO: 'До відома',
}

const roleName = (x: ResolutionExecutor) => (x.responsible ? 'Відповідальний' : (roles[x.role] ?? x.role))

interface Tree {
  resolutions: Resolution[]
  executors: ResolutionExecutor[]
  names: Map<string, string>
}

/** The appeal's resolutions, loaded again when reloads changes. */
export function ResolutionTree({ appealId, reloads = 0 }: { appealId: string; reloads?: number }) {
  const [tree, setTree] = useState<Tree>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    let current = true
    Promise.all([
      remult.repo(Resolution).find({ where: { appealId } }),
      remult.repo(ResolutionExecutor).find({ where: { appealId } }),
    ])
      .then(async ([resolutions, executors]) => {
        const ids = [...new Set(executors.flatMap((x) => (x.executorId ? [x.executorId] : [])))]
        const people = ids.length ? await remult.repo(Executor).find({ where: { id: { $in: ids } } }) : []
        if (!current) return
        setTree({ resolutions, executors, names: new Map(people.map((p) => [p.id, p.fullName || p.shortName])) })
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [appealId, reloads])

  if (error) return <p className="text-sm text-destructive">Не вдалося завантажити резолюції: {error}</p>
  if (tree === undefined) return null
  if (tree.resolutions.length === 0) {
    return <p className="text-sm text-muted-foreground">Резолюцій ще немає.</p>
  }

  const top = tree.resolutions.filter((r) => r.parentExecutorId === null)
  return (
    <div className="space-y-3">
      {top.map((r) => (
        <ResolutionCard key={r.id} resolution={r} tree={tree} />
      ))}
    </div>
  )
}

function ResolutionCard({ resolution: r, tree }: { resolution: Resolution; tree: Tree }) {
  const executors = tree.executors.filter((x) => x.resolutionId === r.id)
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge variant={r.state === 'NEW' ? 'outline' : 'secondary'}>{resolutionStateName(r.state)}</Badge>
        {r.executionTerm && <span className="ml-auto text-muted-foreground">до {formatDay(r.executionTerm)}</span>}
      </div>
      {r.text && <p>{r.text}</p>}
      <p className="text-xs text-muted-foreground">
        {r.signer ?? 'Підписант невідомий'}
        {r.signedAt
          ? `, підписано ${formatDateTime(r.signedAt)}`
          : r.madeAt
            ? `, створено ${formatDate(r.madeAt)}`
            : ''}
      </p>
      {executors.length > 0 && (
        <ul className="space-y-2">
          {executors.map((x) => {
            const delegated = tree.resolutions.filter((c) => c.parentExecutorId === x.id)
            return (
              <li key={x.id} className="space-y-2">
                <div className="grid grid-cols-[7.5rem_1fr] gap-x-2">
                  <span className="text-muted-foreground">{roleName(x)}</span>
                  <span>
                    {x.executorId ? (
                      <ExecutorAvatar id={x.executorId} name={tree.names.get(x.executorId) ?? ''} withName />
                    ) : (
                      (x.unit ?? 'Невідомо')
                    )}
                    {x.state && (
                      <span className="text-muted-foreground">
                        {' · '}
                        {executorStates[x.state] ?? stateName(x.state)}
                        {x.executedAt && x.state === 'EXECUTED' ? ` ${formatDate(x.executedAt)}` : ''}
                      </span>
                    )}
                  </span>
                </div>
                {delegated.length > 0 && (
                  <div className="ml-3 space-y-2 border-l pl-3">
                    {delegated.map((c) => (
                      <ResolutionCard key={c.id} resolution={c} tree={tree} />
                    ))}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/**
 * A table cell summing up an appeal's resolutions, which opens them in a side panel beside the list, so one can go
 * through appeals without leaving it.
 */
export function ResolutionsCell({ appeal }: { appeal: Appeal }) {
  const [open, setOpen] = useState(false)
  if (appeal.resolutionCount === 0) return <span className="text-muted-foreground">—</span>

  return (
    // The panel renders elsewhere in the page, but its clicks still bubble here; the row must not open the appeal.
    <span onClick={(e) => e.stopPropagation()}>
      <Button variant="ghost" size="sm" className="-mx-2" onClick={() => setOpen(true)}>
        {appeal.resolutionState ? resolutionStateName(appeal.resolutionState) : 'Резолюції'}
        {appeal.resolutionCount > 1 && <span className="text-muted-foreground">+{appeal.resolutionCount - 1}</span>}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>
              Резолюції{' '}
              <EntityLink to={`/appeals/${appeal.id}`}>{appeal.regNumber ?? 'незареєстрованого звернення'}</EntityLink>
            </SheetTitle>
            <SheetDescription>Як звернення розписано в DocNet: виконавці й доручення.</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-4">{open && <ResolutionTree appealId={appeal.id} />}</div>
        </SheetContent>
      </Sheet>
    </span>
  )
}
