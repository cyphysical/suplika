import { DownloadIcon, ListChecksIcon, Loader2Icon, SearchIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { DataTable, selectionColumn, type DataTableColumn, type RowSelectionState } from '@/components/DataTable'
import { GenderSelect, genderName } from '@/components/GenderSelect'
import { IconButton } from '@/components/IconButton'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { errorText } from '@/errors'
import { formatDay } from '@/format'
import { EntityLink } from '@/components/EntityLink'
import { CitizensController, type CitizenSearch, type ListedCitizen } from '../../shared/CitizensController'
import type { ImportStatus } from '../../shared/ImportController'

const statusBadges: Record<ImportStatus, React.ReactNode> = {
  new: <Badge>Новий</Badge>,
  imported: <Badge variant="secondary">Імпортовано</Badge>,
  changed: <Badge variant="outline">Змінено в DocNet</Badge>,
}

function columns(close: () => void): DataTableColumn<ListedCitizen>[] {
  return [
    selectionColumn((c) => c.fullName || 'громадянин без імені'),
    {
      id: 'fullName',
      header: 'ПІБ',
      cell: ({ row }) => {
        const c = row.original
        const name = c.fullName || 'Без імені'
        return c.citizenId ? (
          <EntityLink to={`/citizens/${c.citizenId}`} onClick={close}>
            {name}
          </EntityLink>
        ) : (
          <span className="font-medium">{name}</span>
        )
      },
    },
    {
      id: 'birthDate',
      header: 'Дата народження',
      cell: ({ row }) => (row.original.birthDate ? formatDay(row.original.birthDate) : ''),
    },
    { id: 'gender', header: 'Стать', cell: ({ row }) => genderName(row.original.gender) },
    {
      id: 'address',
      header: 'Адреса',
      cell: ({ row }) => <span title={row.original.address ?? undefined}>{row.original.address ?? ''}</span>,
      meta: { className: 'max-w-72 truncate' },
    },
    { id: 'status', header: 'Імпорт', cell: ({ row }) => statusBadges[row.original.status] },
  ]
}

/**
 * The citizen import window: search DocNet's register by name, choose citizens, and import them. Calls onImported
 * after an import, so the list can reload.
 */
export function CitizenImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImported: () => void
}) {
  const [name, setName] = useState('')
  const [gender, setGender] = useState<string>()
  const [found, setFound] = useState<CitizenSearch>()
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const tableColumns = useMemo(() => columns(() => onOpenChange(false)), [onOpenChange])
  const [busy, setBusy] = useState<'searching' | 'importing'>()
  const [error, setError] = useState<string>()

  const search = async () => {
    setBusy('searching')
    setError(undefined)
    try {
      setFound(await CitizensController.search(name, gender))
      setRowSelection({})
    } catch (err) {
      setError(`Не вдалося знайти громадян у DocNet: ${errorText(err)}`)
    } finally {
      setBusy(undefined)
    }
  }

  const importSelected = async () => {
    setBusy('importing')
    try {
      const r = await CitizensController.importSelected(selected.map(Number))
      setFound(r.found)
      setRowSelection({})
      toast.success(`Імпортовано громадян: ${r.imported}. Прив'язано до звернень: ${r.appealsLinked}`)
      onImported()
    } catch (err) {
      toast.error(`Не вдалося імпортувати: ${errorText(err)}`)
    } finally {
      setBusy(undefined)
    }
  }

  const selected = Object.keys(rowSelection)
  const all = found?.citizens ?? []
  const counts = { new: 0, imported: 0, changed: 0 }
  for (const c of all) counts[c.status]++

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-4 sm:max-w-5xl">
        <div className="flex flex-wrap items-start gap-4 pr-8">
          <DialogHeader>
            <DialogTitle>Імпорт громадян з DocNet</DialogTitle>
            <DialogDescription>
              Знайдіть громадян у DocNet за ПІБ і статтю й виберіть, кого імпортувати.
            </DialogDescription>
          </DialogHeader>
          <form
            className="ml-auto flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void search()
            }}
          >
            <Input
              autoFocus
              className="w-64"
              placeholder="ПІБ або його частина"
              aria-label="ПІБ"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <GenderSelect value={gender} onChange={setGender} disabled={busy !== undefined} />
            <IconButton
              type="submit"
              label={
                busy === 'searching'
                  ? 'Шукаємо в DocNet…'
                  : 'Знайти в DocNet громадян, чиє ПІБ містить введене (щонайменше 2 літери), обраної статі. Нічого не зберігається'
              }
              icon={busy === 'searching' ? <Loader2Icon className="animate-spin" /> : <SearchIcon />}
              disabled={busy !== undefined || name.trim().length < 2}
            />
          </form>
        </div>

        {error && <p className="text-destructive">{error}</p>}

        {found !== undefined && (
          <>
            <div className="min-h-0 flex-1 overflow-auto">
              <DataTable
                columns={tableColumns}
                data={all}
                getRowId={(c) => String(c.docnetId)}
                rowSelection={rowSelection}
                onRowSelectionChange={setRowSelection}
                empty="У DocNet нікого не знайдено."
              />
            </div>

            <DialogFooter className="items-center">
              <span className="mr-auto text-sm text-muted-foreground">
                Знайдено: {all.length}
                {found.more && ', показано перші; уточніть ПІБ'}. Нових: {counts.new}, змінених: {counts.changed},
                імпортованих: {counts.imported}
              </span>
              <IconButton
                variant="outline"
                label="Вибрати нових і змінених громадян"
                icon={<ListChecksIcon />}
                disabled={busy !== undefined || counts.new + counts.changed === 0}
                onClick={() =>
                  setRowSelection(
                    Object.fromEntries(
                      all.filter((c) => c.status !== 'imported').map((c) => [String(c.docnetId), true as const]),
                    ),
                  )
                }
              />
              <IconButton
                label={
                  selected.length === 0
                    ? 'Імпортувати вибраних громадян у Супліку: спершу виберіть їх у списку'
                    : `Імпортувати вибраних громадян у Супліку (${selected.length}). Нових буде додано, змінених — оновлено`
                }
                icon={busy === 'importing' ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
                onClick={() => void importSelected()}
                disabled={busy !== undefined || selected.length === 0}
              />
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
