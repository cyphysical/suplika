import { RefreshCwIcon } from 'lucide-react'
import { Fragment, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { remult } from 'remult'
import { toast } from 'sonner'
import { IconButton } from '@/components/IconButton'
import { SearchInput } from '@/components/SearchInput'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { errorText } from '@/errors'
import { Question, QuestionGroup } from '../../shared/Question'
import { QuestionsController } from '../../shared/QuestionsController'
import { freshSeconds, useRefreshOnOpen } from '@/refreshOnOpen'

/** The classifier is small; the page shows all of it. */
const limit = 1000

/**
 * DocNet's classifier of appeals' questions, as copied into Suplika: one table with a row for each group of questions
 * and the group's questions under it, each with its subtopics. Read-only; one button reads it from DocNet again. A
 * search shows the questions whose code, name or subtopics match, and all questions of the groups whose name matches.
 */
export function QuestionsPage() {
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const [data, setData] = useState<{ groups: QuestionGroup[]; questions: Question[] }>()
  const [error, setError] = useState<string>()
  const [refreshing, setRefreshing] = useState(false)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    let current = true
    const load = async () => {
      const groups = await remult.repo(QuestionGroup).find({ limit })
      const matchingGroups = query
        ? groups.filter((g) => `${g.code} ${g.name}`.toLowerCase().includes(query.toLowerCase())).map((g) => g.id)
        : []
      const questions = await remult.repo(Question).find({
        where: query
          ? {
              $or: [
                { code: { $contains: query } },
                { name: { $contains: query } },
                { subtopics: { $contains: query } },
                { groupId: { $in: matchingGroups } },
              ],
            }
          : {},
        limit,
      })
      return { groups, questions }
    }
    load()
      .then((d) => {
        if (!current) return
        setData(d)
        setError(undefined)
      })
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [query, reloads])

  const onSearch = useCallback((q: string) => setParams(q ? { q } : {}), [setParams])

  // The classifier as DocNet has it now, read in the background while the copy shows.
  const refreshingOnOpen = useRefreshOnOpen(
    'questions',
    async () => {
      await QuestionsController.refresh(freshSeconds)
      return 1
    },
    () => setReloads((r) => r + 1),
  )

  const refresh = async () => {
    setRefreshing(true)
    try {
      const n = await QuestionsController.refresh()
      toast.success(`Оновлено з DocNet: груп питань ${n.groups}, питань ${n.questions}`)
      setReloads((r) => r + 1)
    } catch (err) {
      toast.error(`Не вдалося оновити з DocNet: ${errorText(err)}`)
    } finally {
      setRefreshing(false)
    }
  }

  // Groups in code order, each with its questions; without a search, groups without questions show too.
  const sections: { group?: QuestionGroup; questions: Question[] }[] = (data?.groups ?? [])
    .map((g) => ({ group: g, questions: data!.questions.filter((q) => q.groupId === g.id) }))
    .filter((s) => !query || s.questions.length > 0)
  const ungrouped = (data?.questions ?? []).filter((q) => q.groupId === null)
  if (ungrouped.length > 0) sections.push({ questions: ungrouped })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <SearchInput value={query} onChange={onSearch} placeholder="Код, назва або підпитання" label="Пошук питань" />
        <IconButton
          variant="outline"
          label="Оновити з DocNet"
          icon={<RefreshCwIcon className={refreshing || refreshingOnOpen ? 'animate-spin' : undefined} />}
          disabled={refreshing}
          onClick={() => void refresh()}
        />
      </div>

      {error && <p className="text-destructive">Не вдалося завантажити: {error}</p>}

      {data !== undefined && (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-24">Код</TableHead>
                <TableHead>Питання</TableHead>
                <TableHead>Підпитання</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sections.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="h-24 text-center text-muted-foreground">
                    {query ? 'Нічого не знайдено.' : 'Ще порожньо. Оновіть з DocNet.'}
                  </TableCell>
                </TableRow>
              )}
              {sections.map(({ group, questions }) => (
                <Fragment key={group?.id ?? 'ungrouped'}>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableCell className="font-medium">{group?.code}</TableCell>
                    <TableCell colSpan={2} className="font-medium whitespace-normal">
                      {group ? group.name : 'Без групи'}
                      <span className="ml-2 font-normal text-muted-foreground">{questions.length}</span>
                    </TableCell>
                  </TableRow>
                  {questions.map((q) => (
                    <QuestionRow key={q.id} question={q} />
                  ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

function QuestionRow({ question }: { question: Question }) {
  const lines = question.subtopics ? question.subtopics.split('\n') : []
  return (
    <TableRow>
      <TableCell className="pl-6 align-top text-muted-foreground">{question.code}</TableCell>
      <TableCell className="align-top whitespace-normal">{question.name}</TableCell>
      <TableCell className="align-top whitespace-normal">
        {lines.length > 0 && (
          <details>
            <summary className="cursor-pointer text-muted-foreground">{lines.length}</summary>
            <ul className="mt-1 space-y-0.5 text-xs">
              {lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </details>
        )}
      </TableCell>
    </TableRow>
  )
}
