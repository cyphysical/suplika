import { ChevronRightIcon, FileTextIcon, TagsIcon, UserCogIcon, UsersIcon } from 'lucide-react'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar'

/**
 * Suplika's sections, in the order the sidebar lists them, with the paths that belong to each. A hidden one is not in
 * the sidebar but still names its pages in the header.
 */
export const sections: {
  title: string
  url: string
  icon: ReactNode
  paths: string[]
  group?: string
  hidden?: boolean
}[] = [
  { title: 'Звернення', url: '/', icon: <FileTextIcon />, paths: ['/', '/appeals'] },
  // Citizens are reached from their appeals; their list was not needed on its own (2026-12-26).
  { title: 'Громадяни', url: '/citizens', icon: <UsersIcon />, paths: ['/citizens'], hidden: true },
  { title: 'Виконавці', url: '/executors', icon: <UserCogIcon />, paths: ['/executors'], group: 'Адміністрування' },
  {
    title: 'Групи питань та питання',
    url: '/questions',
    icon: <TagsIcon />,
    paths: ['/questions'],
    group: 'Адміністрування',
  },
]

/** The sidebar's groups in order: the main sections without a title at the top, then the titled ones at the bottom. */
const groups = [...new Set(sections.filter((s) => !s.hidden).map((s) => s.group))]

/** The section a path belongs to, if any. */
export function sectionOf(pathname: string) {
  return sections.find((s) => s.paths.some((p) => (p === '/' ? pathname === '/' : pathname.startsWith(p))))
}

/** The navigation on the left. Collapsed, it keeps the sections' icons, with their names as tooltips. */
export function AppSidebar(props: ComponentProps<typeof Sidebar>) {
  const { pathname } = useLocation()
  const current = sectionOf(pathname)

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              tooltip="Супліка"
              className="text-base font-semibold group-data-[collapsible=icon]:justify-center"
            >
              <Link to="/">
                {/* The name; collapsed to icons, only its first letter. */}
                <span className="group-data-[collapsible=icon]:hidden">Супліка</span>
                <span aria-hidden className="hidden group-data-[collapsible=icon]:inline">
                  С
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {groups.map((group) => (
          // The titled groups, such as administration, sit at the bottom, above the footer.
          <SectionGroup
            key={group ?? ''}
            group={group}
            current={current}
            className={group && group === groups.find(Boolean) ? 'mt-auto' : undefined}
          />
        ))}
      </SidebarContent>
      <SidebarFooter>
        <ThemeToggle />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

/**
 * A group of sections. A titled one, such as administration, starts folded under its title unless the page open is in
 * it; folded to icons, the sidebar shows its sections anyway, as it has no titles to unfold.
 */
function SectionGroup({
  group,
  current,
  className,
}: {
  group: string | undefined
  current: ReturnType<typeof sectionOf>
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const menu = (
    <SidebarMenu>
      {sections
        .filter((s) => s.group === group && !s.hidden)
        .map((s) => (
          <SidebarMenuItem key={s.url}>
            <SidebarMenuButton asChild tooltip={s.title} isActive={s === current}>
              <Link to={s.url}>
                {s.icon}
                <span>{s.title}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
    </SidebarMenu>
  )
  if (!group) {
    return (
      <SidebarGroup className={className}>
        <SidebarGroupContent>{menu}</SidebarGroupContent>
      </SidebarGroup>
    )
  }

  return (
    <Collapsible open={open || current?.group === group} onOpenChange={setOpen} className={className}>
      <SidebarGroup>
        <SidebarGroupLabel asChild>
          <CollapsibleTrigger className="group/trigger w-full">
            {group}
            <ChevronRightIcon className="ml-auto transition-transform group-data-[state=open]/trigger:rotate-90" />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent forceMount className="data-[state=closed]:hidden group-data-[collapsible=icon]:block">
          <SidebarGroupContent>{menu}</SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  )
}
