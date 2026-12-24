import { BotIcon } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** The closed assistant: a round button floating in the bottom-right corner, which opens the panel. */
export function AssistantLauncher({ onOpen }: { onOpen: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label="Відкрити асистента"
          className="fixed right-6 bottom-6 z-40 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform outline-none hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 [&>svg]:size-5"
          onClick={onOpen}
        >
          <BotIcon />
        </button>
      </TooltipTrigger>
      <TooltipContent side="left">Асистент: попросіть Супліку щось зробити</TooltipContent>
    </Tooltip>
  )
}
