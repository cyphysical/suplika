import { LogOutIcon } from 'lucide-react'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { useSession } from '@/session'

/** Who is signed in, in the sidebar's footer; a click signs them out. */
export function UserMenu() {
  const { login, signOut } = useSession()

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton tooltip={`${login ?? ''}. Клацніть, щоб вийти`} onClick={signOut}>
          <LogOutIcon />
          <span className="truncate">Вийти ({login})</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
