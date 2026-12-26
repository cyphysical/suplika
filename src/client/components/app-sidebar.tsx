import { FileTextIcon, TagsIcon, UserCogIcon, UsersIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Link, useLocation } from 'react-router'
import { ThemeToggle } from '@/components/ThemeToggle'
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

/** Suplika's sections, in the order the sidebar lists them, with the paths that belong to each. */
export const sections = [
  { title: 'Звернення', url: '/', icon: <FileTextIcon />, paths: ['/', '/appeals'] },
  { title: 'Громадяни', url: '/citizens', icon: <UsersIcon />, paths: ['/citizens'] },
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
const groups = [...new Set(sections.map((s) => s.group))]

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
          <SidebarGroup key={group ?? ''} className={group && group === groups.find(Boolean) ? 'mt-auto' : undefined}>
            {group && <SidebarGroupLabel>{group}</SidebarGroupLabel>}
            <SidebarGroupContent>
              <SidebarMenu>
                {sections
                  .filter((s) => s.group === group)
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
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <ThemeToggle />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
