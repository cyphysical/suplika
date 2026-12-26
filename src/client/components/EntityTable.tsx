/**
 * The table of a list of stored entities (appeals, citizens, executors), the same on every page that lists them: a
 * toolbar with search, filters, the column chooser and the page's actions; rows to select and delete from Suplika; and
 * the page's footer, such as a Pager. Import dialogs list what DocNet has, not stored entities, and use DataTable.
 */
import type { RowData } from '@tanstack/react-table'
import { Trash2Icon } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ColumnsMenu } from '@/components/ColumnsMenu'
import {
  DataTable,
  selectionColumn,
  type ColumnVisibilityState,
  type DataTableColumn,
  type RowSelectionState,
} from '@/components/DataTable'
import { IconButton } from '@/components/IconButton'
import { SearchInput, type SearchInputProps } from '@/components/SearchInput'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { errorText } from '@/errors'

/** How to delete one kind of entity from Suplika, and the words for it. */
export interface EntityDeletion {
  /** The selected rows, as in «Видалити вибрані звернення». */
  selected: string
  /** What deleting does, in the confirmation. */
  description: string
  /** The count in the report, as in «Видалено звернень: 3». */
  deleted: string
  /** Deletes the entities with these Suplika IDs and returns how many it deleted. */
  remove: (ids: string[]) => Promise<number>
}

export interface EntityTableProps<T extends RowData> {
  /** The columns, without the checkboxes: the table adds them. */
  columns: DataTableColumn<T>[]
  /** Undefined while loading. */
  data: T[] | undefined
  getRowId: (row: T) => string
  /** Names a row for screen readers. */
  rowLabel: (row: T) => string
  onRowClick?: (row: T) => void
  /** Shown in place of the rows when there are none. */
  empty: ReactNode
  /** How to delete rows; without it rows cannot be selected, as for lists that only mirror DocNet. */
  deletion?: EntityDeletion
  /** Called after rows are deleted, to load the data again. */
  onDeleted?: () => void
  search?: SearchInputProps
  /** Which columns show; with onColumnVisibilityChange, the toolbar gets the column chooser. */
  columnVisibility?: ColumnVisibilityState
  onColumnVisibilityChange?: (visibility: ColumnVisibilityState) => void
  /** At the toolbar's start, such as a heading. */
  title?: ReactNode
  /** After the search, such as selects. */
  filters?: ReactNode
  /** At the toolbar's end, such as the import; a function to act on the selected rows, by ID, as well. */
  actions?: ReactNode | ((selected: string[]) => ReactNode)
  /** Why the data did not load. */
  error?: string
  footer?: ReactNode
}

export function EntityTable<T extends RowData>({
  columns,
  data,
  getRowId,
  rowLabel,
  onRowClick,
  empty,
  deletion,
  onDeleted,
  search,
  columnVisibility,
  onColumnVisibilityChange,
  title,
  filters,
  actions,
  error,
  footer,
}: EntityTableProps<T>) {
  const allColumns = useMemo(
    () => (deletion ? [selectionColumn(rowLabel), ...columns] : columns),
    [deletion, rowLabel, columns],
  )
  const columnChoices = useMemo(
    () =>
      columns.flatMap((c) => {
        const title = c.meta?.title ?? (typeof c.header === 'string' ? c.header : undefined)
        return c.enableHiding === false || c.id === undefined || title === undefined ? [] : [{ id: c.id, title }]
      }),
    [columns],
  )

  // The selected rows by ID, cleared whenever new data arrives: another page, search or reload.
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [shownData, setShownData] = useState(data)
  if (data !== shownData) {
    setShownData(data)
    setRowSelection({})
  }
  const selected = Object.keys(rowSelection)

  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const deleteSelected = async () => {
    if (deletion === undefined) return
    setDeleting(true)
    try {
      const deleted = await deletion.remove(selected)
      toast.success(`${deletion.deleted}: ${deleted}`)
      onDeleted?.()
    } catch (err) {
      toast.error(`Не вдалося видалити: ${errorText(err)}`)
    } finally {
      setDeleting(false)
      setConfirming(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {title}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {search && <SearchInput {...search} />}
          {filters}
          {onColumnVisibilityChange && (
            <ColumnsMenu
              columns={columnChoices}
              visibility={columnVisibility ?? {}}
              onChange={onColumnVisibilityChange}
            />
          )}
          {deletion && selected.length > 0 && (
            <IconButton
              variant="outline"
              label={`Видалити ${deletion.selected} із Супліки (${selected.length})`}
              icon={<Trash2Icon />}
              disabled={deleting}
              onClick={() => setConfirming(true)}
            />
          )}
          {typeof actions === 'function' ? actions(selected) : actions}
        </div>
      </div>

      {error && <p className="text-destructive">Не вдалося завантажити: {error}</p>}

      {data !== undefined && (
        <DataTable
          columns={allColumns}
          data={data}
          getRowId={getRowId}
          rowSelection={rowSelection}
          onRowSelectionChange={setRowSelection}
          columnVisibility={columnVisibility}
          onRowClick={onRowClick}
          empty={empty}
        />
      )}

      {footer}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Видалити {deletion?.selected} ({selected.length})?
            </AlertDialogTitle>
            <AlertDialogDescription>{deletion?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Скасувати</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault()
                void deleteSelected()
              }}
            >
              Видалити
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
