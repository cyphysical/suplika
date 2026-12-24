import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { remult, type EntityFilter } from 'remult'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { IconButton } from '@/components/IconButton'
import { Input } from '@/components/ui/input'
import { DataTable, selectionColumn, type DataTableColumn, type RowSelectionState } from '@/components/DataTable'
import { errorText } from '@/errors'
import { appealColumnChoices, appealColumns, useAppealColumnVisibility } from '@/appealColumns'
import { ColumnsMenu } from '@/components/ColumnsMenu'
import { Appeal } from '../../shared/Appeal'
import { AppealsController } from '../../shared/AppealsController'
import { ImportDialog } from './ImportDialog'

/** Appeals per page. */
const pageSize = 50

const repo = remult.repo(Appeal)

const columns: DataTableColumn<Appeal>[] = [
  selectionColumn((a) => a.regNumber ?? 'незареєстроване звернення'),
  ...appealColumns,
]

/**
 * Appeals whose registration number, citizen, executor, state or type contains every word of the query, ignoring case:
 * «Петренко 2024» finds Petrenko's appeals numbered with 2024.
 */
function appealSearch(query: string): EntityFilter<Appeal> {
  const words = query.split(/\s+/).filter(Boolean)
  if (words.length === 0) return {}
  return {
    $and: words.map((w) => ({
      $or: [
        { regNumber: { $contains: w } },
        { citizenName: { $contains: w } },
        { executor: { $contains: w } },
        { state: { $contains: w } },
        { appealType: { $contains: w } },
      ],
    })),
  }
}

/** The main screen: the imported appeals, newest modified first, and the way to the import screen. */
export function AppealsPage() {
  const [columnVisibility, setColumnVisibility] = useAppealColumnVisibility()
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
  const query = params.get('q') ?? ''
  const [search, setSearch] = useState(query)
  const [appeals, setAppeals] = useState<Appeal[]>()
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string>()
  const [importing, setImporting] = useState(false)
  // Incremented to load the page again after an import or a deletion.
  const [reloads, setReloads] = useState(0)
  // The selected appeals on this page, by Suplika ID.
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    let current = true
    const where = appealSearch(query)
    Promise.all([
      repo.find({ where, page, limit: pageSize, orderBy: { modifiedAt: 'desc', id: 'desc' } }),
      repo.count(where),
    ])
      .then(([items, count]) => {
        if (!current) return
        setAppeals(items)
        setTotal(count)
        setRowSelection({})
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [page, query, reloads])

  // Search as the user types, a moment after they stop; a new search starts on the first page.
  useEffect(() => {
    if (search === query) return
    const timer = setTimeout(() => setParams(search.trim() ? { q: search.trim() } : {}), 300)
    return () => clearTimeout(timer)
  }, [search, query, setParams])

  const deleteSelected = async () => {
    setDeleting(true)
    try {
      const deleted = await AppealsController.deleteAppeals(selected)
      toast.success(`Видалено звернень: ${deleted}`)
      setReloads((n) => n + 1)
    } catch (err) {
      toast.error(`Не вдалося видалити: ${errorText(err)}`)
    } finally {
      setDeleting(false)
      setConfirmingDelete(false)
    }
  }

  const selected = Object.keys(rowSelection)

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const goTo = (p: number) => setParams({ ...(query ? { q: query } : {}), ...(p === 1 ? {} : { page: String(p) }) })

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Input
            className="w-80"
            placeholder="Номер, громадянин, виконавець, стан або тип"
            aria-label="Пошук звернень за номером, громадянином, виконавцем, станом або типом"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <ColumnsMenu columns={appealColumnChoices} visibility={columnVisibility} onChange={setColumnVisibility} />
          {selected.length > 0 && (
            <IconButton
              variant="outline"
              label={`Видалити вибрані звернення із Супліки (${selected.length})`}
              icon={<Trash2Icon />}
              disabled={deleting}
              onClick={() => setConfirmingDelete(true)}
            />
          )}
          <IconButton
            label="Імпорт з DocNet: отримати змінені звернення й вибрати, які імпортувати"
            icon={<DownloadIcon />}
            onClick={() => setImporting(true)}
          />
        </div>
      </div>
      <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Видалити вибрані звернення ({selected.length})?</AlertDialogTitle>
            <AlertDialogDescription>
              Звернення та їхні скани буде видалено із Супліки. У DocNet вони залишаться, і їх можна імпортувати знову.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Скасувати</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault()
                void deleteSelected()
              }}
            >
              Видалити
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ImportDialog open={importing} onOpenChange={setImporting} onImported={() => setReloads((n) => n + 1)} />

      {error && <p className="text-destructive">Не вдалося завантажити звернення: {error}</p>}

      {appeals !== undefined && (
        <DataTable
          columns={columns}
          data={appeals}
          getRowId={(a) => a.id}
          rowSelection={rowSelection}
          columnVisibility={columnVisibility}
          onRowSelectionChange={setRowSelection}
          onRowClick={(a) => void navigate(`/appeals/${a.id}`)}
          empty={query ? 'Нічого не знайдено.' : 'Звернень ще немає. Натисніть «Імпорт з DocNet».'}
        />
      )}

      {total > 0 && (
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span>
            Звернень: {total}. Сторінка {page} з {pages}
          </span>
          <div className="ml-auto flex gap-2">
            <IconButton
              variant="outline"
              size="icon-sm"
              label="Попередня сторінка"
              icon={<ChevronLeftIcon />}
              disabled={page <= 1}
              onClick={() => goTo(page - 1)}
            />
            <IconButton
              variant="outline"
              size="icon-sm"
              label="Наступна сторінка"
              icon={<ChevronRightIcon />}
              disabled={page >= pages}
              onClick={() => goTo(page + 1)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
