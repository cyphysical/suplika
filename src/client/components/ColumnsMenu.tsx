import { Columns3Icon } from 'lucide-react'
import type { ColumnVisibilityState } from '@/components/DataTable'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** A menu of a table's columns, each with a checkbox to show or hide it, as in shadcn's data table. */
export function ColumnsMenu({
  columns,
  visibility,
  onChange,
}: {
  columns: { id: string; title: string }[]
  visibility: ColumnVisibilityState
  onChange: (visibility: ColumnVisibilityState) => void
}) {
  const hidden = columns.filter((c) => visibility[c.id] === false).length

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label="Стовпці таблиці">
              <Columns3Icon />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Стовпці: вибрати, які показувати{hidden > 0 && ` (приховано: ${hidden})`}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Показувати стовпці</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {columns.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.id}
            checked={visibility[c.id] !== false}
            // Keep the menu open, to change several columns at once.
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(on) => onChange({ ...visibility, [c.id]: on })}
          >
            {c.title}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
