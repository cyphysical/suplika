import { MonitorIcon, MoonIcon, SunIcon } from 'lucide-react'
import { useTheme, type Theme } from '@/components/theme-provider'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'

const themes: Record<Theme, { name: string; icon: React.ReactNode; next: Theme }> = {
  light: { name: 'Світла', icon: <SunIcon />, next: 'dark' },
  dark: { name: 'Темна', icon: <MoonIcon />, next: 'system' },
  system: { name: 'Як у системі', icon: <MonitorIcon />, next: 'light' },
}

/** The theme switch in the sidebar's footer: each click moves to the next of light, dark and the system's. */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const t = themes[theme]

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={`Тема: ${t.name}. Клацніть — ${themes[t.next].name.toLowerCase()}`}
          onClick={() => setTheme(t.next)}
        >
          {t.icon}
          <span>Тема: {t.name}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
