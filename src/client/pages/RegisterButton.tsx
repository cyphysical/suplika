import { StampIcon } from 'lucide-react'
import { useState } from 'react'
import { remult } from 'remult'
import { toast } from 'sonner'
import { IconButton } from '@/components/IconButton'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { errorText } from '@/errors'
import { Appeal } from '../../shared/Appeal'
import { DocnetController } from '../../shared/DocnetController'

/**
 * Registers a new appeal in DocNet, as DocNet's card does. Opening the dialog plans it: the appeal is read from DocNet
 * again and shown as it will be registered; registering refuses if anyone changes those fields in DocNet meanwhile.
 */
export function RegisterButton({ appealId, onDone }: { appealId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [planId, setPlanId] = useState<string>()
  const [appeal, setAppeal] = useState<Appeal>()
  const [busy, setBusy] = useState(false)

  const start = async () => {
    setOpen(true)
    setAppeal(undefined)
    const id = crypto.randomUUID()
    try {
      await DocnetController.planRegistration(id, appealId)
      setPlanId(id)
      setAppeal((await remult.repo(Appeal).findId(appealId)) ?? undefined)
    } catch (err) {
      setOpen(false)
      toast.error(`Не вдалося підготувати реєстрацію: ${errorText(err)}`)
    }
  }

  const register = async () => {
    if (planId === undefined) return
    setBusy(true)
    try {
      const done = await DocnetController.register(planId, appealId)
      toast.success(done.regNumber ? `Зареєстровано в DocNet: ${done.regNumber}` : 'Зареєстровано в DocNet')
      setOpen(false)
    } catch (err) {
      toast.error(`Не зареєстровано: ${errorText(err)}`)
      setOpen(false)
    } finally {
      setBusy(false)
      setPlanId(undefined)
      onDone()
    }
  }

  const rows: [string, string | null | undefined][] = appeal
    ? [
        ['Громадянин', appeal.citizenName],
        ['Тип', appeal.appealType],
        ['Група питань', appeal.questionGroupName],
        ['Основне питання', appeal.questionName],
        ['Короткий зміст', appeal.summary],
      ]
    : []

  return (
    <>
      <IconButton variant="outline" label="Зареєструвати в DocNet" icon={<StampIcon />} onClick={() => void start()} />
      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Зареєструвати звернення в DocNet?</AlertDialogTitle>
            <AlertDialogDescription>
              DocNet дасть йому наступний номер у журналі й передасть на розгляд. Так звернення виглядає в DocNet зараз:
            </AlertDialogDescription>
          </AlertDialogHeader>
          {appeal === undefined ? (
            <p className="text-sm text-muted-foreground">Читаю звернення з DocNet…</p>
          ) : (
            <dl className="grid grid-cols-[8rem_1fr] gap-x-2 gap-y-1 text-sm">
              {rows.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className={value ? 'whitespace-pre-line' : 'text-destructive'}>{value || 'не вказано'}</dd>
                </div>
              ))}
            </dl>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Скасувати</AlertDialogCancel>
            <Button disabled={busy || appeal === undefined} onClick={() => void register()}>
              <StampIcon /> Зареєструвати
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
