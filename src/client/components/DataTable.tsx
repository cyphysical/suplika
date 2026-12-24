/**
 * shadcn/ui's data table: TanStack Table for the rows and their selection, rendered with the Table components.
 * Columns are plain TanStack column definitions over dataTableFeatures; selectionColumn adds the checkboxes.
 */
import {
  columnVisibilityFeature,
  rowSelectionFeature,
  tableFeatures,
  useTable,
  type CellData,
  type ColumnDef,
  type RowData,
  type ColumnVisibilityState,
  type RowSelectionState,
  type TableFeatures,
} from '@tanstack/react-table'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

/** The features every data table has. */
export const dataTableFeatures = tableFeatures({ rowSelectionFeature, columnVisibilityFeature })
export type DataTableColumn<T extends RowData> = ColumnDef<typeof dataTableFeatures, T>
export type { ColumnVisibilityState, RowSelectionState }

/** A column of checkboxes: one per row, and one in the header for every row. rowLabel names a row for screen readers. */
export function selectionColumn<T extends RowData>(rowLabel: (row: T) => string): DataTableColumn<T> {
  return {
    id: 'select',
    header: ({ table }) => (
      <Checkbox
        aria-label="Вибрати всі"
        checked={table.getIsAllRowsSelected() ? true : table.getIsSomeRowsSelected() ? 'indeterminate' : false}
        onCheckedChange={(on) => table.toggleAllRowsSelected(on === true)}
        disabled={table.getRowModel().rows.length === 0}
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        aria-label={`Вибрати ${rowLabel(row.original)}`}
        checked={row.getIsSelected()}
        onCheckedChange={(on) => row.toggleSelected(on === true)}
        // Ticking a box does not open the row.
        onClick={(e) => e.stopPropagation()}
      />
    ),
    meta: { className: 'w-10' },
  }
}

/* eslint-disable @typescript-eslint/no-unused-vars -- an augmentation must repeat TanStack's type parameters */
declare module '@tanstack/table-core' {
  interface ColumnMeta<
    in out TFeatures extends TableFeatures,
    in out TData extends RowData,
    TValue extends CellData = CellData,
  > {
    /** Classes for the column's header and cells. */
    className?: string
    /** The column's name where its header is not plain text, such as a header with a filter. */
    title?: string
  }
}
/* eslint-enable @typescript-eslint/no-unused-vars */

export interface DataTableProps<T extends RowData> {
  columns: DataTableColumn<T>[]
  data: T[]
  /** A stable ID per row; selection is kept by it. */
  getRowId: (row: T) => string
  /** The selected rows by ID, with onRowSelectionChange; leave both out for a table without selection. */
  rowSelection?: RowSelectionState
  onRowSelectionChange?: Dispatch<SetStateAction<RowSelectionState>>
  /** Opens a row when it is clicked. */
  onRowClick?: (row: T) => void
  /** Which columns show, by ID; a column not listed shows. */
  columnVisibility?: ColumnVisibilityState
  /** Shown in place of the rows when there are none. */
  empty: ReactNode
}

const noSelection: RowSelectionState = {}
const allColumns: ColumnVisibilityState = {}

export function DataTable<T extends RowData>({
  columns,
  data,
  getRowId,
  rowSelection,
  onRowSelectionChange,
  onRowClick,
  columnVisibility,
  empty,
}: DataTableProps<T>) {
  const table = useTable({
    features: dataTableFeatures,
    columns,
    data,
    getRowId: (row) => getRowId(row),
    state: { rowSelection: rowSelection ?? noSelection, columnVisibility: columnVisibility ?? allColumns },
    onRowSelectionChange,
    enableRowSelection: onRowSelectionChange !== undefined,
  })

  const rows = table.getRowModel().rows

  return (
    <Table>
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id}>
            {group.headers.map((header) => (
              <TableHead key={header.id} className={header.column.columnDef.meta?.className}>
                {header.isPlaceholder ? null : <table.FlexRender header={header} />}
              </TableHead>
            ))}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow
            key={row.id}
            data-state={row.getIsSelected() ? 'selected' : undefined}
            className={cn(onRowClick && 'cursor-pointer')}
            onClick={onRowClick && (() => onRowClick(row.original))}
          >
            {row.getVisibleCells().map((cell) => (
              <TableCell key={cell.id} className={cell.column.columnDef.meta?.className}>
                <table.FlexRender cell={cell} />
              </TableCell>
            ))}
          </TableRow>
        ))}
        {rows.length === 0 && (
          <TableRow>
            <TableCell
              colSpan={table.getVisibleLeafColumns().length}
              className="py-8 text-center text-muted-foreground"
            >
              {empty}
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  )
}
