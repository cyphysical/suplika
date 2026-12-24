import { BotIcon } from 'lucide-react'
import { useLocation } from 'react-router'
import { sectionOf } from '@/components/app-sidebar'
import { IconButton } from '@/components/IconButton'
import { Separator } from '@/components/ui/separator'
import { SidebarTrigger } from '@/components/ui/sidebar'

/** The bar above every screen: the sidebar toggle, the current section, and the assistant's toggle on the right. */
export function SiteHeader({
  assistant,
}: {
  /** Whether the assistant is open, and how to open it; undefined on pages without it. */
  assistant: { open: boolean; onOpen: () => void } | undefined
}) {
  const { pathname } = useLocation()

  return (
    <header className="flex h-(--header-height) shrink-0 items-center gap-2 border-b transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-(--header-height)">
      <div className="flex w-full items-center gap-1 px-4 lg:gap-2 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mx-2 data-[orientation=vertical]:h-4" />
        <h1 className="text-base font-medium">{sectionOf(pathname)?.title ?? 'Супліка'}</h1>
        {assistant && !assistant.open && (
          <IconButton
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            label="Відкрити асистента: попросіть Супліку щось зробити"
            icon={<BotIcon />}
            onClick={assistant.onOpen}
          />
        )}
      </div>
    </header>
  )
}
