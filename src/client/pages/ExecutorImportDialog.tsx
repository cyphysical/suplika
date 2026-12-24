import { DownloadIcon, ListChecksIcon, Loader2Icon, RefreshCwIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { DataTable, selectionColumn, type DataTableColumn, type RowSelectionState } from '@/components/DataTable'
import { IconButton } from '@/components/IconButton'
import { Badge } from '@/components/ui/badge'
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
import { EntityLink } from '@/components/EntityLink'
import { ExecutorsController, type ListedExecutor } from '../../shared/ExecutorsController'
import type { ImportStatus } from '../../shared/ImportController'

const statusBadges: Record<ImportStatus, React.ReactNode> = {
  new: <Badge>Новий</Badge>,
  imported: <Badge variant="secondary">Імпортовано</Badge>,
  changed: <Badge variant="outline">Змінено в DocNet</Badge>,
}

function columns(close: () => void): DataTableColumn<ListedExecutor>[] {
  return [
    selectionColumn((e) => e.fullName || 'працівник без імені'),
    {
      id: 'fullName',
      header: 'ПІБ',
      cell: ({ row }) => {
        const e = row.original
        const name = e.fullName || 'Без імені'
        return e.executorId ? (
          <EntityLink to={`/executors/${e.executorId}`} onClick={close}>
            {name}
          </EntityLink>
        ) : (
          <span className="font-medium">{name}</span>
        )
      },
    },
    {
      id: 'positions',
      header: 'Посади',
      cell: ({ row }) => <span title={row.original.positions}>{row.original.positions}</span>,
      meta: { className: 'max-w-md truncate' },
    },
    { id: 'status', header: 'Імпорт', cell: ({ row }) => statusBadges[row.original.status] },
  ]
}

/**
 * The executor import window: lists everyone who holds a position in DocNet as soon as it opens, narrows the list by
 * name or position, and imports the selected people. Calls onImported after an import, so the list can reload.
 */
export function ExecutorImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImported: () => void
}) {
  const [executors, setExecutors] = useState<ListedExecutor[]>()
  const [filter, setFilter] = useState('')
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const tableColumns = useMemo(() => columns(() => onOpenChange(false)), [onOpenChange])
  const [busy, setBusy] = useState<'listing' | 'importing'>()
  const [error, setError] = useState<string>()

  const list = async () => {
    setBusy('listing')
    setError(undefined)
    try {
      setExecutors(await ExecutorsController.list())
      setRowSelection({})
    } catch (err) {
      setError(`Не вдалося отримати працівників з DocNet: ${errorText(err)}`)
    } finally {
      setBusy(undefined)
    }
  }

  const importSelected = async () => {
    setBusy('importing')
    try {
      const r = await ExecutorsController.importSelected(selected.map(Number))
      setExecutors(r.executors)
      setRowSelection({})
      toast.success(`Імпортовано виконавців: ${r.imported}. Прив'язано до звернень: ${r.appealsLinked}`)
      onImported()
    } catch (err) {
      toast.error(`Не вдалося імпортувати: ${errorText(err)}`)
    } finally {
      setBusy(undefined)
    }
  }

  const selected = Object.keys(rowSelection)
  const all = executors ?? []
  const f = filter.trim().toLowerCase()
  const shown = f ? all.filter((e) => `${e.fullName} ${e.positions}`.toLowerCase().includes(f)) : all
  const counts = { new: 0, imported: 0, changed: 0 }
  for (const e of all) counts[e.status]++

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[90vh] flex-col gap-4 sm:max-w-5xl"
        // List everyone as soon as the window opens.
        onOpenAutoFocus={() => void list()}
      >
        <div className="flex flex-wrap items-start gap-4 pr-8">
          <DialogHeader>
            <DialogTitle>Імпорт виконавців з DocNet</DialogTitle>
            <DialogDescription>
              Працівники, які обіймають посади в DocNet. Виберіть, кого імпортувати.
            </DialogDescription>
          </DialogHeader>
          <div className="ml-auto flex items-center gap-2">
            <Input
              className="w-64"
              placeholder="ПІБ або посада"
              aria-label="Відібрати за ПІБ або посадою"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <IconButton
              variant="outline"
              label={busy === 'listing' ? 'Отримуємо працівників з DocNet…' : 'Отримати список з DocNet знову'}
              icon={busy === 'listing' ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
              disabled={busy !== undefined}
              onClick={() => void list()}
            />
          </div>
        </div>

        {error && <p className="text-destructive">{error}</p>}

        {executors !== undefined && (
          <>
            <div className="min-h-0 flex-1 overflow-auto">
              <DataTable
                columns={tableColumns}
                data={shown}
                getRowId={(e) => String(e.docnetId)}
                rowSelection={rowSelection}
                onRowSelectionChange={setRowSelection}
                empty={f ? 'Нікого не знайдено.' : 'У DocNet працівників на посадах немає.'}
              />
            </div>

            <DialogFooter className="items-center">
              <span className="mr-auto text-sm text-muted-foreground">
                Працівників: {all.length}
                {f && `, показано ${shown.length}`}. Нових: {counts.new}, змінених: {counts.changed}, імпортованих:{' '}
                {counts.imported}
              </span>
              <IconButton
                variant="outline"
                label="Вибрати нових і змінених серед показаних"
                icon={<ListChecksIcon />}
                disabled={busy !== undefined || !shown.some((e) => e.status !== 'imported')}
                onClick={() =>
                  setRowSelection(
                    Object.fromEntries(
                      shown.filter((e) => e.status !== 'imported').map((e) => [String(e.docnetId), true as const]),
                    ),
                  )
                }
              />
              <IconButton
                label={
                  selected.length === 0
                    ? 'Імпортувати вибраних виконавців у Супліку: спершу виберіть їх у списку'
                    : `Імпортувати вибраних виконавців у Супліку (${selected.length}). Нових буде додано, змінених — оновлено`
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
