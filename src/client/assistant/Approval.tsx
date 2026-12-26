/**
 * What the chat shows when the assistant wants to change something in DocNet: the change in words and two buttons.
 * Nothing reaches DocNet until the person clicks «Надіслати в DocNet».
 */
import { CheckIcon, SendIcon, XIcon } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { remult } from 'remult'
import { ExecutorAvatar } from '@/components/ExecutorAvatar'
import { Button } from '@/components/ui/button'
import { formatDay } from '@/format'
import { Appeal } from '../../shared/Appeal'
import { Citizen } from '../../shared/Citizen'
import { Executor } from '../../shared/Executor'
import { Provider } from '../../shared/Provider'
import { Question, QuestionGroup } from '../../shared/Question'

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
      <Decision decided={decided} onDecide={onDecide} />
    </div>
  )
}

/** The classification the assistant proposes, as set_appeal_classification_in_docnet takes it. */
interface ClassificationInput {
  id: string
  groupCode: string
  questionCode: string
  summary?: string
}

/** The confirmation of a change to an appeal's classification in DocNet: what it is now, and what it will be. */
export function ClassificationApproval({
  input,
  decided,
  onDecide,
}: {
  input: ClassificationInput
  decided: boolean | undefined
  onDecide: (approved: boolean) => void
}) {
  const [appeal, setAppeal] = useState<Appeal | null>()
  const [group, setGroup] = useState<QuestionGroup>()
  const [question, setQuestion] = useState<Question>()

  useEffect(() => {
    let current = true
    Promise.all([
      remult.repo(Appeal).findId(input.id),
      remult.repo(QuestionGroup).findFirst({ code: input.groupCode }),
      remult.repo(Question).findFirst({ code: input.questionCode }),
    ])
      .then(([a, g, q]) => {
        if (!current) return
        setAppeal(a ?? null)
        setGroup(g)
        setQuestion(q)
      })
      .catch(() => current && setAppeal(null))
    return () => {
      current = false
    }
  }, [input.id, input.groupCode, input.questionCode])

  const rows: [string, string | null | undefined, string][] = [
    ['Група питань', appeal?.questionGroupName, `${input.groupCode} ${group?.name ?? ''}`.trim()],
    ['Основне питання', appeal?.questionName, `${input.questionCode} ${question?.name ?? ''}`.trim()],
    ...(input.summary?.trim()
      ? [['Короткий зміст', appeal?.summary, input.summary.trim()] as [string, string | null | undefined, string]]
      : []),
  ]

  return (
    <div className="space-y-3 rounded-lg border bg-muted/40 p-3 text-sm">
      <p className="font-medium">
        Змінити в DocNet класифікацію звернення {appeal?.regNumber ?? (appeal === null ? input.id : '…')}?
      </p>
      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-2">
        {rows.map(([label, now, next]) => (
          <Fragment key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="space-y-0.5">
              {now === next ? (
                <p>
                  {next} <span className="text-xs text-muted-foreground">(без змін)</span>
                </p>
              ) : (
                <>
                  <p className="text-muted-foreground line-through">{now || 'не вказано'}</p>
                  <p>{next}</p>
                </>
              )}
            </dd>
          </Fragment>
        ))}
      </dl>
      {!input.summary?.trim() && <p className="text-xs text-muted-foreground">«Короткий зміст» лишається як є.</p>}
      <Decision decided={decided} onDecide={onDecide} />
    </div>
  )
}

/** The citizen the assistant proposes, as set_appeal_citizen_in_docnet takes it. */
interface CitizenInput {
  id: string
  citizenId: string
  categoryCode?: string
  socialStatusCode?: string
}

/** The confirmation of linking a citizen to an appeal in DocNet: who it is now, who it will be, and what comes with it. */
export function CitizenApproval({
  input,
  decided,
  onDecide,
}: {
  input: CitizenInput
  decided: boolean | undefined
  onDecide: (approved: boolean) => void
}) {
  const [appeal, setAppeal] = useState<Appeal | null>()
  const [citizen, setCitizen] = useState<Citizen | null>()

  useEffect(() => {
    let current = true
    Promise.all([remult.repo(Appeal).findId(input.id), remult.repo(Citizen).findId(input.citizenId)])
      .then(([a, c]) => {
        if (!current) return
        setAppeal(a ?? null)
        setCitizen(c ?? null)
      })
      .catch(() => current && setAppeal(null))
    return () => {
      current = false
    }
  }, [input.id, input.citizenId])

  return (
    <div className="space-y-3 rounded-lg border bg-muted/40 p-3 text-sm">
      <p className="font-medium">
        Вказати в DocNet громадянина для звернення {appeal?.regNumber ?? (appeal === null ? input.id : 'без номера')}?
      </p>
      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-2">
        <dt className="text-muted-foreground">Громадянин</dt>
        <dd className="space-y-0.5">
          {appeal?.citizenName && appeal.citizenId !== input.citizenId && (
            <p className="text-muted-foreground line-through">{appeal.citizenName}</p>
          )}
          <p>{citizen ? citizen.fullName : citizen === null ? input.citizenId : '…'}</p>
          {citizen && (
            <p className="text-xs text-muted-foreground">
              {[citizen.birthDate && `нар. ${formatDay(citizen.birthDate)}`, citizen.address]
                .filter(Boolean)
                .join(', ')}
            </p>
          )}
        </dd>
        {input.categoryCode && (
          <>
            <dt className="text-muted-foreground">Категорія</dt>
            <dd>код {input.categoryCode}, замість указаної в реєстрі</dd>
          </>
        )}
        {input.socialStatusCode && (
          <>
            <dt className="text-muted-foreground">Соціальний стан</dt>
            <dd>код {input.socialStatusCode}, замість указаного в реєстрі</dd>
          </>
        )}
      </dl>
      <p className="text-xs text-muted-foreground">
        Як і картка DocNet, запис скопіює з реєстру ПІБ, стать, {input.categoryCode ? '' : 'категорію, '}
        {input.socialStatusCode ? '' : 'соціальний стан, '}місце роботи й регіон, адресу й контакти з останнього
        звернення громадянина, а позначку повторності й попереднє звернення поставить за правилами DocNet.
      </p>
      <Decision decided={decided} onDecide={onDecide} />
    </div>
  )
}

/** The confirmation of registering an appeal in DocNet: the appeal as it will be registered. */
export function RegistrationApproval({
  input,
  decided,
  onDecide,
}: {
  input: { id: string }
  decided: boolean | undefined
  onDecide: (approved: boolean) => void
}) {
  const [appeal, setAppeal] = useState<Appeal | null>()

  useEffect(() => {
    let current = true
    remult
      .repo(Appeal)
      .findId(input.id)
      .then((a) => current && setAppeal(a ?? null))
      .catch(() => current && setAppeal(null))
    return () => {
      current = false
    }
  }, [input.id])

  const rows: [string, string | null | undefined][] = appeal
    ? [
        ['Громадянин', appeal.citizenName],
        ['Тип', appeal.appealType],
        ['Група питань', appeal.questionGroupName],
        ['Основне питання', appeal.questionName],
        ['Короткий зміст', appeal.summary],
      ]
    : []

  return (
    <div className="space-y-3 rounded-lg border bg-muted/40 p-3 text-sm">
      <p className="font-medium">Зареєструвати звернення в DocNet?</p>
      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1">
        {rows.map(([label, value]) => (
          <Fragment key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={value ? 'whitespace-pre-line' : 'text-destructive'}>{value || 'не вказано'}</dd>
          </Fragment>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        DocNet дасть зверненню наступний номер у журналі й передасть на розгляд.
      </p>
      <Decision decided={decided} onDecide={onDecide} />
    </div>
  )
}

/**
 * The request to a provider the assistant proposes to create in DocNet: the provider, the signer, and the standard
 * letter, with a link to the page where it can be read and changed before creating it there instead.
 */
export function RequestApproval({
  input,
  decided,
  onDecide,
}: {
  input: { id: string; providerId: string; signerName?: string }
  decided: boolean | undefined
  onDecide: (approved: boolean) => void
}) {
  const [provider, setProvider] = useState<Provider | null>()

  useEffect(() => {
    let current = true
    remult
      .repo(Provider)
      .findId(input.providerId)
      .then((p) => current && setProvider(p ?? null))
      .catch(() => current && setProvider(null))
    return () => {
      current = false
    }
  }, [input.providerId])

  return (
    <div className="space-y-3 rounded-lg border bg-muted/40 p-3 text-sm">
      <p className="font-medium">Створити запит до постачальника в DocNet?</p>
      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1">
        <dt className="text-muted-foreground">Постачальник</dt>
        <dd className={provider === null ? 'text-destructive' : undefined}>
          {provider === null
            ? 'не знайдено'
            : provider && `${provider.name}${provider.edrpou ? `, ЄДРПОУ ${provider.edrpou}` : ''}`}
        </dd>
        <dt className="text-muted-foreground">Підписант</dt>
        <dd>{input.signerName?.trim() || 'Виконавець звернення'}</dd>
        <dt className="text-muted-foreground">Лист</dt>
        <dd>
          Стандартний текст відділу, заповнений даними звернення.{' '}
          <Link className="underline" to={`/appeals/${input.id}/request?provider=${input.providerId}`}>
            Переглянути чи змінити
          </Link>
        </dd>
      </dl>
      <p className="text-xs text-muted-foreground">
        У DocNet з’явиться непідписаний вихідний документ; надішліть його на підпис у DocNet.
      </p>
      <Decision decided={decided} onDecide={onDecide} />
    </div>
  )
}

/** The two buttons, or the person's answer once given. */
function Decision({ decided, onDecide }: { decided: boolean | undefined; onDecide: (approved: boolean) => void }) {
  return decided === undefined ? (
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
  )
}
