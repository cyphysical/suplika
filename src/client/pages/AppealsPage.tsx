import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { remult } from 'remult'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable, selectionColumn, type DataTableColumn, type RowSelectionState } from '@/components/DataTable'
import { formatDate, formatDateTime, formatDay } from '@/format'
import { stateName } from '@/states'
import { Appeal } from '../../shared/Appeal'
import { AppealsController } from '../../shared/AppealsController'
import { ImportDialog } from './ImportDialog'

/** Appeals per page. */
const pageSize = 50

const repo = remult.repo(Appeal)

const columns: DataTableColumn<Appeal>[] = [
  selectionColumn((a) => a.regNumber ?? 'незареєстроване звернення'),
  {
    id: 'regNumber',
    header: 'Реєстраційний номер',
    // A link as well as a clickable row, so the appeal opens from the keyboard too.
    cell: ({ row }) => (
      <Link
        to={`/appeals/${row.original.id}`}
        onClick={(e) => e.stopPropagation()}
        className={row.original.regNumber ? 'font-medium' : 'text-muted-foreground'}
      >
        {row.original.regNumber ?? 'Не зареєстровано'}
      </Link>
    ),
  },
  {
    id: 'regDate',
    header: 'Дата реєстрації',
    cell: ({ row }) => (row.original.regDate ? formatDate(row.original.regDate) : ''),
  },
  {
    id: 'state',
    header: 'Стан',
    cell: ({ row }) => <Badge variant="secondary">{stateName(row.original.state)}</Badge>,
  },
  { id: 'appealType', header: 'Тип', cell: ({ row }) => row.original.appealType ?? '' },
  {
    id: 'executor',
    header: 'Виконавець',
    cell: ({ row }) => row.original.executor ?? '',
    meta: { className: 'max-w-56 truncate' },
  },
  {
    id: 'executionTerm',
    header: 'Термін виконання',
    cell: ({ row }) => (row.original.executionTerm ? formatDay(row.original.executionTerm) : ''),
  },
  { id: 'modifiedAt', header: 'Змінено в DocNet', cell: ({ row }) => formatDateTime(row.original.modifiedAt) },
  { id: 'scan', header: 'Скан', cell: ({ row }) => <ScanBadge appeal={row.original} /> },
]

/** The main screen: the imported appeals, newest modified first, and the way to the import screen. */
export function AppealsPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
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
    Promise.all([repo.find({ page, limit: pageSize, orderBy: { modifiedAt: 'desc', id: 'desc' } }), repo.count()])
      .then(([items, count]) => {
        if (!current) return
        setAppeals(items)
        setTotal(count)
        setRowSelection({})
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(err instanceof Error ? err.message : String(err)))
    return () => {
      current = false
    }
  }, [page, reloads])

  const deleteSelected = async () => {
    setDeleting(true)
    try {
      const deleted = await AppealsController.deleteAppeals(selected)
      toast.success(`Видалено звернень: ${deleted}`)
      setReloads((n) => n + 1)
    } catch (err) {
      toast.error(`Не вдалося видалити: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setDeleting(false)
      setConfirmingDelete(false)
    }
  }

  const selected = Object.keys(rowSelection)

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const goTo = (p: number) => setParams(p === 1 ? {} : { page: String(p) })

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <h1 className="text-lg font-semibold">Звернення</h1>
        <Button
          variant="outline"
          className="ml-auto"
          disabled={selected.length === 0 || deleting}
          onClick={() => setConfirmingDelete(true)}
        >
          <Trash2Icon /> Видалити вибрані ({selected.length})
        </Button>
        <Button onClick={() => setImporting(true)}>
          <DownloadIcon /> Імпорт з DocNet
        </Button>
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
          onRowSelectionChange={setRowSelection}
          onRowClick={(a) => void navigate(`/appeals/${a.id}`)}
          empty="Звернень ще немає. Натисніть «Імпорт з DocNet»."
        />
      )}

      {total > 0 && (
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span>
            Звернень: {total}. Сторінка {page} з {pages}
          </span>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => goTo(page - 1)}>
              <ChevronLeftIcon /> Попередня
            </Button>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => goTo(page + 1)}>
              Наступна <ChevronRightIcon />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Whether the appeal's scan is stored, still to be downloaded, or missing because the appeal has no document. */
export function ScanBadge({ appeal }: { appeal: Appeal }) {
  if (appeal.fileMd5 === null) {
    return <span className="text-muted-foreground">Немає</span>
  }

  return appeal.scanStored ? <Badge>Завантажено</Badge> : <Badge variant="outline">Ще не завантажено</Badge>
}
