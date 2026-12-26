import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { remult } from 'remult'
import { EntityLink } from '@/components/EntityLink'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { errorText } from '@/errors'
import { formatDate, formatDay } from '@/format'
import { freshSeconds, useRefreshOnOpen } from '@/refreshOnOpen'
import { stateName } from '@/states'
import { Appeal } from '../shared/Appeal'
import { Citizen, genders } from '../shared/Citizen'
import { CitizensController } from '../shared/CitizensController'
import { ImportController } from '../shared/ImportController'

/** The address parameter that opens a citizen over the page: ?citizen=<Suplika ID>. */
export const citizenParam = 'citizen'

/** The address of the page open with the citizen opened over it. */
export function useCitizenHref(): (id: string) => string {
  const { pathname, search } = useLocation()
  return (id) => {
    const params = new URLSearchParams(search)
    params.set(citizenParam, id)
    return `${pathname}?${params}`
  }
}

/** A citizen's name that opens them over the page, as everywhere a citizen is named. */
export function CitizenLink({ id, children }: { id: string; children: ReactNode }) {
  const href = useCitizenHref()
  return <EntityLink to={href(id)}>{children}</EntityLink>
}

/**
 * A citizen at a glance, over whatever page is open: who they are and their appeals in Suplika. Opened by ?citizen= in
 * the address, so the browser's back button closes it. It does not block the page, so the assistant stays usable.
 */
export function CitizenDialog() {
  const [params, setParams] = useSearchParams()
  const id = params.get(citizenParam) ?? ''
  const close = () =>
    setParams(
      (p) => {
        p.delete(citizenParam)
        return p
      },
      { replace: true },
    )

  return (
    <Dialog open={id !== ''} modal={false} onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="max-h-[85svh] overflow-y-auto shadow-2xl sm:max-w-2xl"
        // Working in the assistant beside it leaves the citizen open.
        onInteractOutside={(e) => {
          if (e.target instanceof Element && e.target.closest('aside')) e.preventDefault()
        }}
      >
        {id && <CitizenView id={id} onOpenAppeal={close} />}
      </DialogContent>
    </Dialog>
  )
}

function CitizenView({ id, onOpenAppeal }: { id: string; onOpenAppeal: () => void }) {
  const navigate = useNavigate()
  const [citizen, setCitizen] = useState<Citizen | null>()
  const [appeals, setAppeals] = useState<Appeal[]>()
  const [error, setError] = useState<string>()
  const [reloads, setReloads] = useState(0)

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

  if (error || citizen === null || citizen === undefined) {
    return (
      <DialogHeader>
        <DialogTitle>Громадянин</DialogTitle>
        <DialogDescription className={error ? 'text-destructive' : undefined}>
          {error
            ? `Не вдалося завантажити: ${error}`
            : citizen === null
              ? 'Громадянина не знайдено в Супліці.'
              : 'Завантажую…'}
        </DialogDescription>
      </DialogHeader>
    )
  }

  const born = citizen.birthDate ? `нар. ${formatDay(citizen.birthDate)}` : undefined
  const gender = citizen.gender === '?' ? undefined : genders[citizen.gender]
  const contacts: [string, string | null][] = [
    ['Адреса', citizen.address],
    ['Телефон', citizen.phones],
    ['Email', citizen.emails],
  ]

  return (
    <>
      <DialogHeader>
        <DialogTitle>{citizen.fullName || 'Без імені'}</DialogTitle>
        <DialogDescription>{[born, gender].filter(Boolean).join(' · ') || 'Громадянин'}</DialogDescription>
      </DialogHeader>
      <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1 text-sm">
        {contacts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value || '—'}</dd>
          </div>
        ))}
      </dl>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">Звернення в Супліці{appeals ? ` (${appeals.length})` : ''}</h3>
        {appeals?.length === 0 && <p className="text-sm text-muted-foreground">Немає.</p>}
        <ul className="divide-y rounded-lg border">
          {appeals?.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                className="flex w-full items-start gap-3 px-3 py-2 text-left text-sm hover:bg-muted"
                onClick={() => {
                  onOpenAppeal()
                  void navigate(`/appeals/${a.id}`)
                }}
              >
                <span className="w-28 shrink-0">
                  <span className="block font-medium">{a.regNumber ?? 'Не зареєстровано'}</span>
                  <span className="block text-xs text-muted-foreground">{a.regDate ? formatDate(a.regDate) : ''}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2">{a.summary ?? a.questionName ?? 'Без змісту'}</span>
                  {(a.executorName ?? a.executor) ? (
                    <span className="block text-xs text-muted-foreground">{a.executorName ?? a.executor}</span>
                  ) : null}
                </span>
                <Badge variant="secondary" className="shrink-0">
                  {stateName(a.state)}
                </Badge>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
