import { RefreshCwIcon } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { remult } from 'remult'
import { type DataTableColumn } from '@/components/DataTable'
import { EntityTable } from '@/components/EntityTable'
import { executorDeletion } from '@/deletions'
import { IconButton } from '@/components/IconButton'
import { Pager } from '@/components/Pager'
import { errorText } from '@/errors'
import { Executor } from '../../shared/Executor'
import { ExecutorAvatar } from '@/components/ExecutorAvatar'
import { ExecutorImportDialog } from './ExecutorImportDialog'
import { freshSeconds, useRefreshOnOpen } from '@/refreshOnOpen'
import { ExecutorsController } from '../../shared/ExecutorsController'

/** Executors per page. */
const pageSize = 50

const repo = remult.repo(Executor)

const executorLabel = (e: Executor) => e.fullName || e.shortName || 'виконавець без імені'

const columns: DataTableColumn<Executor>[] = [
  {
    id: 'fullName',
    header: 'ПІБ',
    cell: ({ row }) => (
      <ExecutorAvatar
        id={row.original.id}
        name={row.original.fullName || row.original.shortName || 'Без імені'}
        withName
      />
    ),
  },
  {
    id: 'positions',
    header: 'Посади',
    cell: ({ row }) => <span title={row.original.positions}>{row.original.positions}</span>,
    meta: { className: 'max-w-xl truncate' },
  },
  { id: 'appealCount', header: 'Звернень у Супліці', cell: ({ row }) => row.original.appealCount },
]

/**
 * The staff members who execute appeals, imported from DocNet on their own or with their appeals. Roles will later
 * decide who sees this list.
 */
export function ExecutorsPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
  const query = params.get('q') ?? ''
  const [executors, setExecutors] = useState<Executor[]>()
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string>()
  const [importing, setImporting] = useState(false)
  const [reloads, setReloads] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    let current = true
    const where = query ? { $or: [{ fullName: { $contains: query } }, { positions: { $contains: query } }] } : {}
    Promise.all([repo.find({ where, page, limit: pageSize, orderBy: { fullName: 'asc' } }), repo.count(where)])
      .then(([items, count]) => {
        if (!current) return
        setExecutors(items)
        setTotal(count)
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [page, query, reloads])

  const onSearch = useCallback((q: string) => setParams(q ? { q } : {}), [setParams])
  const reload = () => setReloads((n) => n + 1)
  // The rows on the screen, read from DocNet again when they show.
  const refreshing = useRefreshOnOpen(
    (executors ?? []).map((x) => x.id).join(','),
    async () =>
      (
        await ExecutorsController.refresh(
          executors!.map((x) => x.id),
          freshSeconds,
        )
      ).refreshed,
    reload,
  )

  return (
    <>
      <EntityTable
        columns={columns}
        data={executors}
        getRowId={(e) => e.id}
        rowLabel={executorLabel}
        onRowClick={(e) => void navigate(`/executors/${e.id}`)}
        empty={query ? 'Нікого не знайдено.' : 'Виконавців ще немає. Імпортуйте їх з DocNet або разом зі зверненнями.'}
        deletion={executorDeletion}
        onDeleted={reload}
        error={error}
        search={{ value: query, onChange: onSearch, placeholder: 'ПІБ або посада', label: 'Пошук за ПІБ або посадою' }}
        actions={
          <IconButton
            label="Імпорт з DocNet: показати працівників на посадах і вибрати, кого імпортувати"
            icon={<RefreshCwIcon className={refreshing ? 'animate-spin' : undefined} />}
            onClick={() => setImporting(true)}
          />
        }
        footer={
          <Pager
            total={total}
            page={page}
            pageSize={pageSize}
            noun="Виконавців"
            onPage={(p) => setParams({ ...(query ? { q: query } : {}), ...(p === 1 ? {} : { page: String(p) }) })}
          />
        }
      />
      <ExecutorImportDialog open={importing} onOpenChange={setImporting} onImported={reload} />
    </>
  )
}
