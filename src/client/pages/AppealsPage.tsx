import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { remult, type EntityFilter } from 'remult'
import { appealColumns, appealLabel, useAppealColumnVisibility } from '@/appealColumns'
import { EntityTable } from '@/components/EntityTable'
import { AppealsDocnetButton } from '@/components/RefreshButton'
import { Pager } from '@/components/Pager'
import { appealDeletion } from '@/deletions'
import { errorText } from '@/errors'
import { Appeal } from '../../shared/Appeal'
import { ImportDialog } from './ImportDialog'

/** Appeals per page. */
const pageSize = 50

const repo = remult.repo(Appeal)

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
  const [appeals, setAppeals] = useState<Appeal[]>()
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string>()
  const [importing, setImporting] = useState(false)
  // Incremented to load the page again after an import or a deletion.
  const [reloads, setReloads] = useState(0)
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
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [page, query, reloads])

  // A new search starts on the first page.
  const onSearch = useCallback((q: string) => setParams(q ? { q } : {}), [setParams])
  const reload = () => setReloads((n) => n + 1)

  return (
    <>
      <EntityTable
        columns={appealColumns}
        data={appeals}
        getRowId={(a) => a.id}
        rowLabel={appealLabel}
        onRowClick={(a) => void navigate(`/appeals/${a.id}`)}
        empty={query ? 'Нічого не знайдено.' : 'Звернень ще немає. Натисніть «Імпорт з DocNet».'}
        deletion={appealDeletion}
        onDeleted={reload}
        error={error}
        search={{
          value: query,
          onChange: onSearch,
          placeholder: 'Номер, громадянин, виконавець, стан або тип',
          label: 'Пошук звернень за номером, громадянином, виконавцем, станом або типом',
          className: 'w-80',
        }}
        columnVisibility={columnVisibility}
        onColumnVisibilityChange={setColumnVisibility}
        actions={(selected) => (
          <AppealsDocnetButton
            selected={selected}
            importLabel="Імпорт з DocNet: отримати змінені звернення й вибрати, які імпортувати"
            onImport={() => setImporting(true)}
            onRefreshed={reload}
          />
        )}
        footer={
          <Pager
            total={total}
            page={page}
            pageSize={pageSize}
            noun="Звернень"
            onPage={(p) => setParams({ ...(query ? { q: query } : {}), ...(p === 1 ? {} : { page: String(p) }) })}
          />
        }
      />
      <ImportDialog open={importing} onOpenChange={setImporting} onImported={reload} />
    </>
  )
}
