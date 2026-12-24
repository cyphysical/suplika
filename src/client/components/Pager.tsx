import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { IconButton } from '@/components/IconButton'

/** The count of a paged list and the buttons to the previous and next page; nothing when the list is empty. */
export function Pager({
  total,
  page,
  pageSize,
  noun,
  onPage,
}: {
  total: number
  /** From 1. */
  page: number
  pageSize: number
  /** What is counted, as in «Звернень: 12». */
  noun: string
  onPage: (page: number) => void
}) {
  if (total === 0) return null
  const pages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div className="flex items-center gap-3 text-sm text-muted-foreground">
      <span>
        {noun}: {total}
        {pages > 1 && `. Сторінка ${page} з ${pages}`}
      </span>
      {pages > 1 && (
        <div className="ml-auto flex gap-2">
          <IconButton
            variant="outline"
            size="icon-sm"
            label="Попередня сторінка"
            icon={<ChevronLeftIcon />}
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          />
          <IconButton
            variant="outline"
            size="icon-sm"
            label="Наступна сторінка"
            icon={<ChevronRightIcon />}
            disabled={page >= pages}
            onClick={() => onPage(page + 1)}
          />
        </div>
      )}
    </div>
  )
}
