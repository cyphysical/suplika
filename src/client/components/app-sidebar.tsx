import { FileTextIcon, UsersIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Link, NavLink } from 'react-router'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'

/** Suplika's sections, in the order the sidebar lists them. */
export const sections = [
  { title: 'Звернення', url: '/', icon: <FileTextIcon />, paths: ['/', '/appeals'] },
  { title: 'Громадяни', url: '/citizens', icon: <UsersIcon />, paths: ['/citizens'] },
]

/** The section a path belongs to, if any. */
export function sectionOf(pathname: string) {
  return sections.find((s) => s.paths.some((p) => (p === '/' ? pathname === '/' : pathname.startsWith(p))))
}

export function AppSidebar(props: ComponentProps<typeof Sidebar>) {
  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="data-[slot=sidebar-menu-button]:p-1.5!">
              <Link to="/">
                <span className="text-base font-semibold">Супліка</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {sections.map((s) => (
                <SidebarMenuItem key={s.url}>
                  <NavLink to={s.url} end={s.url === '/'}>
                    {({ isActive }) => (
                      <SidebarMenuButton asChild tooltip={s.title} isActive={isActive}>
                        <span>
                          {s.icon}
                          <span>{s.title}</span>
                        </span>
                      </SidebarMenuButton>
                    )}
                  </NavLink>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  )
}
