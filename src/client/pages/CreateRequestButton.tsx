import { SendIcon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { errorText } from '@/errors'
import { DocnetController } from '../../shared/DocnetController'
import type { RequestLetter } from '../../shared/ProvidersController'

/**
 * Creates the request in DocNet: the letter as PDF in an unsigned outgoing document addressed to the provider, for the
 * executor to send for signing in DocNet. Opening the dialog plans it; creating refuses if the appeal's state or its
 * outgoing documents changed in DocNet meanwhile.
 */
export function CreateRequestButton({
  appealId,
  providerId,
  letter,
  regNumber,
  onDone,
}: {
  appealId: string
  providerId?: string
  letter?: RequestLetter
  regNumber?: string | null
  /** After the request is created: DocNet's copy of the appeal, with it, has been read back. */
  onDone: () => void
}) {
  const [open, setOpen] = useState(false)
  const [planId, setPlanId] = useState<string>()
  const [busy, setBusy] = useState(false)

  const start = async () => {
    setOpen(true)
    setPlanId(undefined)
    const id = crypto.randomUUID()
    try {
      await DocnetController.planRequest(id, appealId)
      setPlanId(id)
    } catch (err) {
      setOpen(false)
      toast.error(`Не вдалося підготувати запит: ${errorText(err)}`)
    }
  }

  const create = async () => {
    if (planId === undefined || !providerId || !letter) return
    setBusy(true)
    try {
      const made = await DocnetController.createRequest(planId, appealId, providerId, letter)
      const way = made.sentBy === 'govUA' ? 'СЕВ ОВВ' : 'поштою'
      toast.success(
        `Запит створено в DocNet${made.draftNumber ? `: ${made.draftNumber}` : ''}. Надішліть його на підпис у DocNet; після підпису його буде надіслано ${way}.`,
        { duration: 15_000 },
      )
      setOpen(false)
      onDone()
    } catch (err) {
      toast.error(`Запит не створено: ${errorText(err)}`, { duration: 15_000 })
      setOpen(false)
    } finally {
      setBusy(false)
      setPlanId(undefined)
    }
  }

  const missing = !providerId ? 'Виберіть постачальника' : !letter?.signerName.trim() ? 'Вкажіть підписанта' : undefined

  return (
    <>
      {/* What it still needs is in its tooltip, which shows on the disabled button too. */}
      <IconButton
        variant="outline"
        label={missing ? `Створити в DocNet: ${missing.toLowerCase()}` : 'Створити в DocNet'}
        icon={<SendIcon />}
        disabled={!!missing || !letter}
        onClick={() => void start()}
      />
      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Створити запит у DocNet?</AlertDialogTitle>
            <AlertDialogDescription>
              У DocNet з’явиться вихідний документ «Запит до операторів ЗВГ» до звернення
              {regNumber ? ` ${regNumber}` : ''}, з цим листом у PDF, як на сторінці, адресований постачальнику. Він
              буде непідписаний: надішліть його на підпис у DocNet, і після підпису DocNet його зареєструє й надішле.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <dl className="grid grid-cols-[8rem_1fr] gap-x-2 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Адресат</dt>
            <dd>{letter?.addressee}</dd>
            <dt className="text-muted-foreground">Підписант</dt>
            <dd>{letter?.signerName}</dd>
            <dt className="text-muted-foreground">Виконавець</dt>
            <dd>{letter?.executor}</dd>
          </dl>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Скасувати</AlertDialogCancel>
            <Button disabled={busy || planId === undefined} onClick={() => void create()}>
              <SendIcon /> {planId === undefined ? 'Перевіряю DocNet…' : 'Створити'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
