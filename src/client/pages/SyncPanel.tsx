import { Loader2Icon, RefreshCwIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { formatDateTime } from '@/format'
import { SyncController, type SyncStatus } from '../../shared/SyncController'

/** How often the screen asks how a running sync is going. */
const pollMs = 2000

/** The sync button and how the last sync ended. Calls onFinished when a sync it saw running ends. */
export function SyncPanel({ onFinished }: { onFinished: () => void }) {
  const [status, setStatus] = useState<SyncStatus>()
  const wasRunning = useRef(false)

  const refresh = useCallback(async () => {
    try {
      setStatus(await SyncController.status())
    } catch (err) {
      toast.error(`Не вдалося отримати стан синхронізації: ${message(err)}`)
    }
  }, [])

  useEffect(() => {
    SyncController.status()
      .then(setStatus)
      .catch((err: unknown) => toast.error(`Не вдалося отримати стан синхронізації: ${message(err)}`))
  }, [])

  useEffect(() => {
    if (status === undefined) return

    if (status.running) {
      wasRunning.current = true
      const timer = setTimeout(() => void refresh(), pollMs)
      return () => clearTimeout(timer)
    }

    if (wasRunning.current) {
      wasRunning.current = false
      onFinished()
      const last = status.last
      if (last?.ok) {
        toast.success(`Синхронізацію завершено: ${counts(last)}`)
      } else if (last) {
        toast.error(`Синхронізація не вдалася: ${last.error}`)
      }
    }
  }, [status, refresh, onFinished])

  const start = async () => {
    try {
      setStatus(await SyncController.start())
    } catch (err) {
      toast.error(message(err))
      void refresh()
    }
  }

  const running = status?.running ?? false
  const last = status?.last

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button onClick={() => void start()} disabled={running || status === undefined}>
        {running ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
        {running ? 'Синхронізація триває…' : 'Синхронізувати з DocNet'}
      </Button>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {running && status?.startedAt
          ? `Розпочато ${formatDateTime(status.startedAt)}`
          : last === undefined
            ? 'Від запуску сервера синхронізацій не було'
            : last.ok
              ? `Остання синхронізація ${formatDateTime(last.finishedAt)}: ${counts(last)}`
              : `Остання синхронізація ${formatDateTime(last.finishedAt)} не вдалася: ${last.error}`}
      </p>
    </div>
  )
}

function counts(o: { appealsSaved: number; filesStored: number; filesFailed: number }): string {
  const failed = o.filesFailed > 0 ? `, не вдалося завантажити ${o.filesFailed}` : ''
  return `збережено звернень: ${o.appealsSaved}, сканів: ${o.filesStored}${failed}`
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
