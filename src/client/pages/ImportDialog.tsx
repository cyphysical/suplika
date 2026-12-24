import { DownloadIcon, ListChecksIcon, Loader2Icon, SearchIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { remult } from 'remult'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { IconButton } from '@/components/IconButton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DataTable, selectionColumn, type DataTableColumn, type RowSelectionState } from '@/components/DataTable'
import { formatDate, formatDateTime, formatDay } from '@/format'
import { stateName } from '@/states'
import { errorText } from '@/errors'
import { EntityLink } from '@/components/EntityLink'
import { Executor } from '../../shared/Executor'
import { ImportController, type ImportStatus, type ListedAppeal, type Period } from '../../shared/ImportController'

const periodNames: Record<Period, string> = {
  '1d': '1 день',
  '7d': '1 тиждень',
  '30d': '1 місяць',
  '90d': '90 днів',
  '365d': '1 рік',
}

const statusBadges: Record<ImportStatus, React.ReactNode> = {
  new: <Badge>Новий</Badge>,
  imported: <Badge variant="secondary">Імпортовано</Badge>,
  changed: <Badge variant="outline">Змінено в DocNet</Badge>,
}

/** Closes the window when an imported appeal is opened from it; set by the window that renders the columns. */
type Close = () => void

function columns(close: Close): DataTableColumn<ListedAppeal>[] {
  return [
    selectionColumn((a) => a.regNumber ?? 'незареєстроване звернення'),
    {
      id: 'regNumber',
      header: 'Реєстраційний номер',
      cell: ({ row }) => {
        const a = row.original
        if (!a.regNumber) return <span className="text-muted-foreground">Не зареєстровано</span>
        return a.appealId ? (
          <EntityLink to={`/appeals/${a.appealId}`} onClick={close}>
            {a.regNumber}
          </EntityLink>
        ) : (
          <span className="font-medium">{a.regNumber}</span>
        )
      },
    },
    {
      id: 'regDate',
      header: 'Дата реєстрації',
      cell: ({ row }) => (row.original.regDate ? formatDate(row.original.regDate) : ''),
    },
    {
      id: 'state',
      header: 'Стан',
      cell: ({ row }) => <Badge variant="secondary">{stateName(row.original.state)}</Badge>,
    },
    { id: 'appealType', header: 'Тип', cell: ({ row }) => row.original.appealType ?? '' },
    {
      id: 'executor',
      header: 'Виконавець',
      cell: ({ row }) => row.original.executor ?? '',
      meta: { className: 'max-w-56 truncate' },
    },
    {
      id: 'executionTerm',
      header: 'Термін виконання',
      cell: ({ row }) => (row.original.executionTerm ? formatDay(row.original.executionTerm) : ''),
    },
    { id: 'modifiedAt', header: 'Змінено в DocNet', cell: ({ row }) => formatDateTime(row.original.modifiedAt) },
    {
      id: 'document',
      header: 'Документ',
      cell: ({ row }) => <span className="text-muted-foreground">{row.original.hasDocument ? 'Є' : 'Немає'}</span>,
    },
    { id: 'status', header: 'Імпорт', cell: ({ row }) => statusBadges[row.original.status] },
  ]
}

/**
 * The import window: list the appeals of a period from DocNet, choose some, and import them. Calls onImported after
 * an import, so the main screen can reload its list.
 */
export function ImportDialog({
  open,
  onOpenChange,
  onImported,
  executorId: initialExecutor,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImported: () => void
  /** Suplika's ID of an executor, to list only their appeals at first. */
  executorId?: string
}) {
  const [period, setPeriod] = useState<Period>('30d')
  // undefined: all executors.
  const [executorId, setExecutorId] = useState(initialExecutor)
  const [executors, setExecutors] = useState<Executor[]>([])
  const [appeals, setAppeals] = useState<ListedAppeal[]>()
  // The selected appeals, by DocNet ID.
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const tableColumns = useMemo(() => columns(() => onOpenChange(false)), [onOpenChange])
  const [busy, setBusy] = useState<'listing' | 'importing'>()
  const [error, setError] = useState<string>()

  const list = async (p: Period, executor: string | undefined) => {
    setBusy('listing')
    setError(undefined)
    try {
      setAppeals(await ImportController.list(p, executor))
      setRowSelection({})
    } catch (err) {
      setError(`Не вдалося отримати звернення з DocNet: ${errorText(err)}`)
    } finally {
      setBusy(undefined)
    }
  }

  const importSelected = async () => {
    setBusy('importing')
    try {
      const result = await ImportController.importSelected(selected.map(Number))
      setAppeals(result.appeals)
      setRowSelection({})
      toast.success(`Імпортовано звернень: ${result.imported}`)
      onImported()
    } catch (err) {
      toast.error(`Не вдалося імпортувати: ${errorText(err)}`)
    } finally {
      setBusy(undefined)
    }
  }

  const selected = Object.keys(rowSelection)

  const all = appeals ?? []
  const counts = { new: 0, imported: 0, changed: 0 }
  for (const a of all) counts[a.status]++

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[90vh] flex-col gap-4 sm:max-w-6xl"
        // List the chosen period, a month at first, as soon as the window opens; and offer the stored executors.
        onOpenAutoFocus={() => {
          setExecutorId(initialExecutor)
          void list(period, initialExecutor)
          remult
            .repo(Executor)
            .find()
            .then(setExecutors)
            .catch((err: unknown) => setError(errorText(err)))
        }}
      >
        <div className="flex flex-wrap items-start gap-4 pr-8">
          <DialogHeader>
            <DialogTitle>Імпорт звернень з DocNet</DialogTitle>
            <DialogDescription>
              Отримайте звернення, змінені за обраний період, — усі або одного виконавця, — і виберіть, які імпортувати
              в Супліку.
            </DialogDescription>
          </DialogHeader>
          <div className="ml-auto flex items-center gap-3">
            <Select
              value={executorId ?? 'all'}
              onValueChange={(v) => {
                const e = v === 'all' ? undefined : v
                setExecutorId(e)
                void list(period, e)
              }}
              disabled={busy !== undefined}
            >
              <SelectTrigger className="w-56" aria-label="Виконавець">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Усі виконавці</SelectItem>
                {executors.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.shortName || e.fullName}
                  </SelectItem>
                ))}
                {executorId && !executors.some((e) => e.id === executorId) && (
                  <SelectItem value={executorId}>Обраний виконавець</SelectItem>
                )}
              </SelectContent>
            </Select>
            <Select
              value={period}
              onValueChange={(v) => {
                setPeriod(v as Period)
                void list(v as Period, executorId)
              }}
              disabled={busy !== undefined}
            >
              <SelectTrigger className="w-36" aria-label="Змінені за">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(periodNames).map(([value, name]) => (
                  <SelectItem key={value} value={value}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <IconButton
              label={
                busy === 'listing'
                  ? 'Отримуємо звернення з DocNet…'
                  : 'Отримати з DocNet звернення обраного виконавця, змінені за обраний період. Нічого не зберігається'
              }
              icon={busy === 'listing' ? <Loader2Icon className="animate-spin" /> : <SearchIcon />}
              onClick={() => void list(period, executorId)}
              disabled={busy !== undefined}
            />
          </div>
        </div>

        {error && <p className="text-destructive">{error}</p>}

        {appeals !== undefined && (
          <>
            <div className="min-h-0 flex-1 overflow-auto">
              <DataTable
                columns={tableColumns}
                data={all}
                getRowId={(a) => String(a.docnetId)}
                rowSelection={rowSelection}
                onRowSelectionChange={setRowSelection}
                empty="За цей період у DocNet змінених звернень немає."
              />
            </div>

            <DialogFooter className="items-center">
              <span className="mr-auto text-sm text-muted-foreground">
                Отримано: {all.length}. Нових: {counts.new}, змінених: {counts.changed}, імпортованих: {counts.imported}
              </span>
              <IconButton
                variant="outline"
                label="Вибрати нові та змінені звернення"
                icon={<ListChecksIcon />}
                disabled={busy !== undefined || counts.new + counts.changed === 0}
                onClick={() =>
                  setRowSelection(
                    Object.fromEntries(
                      all.filter((a) => a.status !== 'imported').map((a) => [String(a.docnetId), true as const]),
                    ),
                  )
                }
              />
              <IconButton
                label={
                  selected.length === 0
                    ? 'Імпортувати вибрані звернення в Супліку: спершу виберіть їх у списку'
                    : `Імпортувати вибрані звернення в Супліку (${selected.length}). Нові буде додано, змінені — оновлено`
                }
                icon={busy === 'importing' ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
                onClick={() => void importSelected()}
                disabled={busy !== undefined || selected.length === 0}
              />
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
