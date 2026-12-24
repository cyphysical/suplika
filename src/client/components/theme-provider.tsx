import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

/** Light, dark, or whatever the operating system uses. */
export type Theme = 'light' | 'dark' | 'system'

/** Where the choice is kept; index.html reads it too, to apply the theme before the page draws. */
export const themeStorageKey = 'suplika.theme'

const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void } | undefined>(undefined)

function storedTheme(): Theme {
  const t = localStorage.getItem(themeStorageKey)
  return t === 'light' || t === 'dark' ? t : 'system'
}

/**
 * Keeps the theme the user chose and applies it as the `dark` class on the page, as shadcn's dark mode for Vite does.
 * With 'system', it follows the operating system, also when that changes.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(storedTheme)

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', dark)
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    }
    apply()
    if (theme !== 'system') return
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])

  const setTheme = (t: Theme) => {
    localStorage.setItem(themeStorageKey, t)
    setThemeState(t)
  }

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (context === undefined) throw new Error('useTheme must be used within a ThemeProvider')
  return context
}
