import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { genders, searchableGenders } from '../../shared/Citizen'

/** A gender filter: undefined for everyone, or DocNet's code F or M. */
export function GenderSelect({
  value,
  onChange,
  disabled,
}: {
  value: string | undefined
  onChange: (gender: string | undefined) => void
  disabled?: boolean
}) {
  return (
    <Select value={value ?? 'all'} onValueChange={(v) => onChange(v === 'all' ? undefined : v)} disabled={disabled}>
      <SelectTrigger className="w-32" aria-label="Стать">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">Усі</SelectItem>
        {searchableGenders.map((g) => (
          <SelectItem key={g} value={g}>
            {genders[g]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** The gender's name for a table cell; nothing when not specified. */
export function genderName(code: string): string {
  return code === '?' ? '' : (genders[code] ?? code)
}
