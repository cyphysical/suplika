import { ChevronLeftIcon, ChevronRightIcon, Loader2Icon, RefreshCwIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { remult } from 'remult'
import { toast } from 'sonner'
import { DataTable, type DataTableColumn } from '@/components/DataTable'
import { IconButton } from '@/components/IconButton'
import { Input } from '@/components/ui/input'
import { errorText } from '@/errors'
import { formatDay } from '@/format'
import { Citizen } from '../../shared/Citizen'
import { CitizensController } from '../../shared/CitizensController'

/** Citizens per page. */
const pageSize = 50

const repo = remult.repo(Citizen)

const columns: DataTableColumn<Citizen>[] = [
  {
    id: 'fullName',
    header: 'ПІБ',
    cell: ({ row }) => (
      <Link to={`/citizens/${row.original.id}`} onClick={(e) => e.stopPropagation()} className="font-medium">
        {row.original.fullName || 'Без імені'}
      </Link>
    ),
  },
  {
    id: 'birthDate',
    header: 'Дата народження',
    cell: ({ row }) => (row.original.birthDate ? formatDay(row.original.birthDate) : ''),
  },
  { id: 'appealCount', header: 'Звернень у Супліці', cell: ({ row }) => row.original.appealCount },
]

/** The citizens appeals come from, searchable by name, with the sync of DocNet's register. */
export function CitizensPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
  const query = params.get('q') ?? ''
  const [search, setSearch] = useState(query)
  const [citizens, setCitizens] = useState<Citizen[]>()
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string>()
  const [syncing, setSyncing] = useState(false)
  const [reloads, setReloads] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    let current = true
    const where = query ? { fullName: { $contains: query } } : {}
    Promise.all([repo.find({ where, page, limit: pageSize }), repo.count(where)])
      .then(([items, count]) => {
        if (!current) return
        setCitizens(items)
        setTotal(count)
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [page, query, reloads])

  // Search as the user types, a moment after they stop.
  useEffect(() => {
    if (search === query) return
    const timer = setTimeout(() => setParams(search ? { q: search } : {}), 300)
    return () => clearTimeout(timer)
  }, [search, query, setParams])

  const syncAll = async () => {
    setSyncing(true)
    try {
      const r = await CitizensController.syncAll()
      toast.success(`Синхронізовано громадян: ${r.citizens}. Прив'язано до звернень: ${r.appealsLinked}`)
      setReloads((n) => n + 1)
    } catch (err) {
      toast.error(`Не вдалося синхронізувати громадян: ${errorText(err)}`)
    } finally {
      setSyncing(false)
    }
  }

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const goTo = (p: number) => setParams({ ...(query ? { q: query } : {}), ...(p === 1 ? {} : { page: String(p) }) })

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="ml-auto flex items-center gap-2">
          <Input
            className="w-72"
            placeholder="Пошук за ПІБ"
            aria-label="Пошук за ПІБ"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <IconButton
            label={
              syncing
                ? 'Синхронізуємо громадян з DocNet…'
                : 'Синхронізувати всіх громадян з DocNet: додати нових і оновити наявних'
            }
            icon={syncing ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            disabled={syncing}
            onClick={() => void syncAll()}
          />
        </div>
      </div>

      {error && <p className="text-destructive">Не вдалося завантажити громадян: {error}</p>}

      {citizens !== undefined && (
        <DataTable
          columns={columns}
          data={citizens}
          getRowId={(c) => c.id}
          onRowClick={(c) => void navigate(`/citizens/${c.id}`)}
          empty={query ? 'Нікого не знайдено.' : 'Громадян ще немає. Синхронізуйте їх з DocNet.'}
        />
      )}

      {total > 0 && (
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span>
            Громадян: {total}. Сторінка {page} з {pages}
          </span>
          <div className="ml-auto flex gap-2">
            <IconButton
              variant="outline"
              size="icon-sm"
              label="Попередня сторінка"
              icon={<ChevronLeftIcon />}
              disabled={page <= 1}
              onClick={() => goTo(page - 1)}
            />
            <IconButton
              variant="outline"
              size="icon-sm"
              label="Наступна сторінка"
              icon={<ChevronRightIcon />}
              disabled={page >= pages}
              onClick={() => goTo(page + 1)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
