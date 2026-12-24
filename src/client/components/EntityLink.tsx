import type { ComponentProps } from 'react'
import { Link } from 'react-router'
import { cn } from '@/lib/utils'

/**
 * A link to a record in Suplika: an appeal, a citizen or an executor. Underlined, more strongly on hover, so names
 * and numbers that open something stand apart from plain text. In a table row that opens on click, it keeps its own
 * click from reaching the row.
 */
export function EntityLink({ className, onClick, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={cn(
        'font-medium underline decoration-foreground/30 underline-offset-4 transition-colors hover:text-primary hover:decoration-primary',
        className,
      )}
      onClick={(e) => {
        e.stopPropagation()
        onClick?.(e)
      }}
      {...props}
    />
  )
}
