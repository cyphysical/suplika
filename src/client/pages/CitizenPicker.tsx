import { ArrowLeftIcon, SendIcon, UserPenIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { errorText } from '@/errors'
import { formatDay } from '@/format'
import { CitizensController, type FoundCitizen } from '../../shared/CitizensController'
import { DocnetController } from '../../shared/DocnetController'

/**
 * Changes the appeal's citizen in DocNet, as DocNet's card does when a citizen is picked: the dialog searches DocNet's
 * register as one types, and picking a person plans the change and shows it for confirmation. The assistant's
 * set_appeal_citizen_in_docnet makes the same change.
 */
export function CitizenPicker({
  appealId,
  current,
  onDone,
}: {
  appealId: string
  /** The appeal's citizen now, by name. */
  current: string | null
  onDone: () => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  // The latest answer, with the query it answers: shown only while that is what is typed.
  const [answer, setAnswer] = useState<{ q: string; citizens: FoundCitizen[]; more: boolean }>()
  const [picked, setPicked] = useState<FoundCitizen>()
  const [planId, setPlanId] = useState<string>()
  const [busy, setBusy] = useState(false)

  // Searches DocNet a moment after typing stops; an answer to an older query is dropped.
  useEffect(() => {
    const q = query.trim()
    if (!open || q.length < 2) return
    let current = true
    const timer = setTimeout(() => {
      CitizensController.find(q)
        .then((r) => current && setAnswer({ q, ...r }))
        .catch((err: unknown) => current && toast.error(`Пошук не вдався: ${errorText(err)}`))
    }, 400)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [query, open])

  const start = () => {
    setQuery('')
    setAnswer(undefined)
    setPicked(undefined)
    setPlanId(undefined)
    setOpen(true)
  }

  const found = answer?.q === query.trim() ? answer : undefined

  const pick = async (c: FoundCitizen) => {
    setPicked(c)
    setPlanId(undefined)
    const id = crypto.randomUUID()
    try {
      await DocnetController.planCitizen(id, appealId)
      setPlanId(id)
    } catch (err) {
      setPicked(undefined)
      toast.error(`Не вдалося підготувати зміну: ${errorText(err)}`)
    }
  }

  const confirm = async () => {
    if (planId === undefined || picked === undefined) return
    setBusy(true)
    try {
      const done = await DocnetController.setCitizen(planId, appealId, picked.citizenId)
      toast.success(
        [`Громадянина змінено в DocNet: ${picked.fullName}`, done.repeatMark && `позначка «${done.repeatMark}»`]
          .filter(Boolean)
          .join('; '),
      )
      setOpen(false)
    } catch (err) {
      toast.error(`Громадянина не змінено: ${errorText(err)}`)
      setOpen(false)
    } finally {
      setBusy(false)
      setPlanId(undefined)
      onDone()
    }
  }

  return (
    <>
      <IconButton
        variant="ghost"
        size="icon-sm"
        label="Змінити громадянина в DocNet"
        icon={<UserPenIcon />}
        onClick={start}
      />
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{picked ? 'Змінити громадянина в DocNet?' : 'Громадянин звернення'}</DialogTitle>
            <DialogDescription>
              {picked
                ? 'DocNet скопіює ПІБ, адресу й контакти з реєстру та поставить позначку повторності за своїми правилами.'
                : 'Знайдіть людину в реєстрі DocNet за частиною ПІБ.'}
            </DialogDescription>
          </DialogHeader>

          {picked ? (
            <dl className="grid grid-cols-[6rem_1fr] gap-x-2 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Зараз</dt>
              <dd className={current ? 'line-through text-muted-foreground' : 'text-muted-foreground'}>
                {current ?? 'не вказано'}
              </dd>
              <dt className="text-muted-foreground">Буде</dt>
              <dd>
                <CitizenLine c={picked} />
              </dd>
            </dl>
          ) : (
            <div className="space-y-2">
              <Input autoFocus placeholder="Прізвище, ім'я…" value={query} onChange={(e) => setQuery(e.target.value)} />
              <div className="max-h-80 overflow-y-auto">
                {query.trim().length < 2 ? (
                  <p className="py-4 text-center text-sm text-muted-foreground">Щонайменше 2 літери</p>
                ) : found === undefined ? (
                  <p className="py-4 text-center text-sm text-muted-foreground">Шукаю в DocNet…</p>
                ) : found?.citizens.length === 0 ? (
                  <p className="py-4 text-center text-sm text-muted-foreground">У реєстрі DocNet нікого не знайдено</p>
                ) : (
                  <ul className="divide-y">
                    {found?.citizens.map((c) => (
                      <li key={c.citizenId}>
                        <button
                          type="button"
                          className="w-full px-2 py-2 text-left text-sm hover:bg-muted"
                          onClick={() => void pick(c)}
                        >
                          <CitizenLine c={c} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {found?.more && <p className="pt-2 text-xs text-muted-foreground">Показано перших 20; уточніть ПІБ.</p>}
              </div>
            </div>
          )}

          {picked && (
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => setPicked(undefined)}>
                <ArrowLeftIcon /> Інший
              </Button>
              <Button disabled={busy || planId === undefined} onClick={() => void confirm()}>
                <SendIcon /> {planId === undefined ? 'Читаю звернення з DocNet…' : 'Надіслати в DocNet'}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

/** A found citizen: the name, then what tells namesakes apart. */
function CitizenLine({ c }: { c: FoundCitizen }) {
  const details = [
    c.birthDate && `нар. ${formatDay(c.birthDate)}`,
    c.address,
    `звернень у DocNet: ${c.appealsInDocNet}`,
  ].filter(Boolean)
  return (
    <>
      <span className="font-medium">{c.fullName}</span>
      <span className="block text-xs text-muted-foreground">{details.join(' · ')}</span>
    </>
  )
}
