import { FilterIcon } from 'lucide-react'
import { createContext, useContext, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** A value to filter a column by, with how many rows have it, when known. */
export interface FilterOption {
  value: string
  label: ReactNode
  count?: number
}

/** The filters of a table's columns, by column ID: the values chosen and the values to choose from. */
export interface ColumnFilters {
  chosen: Record<string, string[]>
  options: Record<string, FilterOption[]>
  onChange: (column: string, values: string[]) => void
}

/** Given by the page that filters; a table without it shows its headers without filters. */
export const ColumnFiltersContext = createContext<ColumnFilters | undefined>(undefined)

/**
 * A column header with a filter: the title and a funnel that opens the column's values to tick. Rows with any ticked
 * value show. The funnel is filled while the column is filtered.
 */
export function FilterHeader({ column, title }: { column: string; title: string }) {
  const filters = useContext(ColumnFiltersContext)
  if (filters === undefined) return title

  const chosen = filters.chosen[column] ?? []
  const options = filters.options[column] ?? []
  const set = (value: string, on: boolean) =>
    filters.onChange(column, on ? [...chosen, value] : chosen.filter((v) => v !== value))

  return (
    <span className="inline-flex items-center gap-0.5">
      {title}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Фільтр: ${title}`}
                className={cn(chosen.length > 0 ? 'text-primary' : 'text-muted-foreground')}
              >
                <FilterIcon className={cn(chosen.length > 0 && 'fill-current')} />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>
            {chosen.length > 0
              ? `Фільтр за стовпцем «${title}»: вибрано ${chosen.length}`
              : `Фільтр за стовпцем «${title}»`}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className="max-h-96 w-64 overflow-y-auto">
          <DropdownMenuLabel>Показувати</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {options.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">Немає значень</p>}
          {options.map((o) => (
            <DropdownMenuCheckboxItem
              key={o.value}
              checked={chosen.includes(o.value)}
              // Keep the menu open, to tick several values.
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={(on) => set(o.value, on)}
            >
              <span className="mr-auto truncate">{o.label}</span>
              {o.count !== undefined && <span className="ml-2 text-xs text-muted-foreground">{o.count}</span>}
            </DropdownMenuCheckboxItem>
          ))}
          {chosen.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => filters.onChange(column, [])}>Скинути фільтр</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}
