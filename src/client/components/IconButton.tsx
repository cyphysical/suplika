import type { ComponentProps, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export interface IconButtonProps extends Omit<ComponentProps<typeof Button>, 'children' | 'size' | 'aria-label'> {
  /** What the button does: shown in its tooltip and read out as its name. */
  label: string
  icon: ReactNode
  size?: 'icon' | 'icon-sm' | 'icon-lg'
}

/**
 * A button showing only an icon, with a tooltip saying what it does. A disabled button gets no pointer events, so
 * the tooltip hangs on a wrapper to still explain it.
 */
export function IconButton({ label, icon, size = 'icon', className, ...props }: IconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={className} tabIndex={props.disabled ? 0 : undefined}>
          <Button size={size} aria-label={label} {...props}>
            {icon}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
