import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { remult } from 'remult'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { DataTable, selectionColumn, type DataTableColumn, type RowSelectionState } from '@/components/DataTable'
import { GenderSelect, genderName } from '@/components/GenderSelect'
import { IconButton } from '@/components/IconButton'
import { ValueSelect } from '@/components/ValueSelect'
import { Input } from '@/components/ui/input'
import { errorText } from '@/errors'
import { formatDay } from '@/format'
import { EntityLink } from '@/components/EntityLink'
import { Citizen } from '../../shared/Citizen'
import { CitizensController } from '../../shared/CitizensController'
import { CitizenImportDialog } from './CitizenImportDialog'

/** Citizens per page. */
const pageSize = 50

const repo = remult.repo(Citizen)

const columns: DataTableColumn<Citizen>[] = [
  selectionColumn((c) => c.fullName || 'громадянин без імені'),
  {
    id: 'fullName',
    header: 'ПІБ',
    cell: ({ row }) => (
      <EntityLink to={`/citizens/${row.original.id}`}>{row.original.fullName || 'Без імені'}</EntityLink>
    ),
  },
  {
    id: 'birthDate',
    header: 'Дата народження',
    cell: ({ row }) => (row.original.birthDate ? formatDay(row.original.birthDate) : ''),
  },
  { id: 'gender', header: 'Стать', cell: ({ row }) => genderName(row.original.gender) },
  {
    id: 'address',
    header: 'Адреса',
    cell: ({ row }) => <span title={row.original.address ?? undefined}>{row.original.address ?? ''}</span>,
    meta: { className: 'max-w-80 truncate' },
  },
  {
    id: 'contacts',
    header: 'Телефон, email',
    cell: ({ row }) => [row.original.phones, row.original.emails].filter(Boolean).join(', '),
    meta: { className: 'max-w-56 truncate' },
  },
  { id: 'appealCount', header: 'Звернень у Супліці', cell: ({ row }) => row.original.appealCount },
]

/**
 * The stored citizens appeals come from, searchable by name, address, phone and email and filtered by gender, region
 * and locality, with the import from DocNet.
 */
export function CitizensPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
  const query = params.get('q') ?? ''
  const gender = params.get('gender') ?? undefined
  const region = params.get('region') ?? undefined
  const locality = params.get('locality') ?? undefined
  const filters = { q: query, gender, region, locality }
  const [regions, setRegions] = useState<string[]>([])
  const [localities, setLocalities] = useState<string[]>([])
  const [search, setSearch] = useState(query)
  const [citizens, setCitizens] = useState<Citizen[]>()
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string>()
  const [importing, setImporting] = useState(false)
  // The selected citizens on this page, by Suplika ID.
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [reloads, setReloads] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    let current = true
    const where = {
      ...(query
        ? {
            $or: [
              { fullName: { $contains: query } },
              { address: { $contains: query } },
              { phones: { $contains: query } },
              { emails: { $contains: query } },
            ],
          }
        : {}),
      ...(gender ? { gender } : {}),
      ...(region ? { region } : {}),
      ...(locality ? { locality } : {}),
    }
    Promise.all([repo.find({ where, page, limit: pageSize }), repo.count(where)])
      .then(([items, count]) => {
        if (!current) return
        setCitizens(items)
        setTotal(count)
        setRowSelection({})
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [page, query, gender, region, locality, reloads])

  // The regions and localities stored citizens live in, for the filters; localities of the chosen region only.
  useEffect(() => {
    let current = true
    Promise.all([
      repo.groupBy({ group: ['region'], orderBy: { region: 'asc' } }),
      repo.groupBy({ group: ['locality'], where: region ? { region } : {}, orderBy: { locality: 'asc' } }),
    ])
      .then(([r, l]) => {
        if (!current) return
        setRegions(r.flatMap((g) => (g.region ? [g.region] : [])))
        setLocalities(l.flatMap((g) => (g.locality ? [g.locality] : [])))
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [region, reloads])

  // Search as the user types, a moment after they stop.
  useEffect(() => {
    if (search === query) return
    const timer = setTimeout(() => setParams(listParams({ q: search, gender, region, locality })), 300)
    return () => clearTimeout(timer)
  }, [search, query, gender, region, locality, setParams])

  const selected = Object.keys(rowSelection)

  const deleteSelected = async () => {
    setDeleting(true)
    try {
      const deleted = await CitizensController.deleteCitizens(selected)
      toast.success(`Видалено громадян: ${deleted}`)
      setReloads((n) => n + 1)
    } catch (err) {
      toast.error(`Не вдалося видалити: ${errorText(err)}`)
    } finally {
      setDeleting(false)
      setConfirmingDelete(false)
    }
  }

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const goTo = (p: number) => setParams(listParams({ ...filters, page: p }))

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Input
            className="w-72"
            placeholder="ПІБ, адреса, телефон або email"
            aria-label="Пошук за ПІБ, адресою, телефоном або email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <GenderSelect value={gender} onChange={(g) => setParams(listParams({ ...filters, gender: g }))} />
          <ValueSelect
            label="Область або район"
            all="Усі області й райони"
            values={regions}
            value={region}
            onChange={(r) => setParams(listParams({ ...filters, region: r, locality: undefined }))}
          />
          <ValueSelect
            label="Населений пункт"
            all="Усі населені пункти"
            values={localities}
            value={locality}
            onChange={(l) => setParams(listParams({ ...filters, locality: l }))}
          />
          {selected.length > 0 && (
            <IconButton
              variant="outline"
              label={`Видалити вибраних громадян із Супліки (${selected.length})`}
              icon={<Trash2Icon />}
              disabled={deleting}
              onClick={() => setConfirmingDelete(true)}
            />
          )}
          <IconButton
            label="Імпорт з DocNet: знайти громадян за ПІБ і вибрати, кого імпортувати"
            icon={<DownloadIcon />}
            onClick={() => setImporting(true)}
          />
        </div>
      </div>

      {error && <p className="text-destructive">Не вдалося завантажити громадян: {error}</p>}

      {citizens !== undefined && (
        <DataTable
          columns={columns}
          data={citizens}
          getRowId={(c) => c.id}
          rowSelection={rowSelection}
          onRowSelectionChange={setRowSelection}
          onRowClick={(c) => void navigate(`/citizens/${c.id}`)}
          empty={
            query ? 'Нікого не знайдено.' : 'Громадян ще немає. Імпортуйте їх з DocNet разом зі зверненнями або за ПІБ.'
          }
        />
      )}

      <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Видалити вибраних громадян ({selected.length})?</AlertDialogTitle>
            <AlertDialogDescription>
              Громадян буде видалено із Супліки, а їхні звернення залишаться без громадянина, доки їх не імпортують
              знову. Якщо зверненню призначили громадянина в Супліці, це призначення також буде втрачено. У DocNet
              громадяни залишаться, і їх можна імпортувати знову.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Скасувати</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault()
                void deleteSelected()
              }}
            >
              Видалити
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CitizenImportDialog open={importing} onOpenChange={setImporting} onImported={() => setReloads((n) => n + 1)} />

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

/** The list's address parameters: only those set, and the page only past the first. */
function listParams(p: {
  q?: string
  gender?: string
  region?: string
  locality?: string
  page?: number
}): Record<string, string> {
  return {
    ...(p.q ? { q: p.q } : {}),
    ...(p.gender ? { gender: p.gender } : {}),
    ...(p.region ? { region: p.region } : {}),
    ...(p.locality ? { locality: p.locality } : {}),
    ...(p.page && p.page > 1 ? { page: String(p.page) } : {}),
  }
}
