import { ArrowLeftIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { remult } from 'remult'
import { appealColumns, appealLabel, useAppealColumnVisibility } from '@/appealColumns'
import { EntityTable } from '@/components/EntityTable'
import { RefreshButton } from '@/components/RefreshButton'
import { freshSeconds, useRefreshOnOpen } from '@/refreshOnOpen'
import { CitizensController } from '../../shared/CitizensController'
import { ImportController } from '../../shared/ImportController'
import { appealDeletion } from '@/deletions'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { errorText } from '@/errors'
import { formatDateTime, formatDay } from '@/format'
import { Appeal } from '../../shared/Appeal'
import { Citizen, genders } from '../../shared/Citizen'

/** One citizen: who they are, and every stored appeal assigned to them. */
export function CitizenPage() {
  // The columns chosen on every table of appeals.
  const [columnVisibility, setColumnVisibility] = useAppealColumnVisibility()
  const { id = '' } = useParams()
  const [citizen, setCitizen] = useState<Citizen | null>()
  const [appeals, setAppeals] = useState<Appeal[]>()
  const [error, setError] = useState<string>()
  // Incremented to load the appeals again after a deletion.
  const [reloads, setReloads] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    let current = true
    Promise.all([
      remult.repo(Citizen).findId(id),
      remult.repo(Appeal).find({ where: { citizenId: id }, orderBy: { modifiedAt: 'desc', id: 'desc' } }),
    ])
      .then(([c, a]) => {
        if (!current) return
        setCitizen(c ?? null)
        setAppeals(a)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [id, reloads])

  // The citizen and their appeals as DocNet has them now, read in the background while the copy shows.
  useRefreshOnOpen(
    appeals === undefined ? '' : [id, ...appeals.map((a) => a.id)].join(','),
    async () =>
      (await CitizensController.refresh([id], freshSeconds)).refreshed +
      (
        await ImportController.refresh(
          appeals!.map((a) => a.id),
          freshSeconds,
        )
      ).refreshed,
    () => setReloads((n) => n + 1),
  )

  const back = (
    <Link to="/citizens" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeftIcon className="size-4" /> До списку громадян
    </Link>
  )

  if (error) {
    return (
      <div className="space-y-4">
        {back}
        <p className="text-destructive">Не вдалося завантажити громадянина: {error}</p>
      </div>
    )
  }

  if (citizen === undefined) return <div className="space-y-4">{back}</div>
  if (citizen === null) {
    return (
      <div className="space-y-4">
        {back}
        <p>Громадянина не знайдено.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {back}
      <Card>
        <CardHeader>
          <CardTitle>{citizen.fullName || 'Без імені'}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-muted-foreground">Дата народження</dt>
              <dd>{citizen.birthDate ? formatDay(citizen.birthDate) : 'Невідома'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Стать</dt>
              <dd>{genders[citizen.gender] ?? citizen.gender}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Звернень у Супліці</dt>
              <dd>{citizen.appealCount}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Синхронізовано з DocNet</dt>
              <dd>{formatDateTime(citizen.importedAt)}</dd>
            </div>
          </dl>
          <dl className="mt-6 grid gap-x-8 gap-y-3 border-t pt-4 text-sm sm:grid-cols-4">
            <div className="sm:col-span-4">
              <dt className="text-muted-foreground">Адреса</dt>
              <dd>{citizen.address ?? 'Невідома'}</dd>
            </div>
            {(
              [
                ['Індекс', citizen.postalCode],
                ['Область або район', citizen.region],
                ['Населений пункт', citizen.locality],
                ['Район міста', citizen.district],
                ['Вулиця', citizen.street],
                [
                  'Будинок',
                  [citizen.building, citizen.housing && `корп. ${citizen.housing}`].filter(Boolean).join(', '),
                ],
                ['Квартира', citizen.room],
                ['Телефон', citizen.phones],
                ['Email', citizen.emails],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd>{value || '—'}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <EntityTable
        title={<h2 className="font-semibold">Звернення громадянина</h2>}
        columns={appealColumns}
        columnVisibility={columnVisibility}
        onColumnVisibilityChange={setColumnVisibility}
        data={appeals}
        getRowId={(a) => a.id}
        rowLabel={appealLabel}
        onRowClick={(a) => void navigate(`/appeals/${a.id}`)}
        empty="У Супліці звернень цього громадянина немає."
        deletion={appealDeletion}
        onDeleted={() => setReloads((n) => n + 1)}
        actions={(selected) =>
          selected.length > 0 && (
            <RefreshButton
              variant="default"
              appealIds={selected}
              label={`Оновити вибрані звернення з DocNet, з резолюціями (${selected.length})`}
              onRefreshed={() => setReloads((n) => n + 1)}
            />
          )
        }
      />
    </div>
  )
}
