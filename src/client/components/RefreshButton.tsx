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
}: {
  appealIds: string[]
  /** The tooltip. */
  label: string
  onRefreshed: () => void
  variant?: 'outline' | 'default'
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
      icon={<RefreshCwIcon className={cn(busy && 'animate-spin')} />}
      disabled={busy}
      onClick={() => void refresh()}
    />
  )
}

/**
 * The DocNet button of a table of appeals: with rows selected it reads them from DocNet again; with none, it opens the
 * import of new appeals. The refresh arrows for both, as both read from DocNet; the tooltip says which it will do.
 */
export function AppealsDocnetButton({
  selected,
  importLabel,
  onImport,
  onRefreshed,
}: {
  selected: string[]
  importLabel: string
  onImport: () => void
  onRefreshed: () => void
}) {
  if (selected.length > 0) {
    return (
      <RefreshButton
        variant="default"
        appealIds={selected}
        label={`Оновити вибрані звернення з DocNet, з резолюціями (${selected.length})`}
        onRefreshed={onRefreshed}
      />
    )
  }

  return <IconButton label={importLabel} icon={<RefreshCwIcon />} onClick={onImport} />
}
