import { Link } from 'react-router'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/**
 * Background and text colours for initials, light and dark. A person always gets the same one, so faces are told
 * apart at a glance in a table. Written out whole, for Tailwind to find.
 */
const colours = [
  'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
  'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
  'bg-lime-100 text-lime-800 dark:bg-lime-950 dark:text-lime-200',
  'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
  'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200',
  'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
  'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200',
  'bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-200',
]

/** The colour of a person's initials. */
export function colour(id: string): string {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return colours[h % colours.length]!
}

/** «Коваленко Олена Петрівна» as «ОК»: the first name's and the last name's first letters, as people say them. */
export function initials(fullName: string): string {
  const words = fullName.split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase()
  return (words[1]![0]! + words[0]![0]!).toUpperCase()
}

/**
 * An executor as a round avatar with their initials; executors have no photos. The full name shows in a tooltip, and
 * a click opens their page. With withName, the name follows the avatar. A pending executor, assigned in Suplika and not
 * yet in DocNet, gets a dashed ring and says so in the tooltip.
 */
export function ExecutorAvatar({
  id,
  name,
  size = 'sm',
  withName = false,
  pending = false,
  className,
}: {
  id: string
  name: string
  size?: 'sm' | 'default' | 'lg'
  withName?: boolean
  pending?: boolean
  className?: string
}) {
  const avatar = (
    <Avatar
      size={size}
      className={cn(pending && 'outline-2 outline-offset-1 outline-muted-foreground/60 outline-dashed')}
    >
      <AvatarFallback className={cn('font-medium', colour(id))}>{initials(name)}</AvatarFallback>
    </Avatar>
  )

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          to={`/executors/${id}`}
          aria-label={name}
          className={cn(
            'group/executor inline-flex max-w-full items-center gap-2 rounded-full align-middle hover:text-primary',
            className,
          )}
          // In a table row that opens on click, the link opens only the executor.
          onClick={(e) => e.stopPropagation()}
        >
          {avatar}
          {withName && (
            // Underlined like every link to a record, so it reads as clickable.
            <span className="truncate font-medium underline decoration-foreground/30 underline-offset-4 transition-colors group-hover/executor:decoration-primary">
              {name}
            </span>
          )}
        </Link>
      </TooltipTrigger>
      <TooltipContent>{pending ? `${name}: призначено в Супліці, ще не надіслано в DocNet` : name}</TooltipContent>
    </Tooltip>
  )
}
