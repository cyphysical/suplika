/**
 * What the chat shows when the assistant wants to change something in DocNet: the change in words and two buttons.
 * Nothing reaches DocNet until the person clicks «Надіслати в DocNet».
 */
import { CheckIcon, SendIcon, XIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { remult } from 'remult'
import { ExecutorAvatar } from '@/components/ExecutorAvatar'
import { Button } from '@/components/ui/button'
import { formatDay } from '@/format'
import { Appeal } from '../../shared/Appeal'
import { Executor } from '../../shared/Executor'

/** Roles as the department names them. */
const roleNames: Record<string, string> = {
  MAIN: 'Головний',
  COEXECUTOR: 'Співвиконавець',
  CONTROLLER: 'Контролер',
  INFO: 'До відома',
}

/** The draft resolution the assistant proposes, as create_resolution_in_docnet takes it. */
interface ResolutionInput {
  id: string
  text?: string
  executionTerm?: string
  executors: { executorId: string; role: string; responsible?: boolean }[]
}

/**
 * The confirmation of a draft resolution for DocNet. decided is the person's answer once given; the buttons then give
 * way to it.
 */
export function ResolutionApproval({
  input,
  decided,
  onDecide,
}: {
  input: ResolutionInput
  decided: boolean | undefined
  onDecide: (approved: boolean) => void
}) {
  const [appeal, setAppeal] = useState<Appeal | null>()
  const [names, setNames] = useState(new Map<string, string>())
  const ids = input.executors.map((x) => x.executorId).join(',')

  useEffect(() => {
    let current = true
    Promise.all([
      remult.repo(Appeal).findId(input.id),
      remult.repo(Executor).find({ where: { id: { $in: ids.split(',').filter(Boolean) } } }),
    ])
      .then(([a, people]) => {
        if (!current) return
        setAppeal(a ?? null)
        setNames(new Map(people.map((p) => [p.id, p.fullName || p.shortName])))
      })
      .catch(() => current && setAppeal(null))
    return () => {
      current = false
    }
  }, [input.id, ids])

  // With nobody marked, the first main executor answers for it, as the server decides.
  const marked =
    input.executors.find((x) => x.responsible) ?? input.executors.find((x) => x.role === 'MAIN') ?? input.executors[0]

  return (
    <div className="space-y-3 rounded-lg border bg-muted/40 p-3 text-sm">
      <p className="font-medium">
        Створити в DocNet проєкт резолюції до звернення {appeal?.regNumber ?? (appeal === null ? input.id : '…')}?
      </p>
      <dl className="grid grid-cols-[6rem_1fr] gap-x-2 gap-y-1">
        <dt className="text-muted-foreground">Текст</dt>
        <dd>{input.text?.trim() || 'Прошу опрацювати встановленим порядком'}</dd>
        <dt className="text-muted-foreground">Термін</dt>
        <dd>{input.executionTerm ? formatDay(input.executionTerm) : '14 днів від сьогодні'}</dd>
        <dt className="text-muted-foreground">Виконавці</dt>
        <dd>
          <ul className="space-y-1">
            {input.executors.map((x) => (
              <li key={x.executorId} className="flex items-center gap-2">
                <ExecutorAvatar id={x.executorId} name={names.get(x.executorId) ?? ''} withName />
                <span className="text-muted-foreground">
                  {x === marked ? 'відповідальний' : (roleNames[x.role] ?? x.role).toLowerCase()}
                </span>
              </li>
            ))}
          </ul>
        </dd>
      </dl>
      <p className="text-xs text-muted-foreground">
        Проєкт не підписаний: підписує керівник у DocNet. Змінювати й видаляти його до підпису можна в DocNet.
      </p>
      {decided === undefined ? (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => onDecide(true)}>
            <SendIcon /> Надіслати в DocNet
          </Button>
          <Button size="sm" variant="outline" onClick={() => onDecide(false)}>
            <XIcon /> Відхилити
          </Button>
        </div>
      ) : (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          {decided ? <CheckIcon className="size-3.5" /> : <XIcon className="size-3.5" />}
          {decided ? 'Підтверджено' : 'Відхилено'}
        </p>
      )}
    </div>
  )
}
