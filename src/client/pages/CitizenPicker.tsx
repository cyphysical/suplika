import { useEffect, useState } from 'react'
import { remult } from 'remult'
import { genderName } from '@/components/GenderSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { errorText } from '@/errors'
import { formatDay } from '@/format'
import { Citizen } from '../../shared/Citizen'

/** Citizens shown for a search. */
const shown = 20

/** A window to search the stored citizens by name and pick one. */
export function CitizenPicker({
  open,
  onOpenChange,
  onPick,
  currentId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (citizen: Citizen) => void
  currentId: string | null
}) {
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<Citizen[]>([])
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!open || search.trim().length < 2) return
    let current = true
    const timer = setTimeout(() => {
      remult
        .repo(Citizen)
        .find({ where: { fullName: { $contains: search.trim() } }, limit: shown })
        .then((c) => {
          if (!current) return
          setFound(c)
          setError(undefined)
        })
        .catch((err: unknown) => current && setError(errorText(err)))
    }, 300)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [open, search])

  const results = search.trim().length < 2 ? [] : found

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Призначити іншого громадянина</DialogTitle>
          <DialogDescription>
            Зміна зберігається лише в Супліці й позначається для подальшого експорту в DocNet.
          </DialogDescription>
        </DialogHeader>
        <Input
          autoFocus
          placeholder="Пошук за ПІБ, щонайменше 2 літери"
          aria-label="Пошук за ПІБ"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <ul className="max-h-80 space-y-1 overflow-auto">
          {results.map((c) => (
            <li key={c.id}>
              <Button
                variant="ghost"
                className="h-auto w-full flex-col items-start gap-0.5 py-2 text-left"
                disabled={c.id === currentId}
                onClick={() => onPick(c)}
              >
                <span>{c.fullName || 'Без імені'}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {[genderName(c.gender), c.birthDate ? formatDay(c.birthDate) : '', c.address ?? '']
                    .filter(Boolean)
                    .join(', ')}{' '}
                  · звернень: {c.appealCount}
                </span>
              </Button>
            </li>
          ))}
          {search.trim().length >= 2 && results.length === 0 && !error && (
            <li className="py-4 text-center text-sm text-muted-foreground">Нікого не знайдено.</li>
          )}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
