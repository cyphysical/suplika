import { useState } from 'react'
import type { ColumnVisibilityState, DataTableColumn } from '@/components/DataTable'
import { Badge } from '@/components/ui/badge'
import { formatDate, formatDateTime, formatDay } from '@/format'
import { stateName } from '@/states'
import { EntityLink } from '@/components/EntityLink'
import { ResolutionsCell } from '@/resolutions'
import { FilterHeader } from '@/components/ColumnFilter'
import { ExecutorAvatar } from '@/components/ExecutorAvatar'
import type { Appeal } from '../shared/Appeal'

/** An appeal's name in a table, for screen readers. */
export const appealLabel = (a: Appeal) => a.regNumber ?? 'незареєстроване звернення'

/** The columns of a table of stored appeals. */
export const appealColumns: DataTableColumn<Appeal>[] = [
  {
    id: 'regNumber',
    // Always shown: it names the appeal and opens it.
    enableHiding: false,
    header: 'Реєстраційний номер',
    // A link as well as a clickable row, so the appeal opens from the keyboard too.
    cell: ({ row }) => (
      <EntityLink
        to={`/appeals/${row.original.id}`}
        className={row.original.regNumber ? undefined : 'font-normal text-muted-foreground'}
      >
        {row.original.regNumber ?? 'Не зареєстровано'}
      </EntityLink>
    ),
  },
  {
    id: 'regDate',
    header: 'Дата реєстрації',
    cell: ({ row }) => (row.original.regDate ? formatDate(row.original.regDate) : ''),
  },
  {
    id: 'citizen',
    header: 'Громадянин',
    cell: ({ row }) =>
      row.original.citizenId ? (
        <EntityLink to={`/citizens/${row.original.citizenId}`}>{row.original.citizenName}</EntityLink>
      ) : (
        ''
      ),
    meta: { className: 'max-w-56 truncate' },
  },
  {
    id: 'state',
    header: () => <FilterHeader column="state" title="Стан" />,
    cell: ({ row }) => <Badge variant="secondary">{stateName(row.original.state)}</Badge>,
    meta: { title: 'Стан' },
  },
  {
    id: 'resolutions',
    header: () => <FilterHeader column="resolutions" title="Резолюції" />,
    cell: ({ row }) => <ResolutionsCell appeal={row.original} />,
    meta: { title: 'Резолюції' },
  },
  {
    id: 'appealType',
    header: () => <FilterHeader column="appealType" title="Тип" />,
    cell: ({ row }) => row.original.appealType ?? '',
    meta: { title: 'Тип' },
  },
  {
    id: 'consideredBy',
    header: 'На розгляді у',
    // As the executor: the person's avatar, or the post the appeal will go to, as DocNet captions it.
    cell: ({ row }) =>
      row.original.consideredById ? (
        <ExecutorAvatar
          id={row.original.consideredById}
          name={row.original.consideredByName ?? row.original.consideredBy ?? ''}
        />
      ) : (
        <span className="text-muted-foreground" title={row.original.consideredBy ?? undefined}>
          {row.original.consideredBy ?? ''}
        </span>
      ),
    meta: { className: 'max-w-56 truncate', title: 'На розгляді у' },
  },
  {
    id: 'executor',
    header: () => <FilterHeader column="executor" title="Виконавець" />,
    // The person's avatar, named in its tooltip; a position without a person, as DocNet captions it.
    cell: ({ row }) =>
      row.original.executorId ? (
        <ExecutorAvatar id={row.original.executorId} name={row.original.executorName ?? row.original.executor ?? ''} />
      ) : (
        <span className="text-muted-foreground" title={row.original.executor ?? undefined}>
          {row.original.executor ?? ''}
        </span>
      ),
    meta: { className: 'max-w-56 truncate', title: 'Виконавець' },
  },
  {
    id: 'questionGroup',
    header: 'Група питань',
    cell: ({ row }) => (
      <span title={row.original.questionGroupName ?? undefined}>{row.original.questionGroupName ?? ''}</span>
    ),
    meta: { className: 'max-w-48 truncate', title: 'Група питань' },
  },
  {
    id: 'question',
    header: 'Основне питання',
    cell: ({ row }) => <span title={row.original.questionName ?? undefined}>{row.original.questionName ?? ''}</span>,
    meta: { className: 'max-w-64 truncate', title: 'Основне питання' },
  },
  {
    id: 'executionTerm',
    header: 'Термін виконання',
    cell: ({ row }) => (row.original.executionTerm ? formatDay(row.original.executionTerm) : ''),
  },
  { id: 'modifiedAt', header: 'Змінено в DocNet', cell: ({ row }) => formatDateTime(row.original.modifiedAt) },
]

const storageKey = 'suplika.appealColumns'

/**
 * Which appeals columns show, kept across visits and shared by every table of appeals. Columns not in it show, so a
 * column added later shows until hidden.
 */
export function useAppealColumnVisibility(): [ColumnVisibilityState, (v: ColumnVisibilityState) => void] {
  const [visibility, setState] = useState<ColumnVisibilityState>(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? '{}') as ColumnVisibilityState
    } catch {
      return {}
    }
  })
  const set = (v: ColumnVisibilityState) => {
    localStorage.setItem(storageKey, JSON.stringify(v))
    setState(v)
  }
  return [visibility, set]
}
