import { DownloadIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { remult } from 'remult'
import { DataTable, type DataTableColumn } from '@/components/DataTable'
import { IconButton } from '@/components/IconButton'
import { Input } from '@/components/ui/input'
import { errorText } from '@/errors'
import { Executor } from '../../shared/Executor'
import { ExecutorImportDialog } from './ExecutorImportDialog'

const repo = remult.repo(Executor)

const columns: DataTableColumn<Executor>[] = [
  {
    id: 'fullName',
    header: 'ПІБ',
    cell: ({ row }) => (
      <Link to={`/executors/${row.original.id}`} onClick={(e) => e.stopPropagation()} className="font-medium">
        {row.original.fullName || row.original.shortName || 'Без імені'}
      </Link>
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
  const query = params.get('q') ?? ''
  const [search, setSearch] = useState(query)
  const [executors, setExecutors] = useState<Executor[]>()
  const [error, setError] = useState<string>()
  const [importing, setImporting] = useState(false)
  const [reloads, setReloads] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    let current = true
    repo
      .find({
        where: query ? { $or: [{ fullName: { $contains: query } }, { positions: { $contains: query } }] } : {},
      })
      .then((e) => {
        if (!current) return
        setExecutors(e)
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [query, reloads])

  // Search as the user types, a moment after they stop.
  useEffect(() => {
    if (search === query) return
    const timer = setTimeout(() => setParams(search ? { q: search } : {}), 300)
    return () => clearTimeout(timer)
  }, [search, query, setParams])

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="ml-auto flex items-center gap-2">
          <Input
            className="w-72"
            placeholder="ПІБ або посада"
            aria-label="Пошук за ПІБ або посадою"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <IconButton
            label="Імпорт з DocNet: показати працівників на посадах і вибрати, кого імпортувати"
            icon={<DownloadIcon />}
            onClick={() => setImporting(true)}
          />
        </div>
      </div>

      {error && <p className="text-destructive">Не вдалося завантажити виконавців: {error}</p>}

      <ExecutorImportDialog open={importing} onOpenChange={setImporting} onImported={() => setReloads((n) => n + 1)} />

      {executors !== undefined && (
        <>
          <DataTable
            columns={columns}
            data={executors}
            getRowId={(e) => e.id}
            onRowClick={(e) => void navigate(`/executors/${e.id}`)}
            empty={
              query ? 'Нікого не знайдено.' : 'Виконавців ще немає. Імпортуйте їх з DocNet або разом зі зверненнями.'
            }
          />
          <p className="text-sm text-muted-foreground">Виконавців: {executors.length}</p>
        </>
      )}
    </div>
  )
}
