/**
 * What the chat shows while a reply is pending, as Claude Code does: a pulsing glyph, a phrase that changes every few
 * seconds, and the seconds waited. The phrases come from an old chancery where a супліка, a petition, was read,
 * copied, sealed and filed; while a tool runs, the phrase says what it does.
 */
import { useEffect, useState } from 'react'

const phrases = [
  'Розгортаю сувій',
  'Вмочаю перо в чорнило',
  'Чиню перо',
  'Гортаю реєстри',
  'Шукаю в архіві',
  'Здуваю пил із фоліантів',
  'Перечитую супліку',
  'Розбираю почерк',
  'Читаю між рядків',
  'Вчитуюся в прохання',
  'Звіряю печатки',
  'Розтоплюю сургуч',
  'Нумерую аркуші',
  'Підшиваю справу',
  'Перебираю справи',
  'Шукаю потрібну шухляду',
  'Протираю окуляри',
  'Радимося з писарем',
  'Кличу старшого писаря',
  'Звіряюся з універсалами',
  'Розплутую канцелярит',
  'Зважую аргументи',
  'Розкладаю папери по стосах',
  'Пишу чернетку',
  'Переписую начисто',
  'Чекаю на гінця',
  'Сортую листування',
  'Шукаю в описі справ',
  'Заварюю чай писарям',
  'Згортаю сувій',
]

/** What a running tool is doing, by its name. */
const toolPhrases: Record<string, string> = {
  get_current_page: 'Дивлюся, що у вас відкрито',
  search_appeals: 'Шукаю звернення',
  get_appeal: 'Відкриваю справу',
  search_citizens: 'Шукаю громадян',
  get_citizen: 'Відкриваю картку громадянина',
  search_executors: 'Шукаю виконавців',
  get_question_classifier: 'Гортаю класифікатор питань',
  create_resolution_in_docnet: 'Складаю проєкт резолюції в DocNet',
  find_citizens_in_docnet: 'Гортаю реєстр громадян',
  find_providers: 'Шукаю постачальника',
  open_provider_request: 'Готую проєкт запиту',
  create_provider_request_in_docnet: 'Створюю запит у DocNet',
  get_citizen_appeals_in_docnet: 'Піднімаю попередні звернення',
  get_citizen_options: 'Звіряюся з довідниками',
  register_appeal_in_docnet: 'Реєструю звернення в журналі',
  set_appeal_citizen_in_docnet: 'Вписую громадянина в DocNet',
  set_appeal_classification_in_docnet: 'Вписую класифікацію в DocNet',
  get_executor: 'Відкриваю картку виконавця',
  appeal_totals: 'Рахую звернення',
  read_appeal_document: 'Читаю документ',
  recognize_appeal_document: 'Розпізнаю скан, до хвилини',
}

/** The glyphs of the pulse, there and back, as Claude Code draws it. */
const glyphs = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢']

/** How long each phrase stays, in milliseconds. */
const phraseMs = 3500

export function Pending({ tool }: { tool?: string }) {
  const [started] = useState(() => Date.now())
  const [now, setNow] = useState(started)
  // A random first phrase, so each reply does not start alike.
  const [first] = useState(() => Math.floor(Math.random() * phrases.length))

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 120)
    return () => clearInterval(timer)
  }, [])

  const elapsed = now - started
  const glyph = glyphs[Math.floor(elapsed / 120) % glyphs.length]
  const phrase = (tool && toolPhrases[tool]) ?? phrases[(first + Math.floor(elapsed / phraseMs)) % phrases.length]

  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      {/* Read out once; the changing phrase and seconds would keep interrupting a screen reader. */}
      <span className="sr-only">Асистент готує відповідь</span>
      <span aria-hidden className="w-4 text-center text-base text-primary">
        {glyph}
      </span>
      <span aria-hidden key={phrase} className="animate-in fade-in-0 duration-500">
        {phrase}…
      </span>
      <span aria-hidden className="text-xs tabular-nums">
        {Math.floor(elapsed / 1000)} с
      </span>
    </p>
  )
}
