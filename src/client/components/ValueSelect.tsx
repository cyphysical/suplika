import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

/** A filter over a list of values: undefined for all. */
export function ValueSelect({
  label,
  all,
  values,
  value,
  onChange,
  className,
}: {
  label: string
  /** What «all» is called, such as «Усі області й райони». */
  all: string
  values: string[]
  value: string | undefined
  onChange: (value: string | undefined) => void
  className?: string
}) {
  return (
    <Select value={value ?? '\u0000all'} onValueChange={(v) => onChange(v === '\u0000all' ? undefined : v)}>
      <SelectTrigger className={className ?? 'w-48'} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={'\u0000all'}>{all}</SelectItem>
        {values.map((v) => (
          <SelectItem key={v} value={v}>
            {v}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
