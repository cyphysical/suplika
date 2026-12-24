import { SearchIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export interface SearchInputProps {
  /** The search in effect, such as the address's q parameter. */
  value: string
  /** Called with the trimmed text a moment after the user stops typing. */
  onChange: (value: string) => void
  placeholder: string
  /** The field's name for screen readers. */
  label: string
  className?: string
}

/**
 * A search field that searches as the user types, 300 ms after they stop, so the server is not asked on every key.
 * The search itself is the page's: tables search on the server, across every page of results.
 */
export function SearchInput({ value, onChange, placeholder, label, className }: SearchInputProps) {
  const [text, setText] = useState(value)

  // Follow a search changed from elsewhere, such as the browser's back button.
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    setText(value)
  }

  useEffect(() => {
    if (text.trim() === value) return
    const timer = setTimeout(() => onChange(text.trim()), 300)
    return () => clearTimeout(timer)
  }, [text, value, onChange])

  return (
    <div className={cn('relative w-72', className)}>
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        className="pl-8"
        placeholder={placeholder}
        aria-label={label}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </div>
  )
}
