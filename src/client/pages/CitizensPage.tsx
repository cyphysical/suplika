import { RefreshCwIcon } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { remult } from 'remult'
import { type DataTableColumn } from '@/components/DataTable'
import { EntityLink } from '@/components/EntityLink'
import { EntityTable } from '@/components/EntityTable'
import { GenderSelect, genderName } from '@/components/GenderSelect'
import { IconButton } from '@/components/IconButton'
import { Pager } from '@/components/Pager'
import { ValueSelect } from '@/components/ValueSelect'
import { citizenDeletion } from '@/deletions'
import { errorText } from '@/errors'
import { formatDay } from '@/format'
import { Citizen } from '../../shared/Citizen'
import { CitizenImportDialog } from './CitizenImportDialog'
import { freshSeconds, useRefreshOnOpen } from '@/refreshOnOpen'
import { CitizensController } from '../../shared/CitizensController'

/** Citizens per page. */
const pageSize = 50

const repo = remult.repo(Citizen)

const citizenLabel = (c: Citizen) => c.fullName || 'громадянин без імені'

const columns: DataTableColumn<Citizen>[] = [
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
  const [citizens, setCitizens] = useState<Citizen[]>()
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string>()
  const [importing, setImporting] = useState(false)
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

  const onSearch = useCallback(
    (q: string) => setParams(listParams({ q, gender, region, locality })),
    [setParams, gender, region, locality],
  )
  const reload = () => setReloads((n) => n + 1)
  // The rows on the screen, read from DocNet again when they show.
  const refreshing = useRefreshOnOpen(
    (citizens ?? []).map((x) => x.id).join(','),
    async () =>
      (
        await CitizensController.refresh(
          citizens!.map((x) => x.id),
          freshSeconds,
        )
      ).refreshed,
    reload,
  )

  return (
    <>
      <EntityTable
        columns={columns}
        data={citizens}
        getRowId={(c) => c.id}
        rowLabel={citizenLabel}
        onRowClick={(c) => void navigate(`/citizens/${c.id}`)}
        empty={
          query ? 'Нікого не знайдено.' : 'Громадян ще немає. Імпортуйте їх з DocNet разом зі зверненнями або за ПІБ.'
        }
        deletion={citizenDeletion}
        onDeleted={reload}
        error={error}
        search={{
          value: query,
          onChange: onSearch,
          placeholder: 'ПІБ, адреса, телефон або email',
          label: 'Пошук за ПІБ, адресою, телефоном або email',
        }}
        filters={
          <>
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
          </>
        }
        actions={
          <IconButton
            label="Імпорт з DocNet: знайти громадян за ПІБ і вибрати, кого імпортувати"
            icon={<RefreshCwIcon className={refreshing ? 'animate-spin' : undefined} />}
            onClick={() => setImporting(true)}
          />
        }
        footer={
          <Pager
            total={total}
            page={page}
            pageSize={pageSize}
            noun="Громадян"
            onPage={(p) => setParams(listParams({ ...filters, page: p }))}
          />
        }
      />
      <CitizenImportDialog open={importing} onOpenChange={setImporting} onImported={reload} />
    </>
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
