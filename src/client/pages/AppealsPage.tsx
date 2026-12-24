import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { remult } from 'remult'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, formatDateTime } from '@/format'
import { stateName } from '@/states'
import { Appeal } from '../../shared/Appeal'
import { SyncPanel } from './SyncPanel'

/** Appeals per page. */
const pageSize = 50

const repo = remult.repo(Appeal)

/** The main screen: the stored appeals, newest modified first, and the sync button. */
export function AppealsPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
  const [appeals, setAppeals] = useState<Appeal[]>()
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string>()
  // Incremented to load the page again, such as after a sync.
  const [reloads, setReloads] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    let current = true
    Promise.all([repo.find({ page, limit: pageSize, orderBy: { modifiedAt: 'desc', id: 'desc' } }), repo.count()])
      .then(([items, count]) => {
        if (!current) return
        setAppeals(items)
        setTotal(count)
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(err instanceof Error ? err.message : String(err)))
    return () => {
      current = false
    }
  }, [page, reloads])

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const goTo = (p: number) => setParams(p === 1 ? {} : { page: String(p) })

  return (
    <div className="space-y-6">
      <SyncPanel onFinished={() => setReloads((n) => n + 1)} />

      {error && <p className="text-destructive">Не вдалося завантажити звернення: {error}</p>}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Реєстраційний номер</TableHead>
            <TableHead>Дата реєстрації</TableHead>
            <TableHead>Стан</TableHead>
            <TableHead>Змінено в DocNet</TableHead>
            <TableHead>Скан</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {appeals?.map((a) => (
            <TableRow key={a.id} className="cursor-pointer" onClick={() => void navigate(`/appeals/${a.id}`)}>
              {a.regNumber ? (
                <>
                  <TableCell className="font-medium">
                    <Link to={`/appeals/${a.id}`} onClick={(e) => e.stopPropagation()}>
                      {a.regNumber}
                    </Link>
                  </TableCell>
                  <TableCell>{a.regDate ? formatDate(a.regDate) : ''}</TableCell>
                </>
              ) : (
                <TableCell colSpan={2} className="text-muted-foreground">
                  <Link to={`/appeals/${a.id}`} onClick={(e) => e.stopPropagation()}>
                    Не зареєстровано
                  </Link>
                </TableCell>
              )}
              <TableCell>
                <Badge variant="secondary">{stateName(a.state)}</Badge>
              </TableCell>
              <TableCell>{formatDateTime(a.modifiedAt)}</TableCell>
              <TableCell>
                <ScanBadge appeal={a} />
              </TableCell>
            </TableRow>
          ))}
          {appeals?.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                Звернень ще немає. Натисніть «Синхронізувати з DocNet».
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      {total > 0 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Звернень: {total}. Сторінка {page} з {pages}
          </span>
          <div className="flex gap-2">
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
