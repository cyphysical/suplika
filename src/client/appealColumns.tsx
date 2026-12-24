import { Link } from 'react-router'
import type { DataTableColumn } from '@/components/DataTable'
import { Badge } from '@/components/ui/badge'
import { formatDate, formatDateTime, formatDay } from '@/format'
import { stateName } from '@/states'
import type { Appeal } from '../shared/Appeal'

/** The columns of a table of stored appeals; add selectionColumn in front for checkboxes. */
export const appealColumns: DataTableColumn<Appeal>[] = [
  {
    id: 'regNumber',
    header: 'Реєстраційний номер',
    // A link as well as a clickable row, so the appeal opens from the keyboard too.
    cell: ({ row }) => (
      <Link
        to={`/appeals/${row.original.id}`}
        onClick={(e) => e.stopPropagation()}
        className={row.original.regNumber ? 'font-medium' : 'text-muted-foreground'}
      >
        {row.original.regNumber ?? 'Не зареєстровано'}
      </Link>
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
        <Link to={`/citizens/${row.original.citizenId}`} onClick={(e) => e.stopPropagation()}>
          {row.original.citizenName}
        </Link>
      ) : (
        ''
      ),
    meta: { className: 'max-w-56 truncate' },
  },
  {
    id: 'state',
    header: 'Стан',
    cell: ({ row }) => <Badge variant="secondary">{stateName(row.original.state)}</Badge>,
  },
  { id: 'appealType', header: 'Тип', cell: ({ row }) => row.original.appealType ?? '' },
  {
    id: 'executor',
    header: 'Виконавець',
    cell: ({ row }) =>
      row.original.executorId ? (
        <Link to={`/executors/${row.original.executorId}`} onClick={(e) => e.stopPropagation()}>
          {row.original.executor}
        </Link>
      ) : (
        (row.original.executor ?? '')
      ),
    meta: { className: 'max-w-56 truncate' },
  },
  {
    id: 'executionTerm',
    header: 'Термін виконання',
    cell: ({ row }) => (row.original.executionTerm ? formatDay(row.original.executionTerm) : ''),
  },
  { id: 'modifiedAt', header: 'Змінено в DocNet', cell: ({ row }) => formatDateTime(row.original.modifiedAt) },
  { id: 'scan', header: 'Скан', cell: ({ row }) => <ScanBadge appeal={row.original} /> },
]

/** Whether the appeal's scan is stored, still to be downloaded, or missing because the appeal has no document. */
export function ScanBadge({ appeal }: { appeal: Appeal }) {
  if (appeal.fileMd5 === null) {
    return <span className="text-muted-foreground">Немає</span>
  }

  return appeal.scanStored ? <Badge>Завантажено</Badge> : <Badge variant="outline">Ще не завантажено</Badge>
}
