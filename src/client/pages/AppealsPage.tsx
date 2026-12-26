import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { remult, type EntityFilter } from 'remult'
import { appealColumns, appealLabel, useAppealColumnVisibility } from '@/appealColumns'
import { ColumnFiltersContext, type ColumnFilters, type FilterOption } from '@/components/ColumnFilter'
import { EntityTable } from '@/components/EntityTable'
import { resolutionStateName } from '@/resolutions'
import { stateName } from '@/states'
import { NewAppealsButton, RefreshButton } from '@/components/RefreshButton'
import { freshSeconds, useRefreshOnOpen } from '@/refreshOnOpen'
import { ImportController } from '../../shared/ImportController'
import { Pager } from '@/components/Pager'
import { appealDeletion } from '@/deletions'
import { errorText } from '@/errors'
import { Appeal } from '../../shared/Appeal'
import { Executor } from '../../shared/Executor'

/** Appeals per page. */
const pageSize = 50

const repo = remult.repo(Appeal)

/**
 * Appeals whose registration number, citizen, executor, state or type contains every word of the query, ignoring case:
 * «Петренко 2024» finds Petrenko's appeals numbered with 2024.
 */
function appealSearch(query: string): EntityFilter<Appeal> {
  const words = query.split(/\s+/).filter(Boolean)
  if (words.length === 0) return {}
  return {
    $and: words.map((w) => ({
      $or: [
        { regNumber: { $contains: w } },
        { citizenName: { $contains: w } },
        { executor: { $contains: w } },
        { state: { $contains: w } },
        { appealType: { $contains: w } },
        { questionName: { $contains: w } },
      ],
    })),
  }
}

/** The columns that filter, each by its address parameter; «-» stands for an empty value. */
const filterParams = { state: 'state', appealType: 'type', executor: 'executor', resolutions: 'resolution' } as const
type FilterColumn = keyof typeof filterParams
const none = '-'

/** The filter on one column: rows with any of the values, «-» matching an empty one. */
function anyOf<K extends 'state' | 'appealType' | 'executorId' | 'resolutionState'>(
  field: K,
  values: string[],
): EntityFilter<Appeal> {
  if (values.length === 0) return {}
  const set = values.filter((v) => v !== none)
  const or: EntityFilter<Appeal>[] = []
  if (set.length > 0) or.push({ [field]: { $in: set } } as EntityFilter<Appeal>)
  if (values.includes(none)) or.push({ [field]: null } as EntityFilter<Appeal>)
  return { $or: or }
}

/** The main screen: the imported appeals, newest modified first, and the way to the import screen. */
export function AppealsPage() {
  const [columnVisibility, setColumnVisibility] = useAppealColumnVisibility()
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
  const query = params.get('q') ?? ''
  // The chosen values of each filter, kept while the address stays the same.
  const chosen = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(filterParams).map(([column, param]) => [
          column,
          params.get(param)?.split(',').filter(Boolean) ?? [],
        ]),
      ) as Record<FilterColumn, string[]>,
    [params],
  )
  const [options, setOptions] = useState<ColumnFilters['options']>({})
  const [appeals, setAppeals] = useState<Appeal[]>()
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string>()
  // Incremented to load the page again after an import or a deletion.
  const [reloads, setReloads] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    let current = true
    const where: EntityFilter<Appeal> = {
      $and: [
        appealSearch(query),
        anyOf('state', chosen.state),
        anyOf('appealType', chosen.appealType),
        anyOf('executorId', chosen.executor),
        anyOf('resolutionState', chosen.resolutions),
      ],
    }
    Promise.all([
      repo.find({ where, page, limit: pageSize, orderBy: { modifiedAt: 'desc', id: 'desc' } }),
      repo.count(where),
    ])
      .then(([items, count]) => {
        if (!current) return
        setAppeals(items)
        setTotal(count)
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [page, query, chosen, reloads])

  // The values each filter offers, with how many stored appeals have each.
  useEffect(() => {
    let current = true
    Promise.all([
      repo.groupBy({ group: ['state'] }),
      repo.groupBy({ group: ['appealType'] }),
      repo.groupBy({ group: ['executorId'] }),
      repo.groupBy({ group: ['resolutionState'] }),
      remult.repo(Executor).find(),
    ])
      .then(([states, types, executors, resolutions, people]) => {
        if (!current) return
        const names = new Map(people.map((p) => [p.id, p.fullName || p.shortName]))
        const option = (value: string | null, label: ReactNode, count: number): FilterOption =>
          value === null
            ? { value: none, label: <span className="text-muted-foreground">{label}</span>, count }
            : { value, label, count }
        const byLabel = (a: FilterOption, b: FilterOption) =>
          (a.value === none ? -1 : b.value === none ? 1 : 0) || String(a.label).localeCompare(String(b.label), 'uk')
        setOptions({
          state: states.map((g) => option(g.state, stateName(g.state), g.$count)).sort(byLabel),
          appealType: types.map((g) => option(g.appealType, g.appealType ?? 'Не вказано', g.$count)).sort(byLabel),
          executor: executors
            .map((g) =>
              option(g.executorId, g.executorId ? (names.get(g.executorId) ?? 'Невідомий') : 'Не призначено', g.$count),
            )
            .sort(byLabel),
          resolutions: resolutions
            .map((g) =>
              option(
                g.resolutionState,
                g.resolutionState ? resolutionStateName(g.resolutionState) : 'Немає резолюції',
                g.$count,
              ),
            )
            .sort(byLabel),
        })
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [reloads])

  /** The address for a search and filters, on the first page unless given another. */
  const listParams = useCallback(
    (q: string, filters: Record<FilterColumn, string[]>, p = 1): Record<string, string> => ({
      ...(q ? { q } : {}),
      ...Object.fromEntries(
        Object.entries(filters).flatMap(([column, values]) =>
          values.length ? [[filterParams[column as FilterColumn], values.join(',')]] : [],
        ),
      ),
      ...(p > 1 ? { page: String(p) } : {}),
    }),
    [],
  )
  // A new search or filter starts on the first page.
  const onSearch = useCallback((q: string) => setParams(listParams(q, chosen)), [setParams, listParams, chosen])
  const filters: ColumnFilters = {
    chosen,
    options,
    onChange: (column, values) => setParams(listParams(query, { ...chosen, [column]: values })),
  }
  const filtered = Object.values(chosen).some((v) => v.length > 0)
  const reload = () => setReloads((n) => n + 1)
  // The rows on the screen, read from DocNet again when they show.
  const refreshing = useRefreshOnOpen(
    (appeals ?? []).map((a) => a.id).join(','),
    async () =>
      (
        await ImportController.refresh(
          appeals!.map((a) => a.id),
          freshSeconds,
        )
      ).refreshed,
    reload,
  )

  return (
    <ColumnFiltersContext value={filters}>
      <EntityTable
        columns={appealColumns}
        data={appeals}
        getRowId={(a) => a.id}
        rowLabel={appealLabel}
        onRowClick={(a) => void navigate(`/appeals/${a.id}`)}
        empty={query || filtered ? 'Нічого не знайдено.' : 'Звернень ще немає. Натисніть «Імпорт з DocNet».'}
        deletion={appealDeletion}
        onDeleted={reload}
        error={error}
        search={{
          value: query,
          onChange: onSearch,
          placeholder: 'Номер, громадянин, виконавець, стан або тип',
          label: 'Пошук звернень за номером, громадянином, виконавцем, станом або типом',
          className: 'w-80',
        }}
        columnVisibility={columnVisibility}
        onColumnVisibilityChange={setColumnVisibility}
        actions={(selected) =>
          selected.length > 0 ? (
            <RefreshButton
              variant="default"
              appealIds={selected}
              label={`Оновити вибрані звернення з DocNet, з резолюціями (${selected.length})`}
              onRefreshed={reload}
            />
          ) : (
            <NewAppealsButton onImported={reload} running={refreshing} />
          )
        }
        footer={
          <Pager
            total={total}
            page={page}
            pageSize={pageSize}
            noun="Звернень"
            onPage={(p) => setParams(listParams(query, chosen, p))}
          />
        }
      />
    </ColumnFiltersContext>
  )
}
