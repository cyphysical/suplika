import { useEffect, useState } from 'react'
import { remult } from 'remult'
import { toast } from 'sonner'
import { ExecutorAvatar } from '@/components/ExecutorAvatar'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { errorText } from '@/errors'
import { cn } from '@/lib/utils'
import { Appeal } from '../../shared/Appeal'
import { AppealsController } from '../../shared/AppealsController'
import { Executor } from '../../shared/Executor'

/** Executors listed at once; a search narrows them on the server. */
const shown = 50

/** What the picker knows of a single appeal, to suggest and mark executors. */
export interface PickedAppeal {
  id: string
  citizenId: string | null
  /** DocNet's executor. */
  executorId: string | null
  /** The executor assigned in Suplika, not yet in DocNet. */
  assignedExecutorId: string | null
}

/**
 * A window to assign an executor to appeals, in Suplika only: each person with their workload, the appeals not yet
 * closed they execute. For one appeal it first suggests who executed the citizen's earlier appeals, and offers to drop
 * an assignment made in Suplika.
 */
export function ExecutorPicker({
  open,
  onOpenChange,
  appealIds,
  appeal,
  onAssigned,
  onPick,
  exclude = [],
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  appealIds: string[]
  /** Given when assigning one appeal. */
  appeal?: PickedAppeal
  onAssigned?: () => void
  /**
   * Given to pick someone instead of assigning them, such as to add a person to a draft resolution: the picker then
   * only hands the person over, and leaves out those in exclude.
   */
  onPick?: (executor: Executor) => void
  exclude?: string[]
}) {
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<Executor[]>()
  // Who executed the citizen's other appeals, kept with the citizen they were found for.
  const [suggested, setSuggested] = useState<{ citizenId: string; people: { executor: Executor; appeals: number }[] }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!open) return
    let current = true
    const q = search.trim()
    const timer = setTimeout(
      () => {
        remult
          .repo(Executor)
          .find({ where: q ? { fullName: { $contains: q } } : {}, orderBy: { fullName: 'asc' }, limit: shown })
          .then((e) => {
            if (!current) return
            setFound(e)
            setError(undefined)
          })
          .catch((err: unknown) => current && setError(errorText(err)))
      },
      q ? 300 : 0,
    )
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [open, search])

  // Most often first.
  const citizenId = appeal?.citizenId ?? null
  const appealId = appeal?.id
  useEffect(() => {
    if (!open || citizenId === null) return
    let current = true
    remult
      .repo(Appeal)
      .groupBy({
        group: ['currentExecutorId'],
        where: { citizenId, id: { $ne: appealId }, currentExecutorId: { $ne: null } },
      })
      .then(async (groups) => {
        const people = await remult
          .repo(Executor)
          .find({ where: { id: { $in: groups.map((g) => g.currentExecutorId!) } } })
        const counts = new Map(groups.map((g) => [g.currentExecutorId, g.$count]))
        if (!current) return
        setSuggested({
          citizenId,
          people: people
            .map((executor) => ({ executor, appeals: counts.get(executor.id) ?? 0 }))
            .sort((a, b) => b.appeals - a.appeals),
        })
      })
      // Suggestions are a help, not needed to assign; without them the full list remains.
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [open, citizenId, appealId])

  const assign = async (executor: Executor | null) => {
    if (onPick && executor) {
      onPick(executor)
      onOpenChange(false)
      setSearch('')
      return
    }
    setBusy(true)
    try {
      const changed = await AppealsController.assignExecutor(appealIds, executor?.id ?? null)
      onOpenChange(false)
      setSearch('')
      if (executor === null) toast.success('Проєкт резолюції видалено')
      else if (appealIds.length === 1) toast.success(`Призначено виконавця: ${executor.fullName}`)
      else toast.success(`Призначено виконавця ${executor.fullName}: змінено звернень ${changed} з ${appealIds.length}`)
      onAssigned?.()
    } catch (err) {
      toast.error(`Не вдалося призначити виконавця: ${errorText(err)}`)
    } finally {
      setBusy(false)
    }
  }

  const earlier = suggested && suggested.citizenId === citizenId ? suggested.people : []
  const current = onPick ? null : (appeal?.assignedExecutorId ?? appeal?.executorId ?? null)
  const row = (e: Executor, note?: string) => (
    <li key={e.id}>
      <Button
        variant="ghost"
        className={cn('h-auto w-full justify-start gap-3 py-2 text-left', e.id === current && 'bg-muted')}
        disabled={busy || e.id === current}
        onClick={() => void assign(e)}
      >
        {/* The avatar links to the person; here the whole row assigns. */}
        <span className="pointer-events-none">
          <ExecutorAvatar id={e.id} name={e.fullName} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate">{e.fullName}</span>
          <span className="truncate text-xs text-muted-foreground">
            {[note, e.id === appeal?.executorId ? 'виконавець у DocNet' : '', e.positions].filter(Boolean).join(' · ')}
          </span>
        </span>
        <span
          className="shrink-0 text-xs text-muted-foreground tabular-nums"
          title="Незакриті звернення, де ця людина виконавець"
        >
          у роботі: {e.openAppealCount}
        </span>
      </Button>
    </li>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {onPick
              ? 'Додати виконавця до резолюції'
              : appealIds.length === 1
                ? 'Призначити виконавця'
                : `Призначити виконавця: звернень ${appealIds.length}`}
          </DialogTitle>
          <DialogDescription>
            {onPick
              ? 'Навантаження — незакриті звернення, де людина вже виконавець.'
              : 'Виконавець стає відповідальним у проєкті резолюції. Проєкт зберігається лише в Супліці й ще не надісланий у DocNet.'}
          </DialogDescription>
        </DialogHeader>
        <Input
          autoFocus
          placeholder="Пошук за ПІБ"
          aria-label="Пошук виконавця за ПІБ"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="max-h-96 space-y-3 overflow-auto">
          {!search.trim() && earlier.length > 0 && (
            <section>
              <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">
                Виконували попередні звернення громадянина
              </h3>
              <ul className="space-y-1">
                {earlier
                  .filter(({ executor }) => !exclude.includes(executor.id))
                  .map(({ executor, appeals }) => row(executor, `звернень громадянина: ${appeals}`))}
              </ul>
            </section>
          )}
          <section>
            {!search.trim() && earlier.length > 0 && (
              <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">Усі виконавці</h3>
            )}
            <ul className="space-y-1">
              {found?.filter((e) => !exclude.includes(e.id)).map((e) => row(e))}
              {found?.length === 0 && (
                <li className="py-4 text-center text-sm text-muted-foreground">
                  {search.trim() ? 'Нікого не знайдено.' : 'Виконавців ще немає. Імпортуйте їх з DocNet.'}
                </li>
              )}
            </ul>
          </section>
        </div>
        {!onPick && appeal?.assignedExecutorId && (
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => void assign(null)}>
              Видалити проєкт резолюції
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
