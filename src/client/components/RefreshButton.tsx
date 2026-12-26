import { RefreshCwIcon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { IconButton } from '@/components/IconButton'
import { cn } from '@/lib/utils'
import { errorText } from '@/errors'
import { ImportController } from '../../shared/ImportController'

/**
 * Reads appeals from DocNet again, with their resolutions, whatever their modification time: the refresh arrows, as
 * for every read from DocNet. It only changes Suplika.
 */
export function RefreshButton({
  appealIds,
  label,
  onRefreshed,
  variant = 'outline',
  running = false,
}: {
  appealIds: string[]
  /** The tooltip. */
  label: string
  onRefreshed: () => void
  variant?: 'outline' | 'default'
  /** Whether the page is already refreshing them in the background, for the arrows to turn. */
  running?: boolean
}) {
  const [busy, setBusy] = useState(false)

  const refresh = async () => {
    setBusy(true)
    try {
      const { refreshed, missing } = await ImportController.refresh(appealIds)
      if (missing > 0) toast.warning(`Оновлено з DocNet: ${refreshed}. DocNet більше не показує: ${missing}`)
      else toast.success(appealIds.length === 1 ? 'Оновлено з DocNet' : `Оновлено з DocNet: ${refreshed}`)
      onRefreshed()
    } catch (err) {
      toast.error(`Не вдалося оновити з DocNet: ${errorText(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <IconButton
      variant={variant}
      label={label}
      icon={<RefreshCwIcon className={cn((busy || running) && 'animate-spin')} />}
      disabled={busy}
      onClick={() => void refresh()}
    />
  )
}

/**
 * Stores the appeals DocNet created since the last fetch, and those that only now became visible; stored appeals stay
 * as they are, as opening them refreshes them. The refresh arrows, as it reads from DocNet.
 */
export function NewAppealsButton({ onImported, running = false }: { onImported: () => void; running?: boolean }) {
  const [busy, setBusy] = useState(false)

  const fetchNew = async () => {
    setBusy(true)
    try {
      const { imported } = await ImportController.importNew()
      if (imported > 0) toast.success(`Нові звернення з DocNet: ${imported}`)
      else toast.info('Нових звернень у DocNet немає')
      onImported()
    } catch (err) {
      toast.error(`Не вдалося отримати нові звернення з DocNet: ${errorText(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <IconButton
      label="Отримати нові звернення з DocNet"
      icon={<RefreshCwIcon className={cn((busy || running) && 'animate-spin')} />}
      disabled={busy}
      onClick={() => void fetchNew()}
    />
  )
}
