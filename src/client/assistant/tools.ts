/**
 * The assistant's tools by name, described for the chat. The server's model has the read-only ones (assistantTools.ts);
 * the others are planned, and only the previews, shown when no model is connected, name them.
 */
export const plannedTools = {
  get_current_page: 'Яку сторінку Супліки відкрито: звернення, громадянина, виконавця або список із фільтрами',
  get_citizen: 'Показати громадянина та його звернення',
  search_executors: 'Знайти виконавців у Супліці за ПІБ або посадою',
  get_question_classifier: 'Показати групи питань і питання з DocNet',
  create_resolution_in_docnet: 'Створити проєкт резолюції в DocNet, після підтвердження',
  find_citizens_in_docnet: 'Знайти громадян у реєстрі DocNet за ПІБ',
  find_providers: 'Знайти постачальника, якому писати запит',
  open_provider_request: 'Відкрити проєкт запиту до постачальника',
  create_provider_request_in_docnet: 'Створити запит до постачальника в DocNet, після підтвердження',
  get_citizen_appeals_in_docnet: 'Показати звернення громадянина в DocNet і хто їх виконував',
  get_citizen_options: 'Показати категорії й соціальні стани громадян з DocNet',
  register_appeal_in_docnet: 'Зареєструвати звернення в DocNet, після підтвердження',
  set_appeal_citizen_in_docnet: 'Вказати громадянина звернення в DocNet, після підтвердження',
  set_appeal_classification_in_docnet: 'Змінити класифікацію звернення в DocNet, після підтвердження',
  get_executor: 'Показати виконавця та його звернення',
  appeal_totals: 'Підсумки по зверненнях: за станом, типом і виконавцем',
  search_appeals: 'Знайти звернення в Супліці за номером, станом, типом, виконавцем або громадянином',
  get_appeal: 'Показати звернення: метадані, громадянина, скан',
  list_docnet_appeals: 'Отримати з DocNet звернення, змінені за період, з позначкою, які вже імпортовано',
  import_appeals: 'Імпортувати вибрані звернення з DocNet',
  search_citizens: 'Знайти громадян у Супліці за ПІБ, адресою, телефоном або email',
  search_docnet_citizens: 'Знайти громадян у DocNet за ПІБ і статтю',
} as const

export type ToolName = keyof typeof plannedTools

/** What a tool does, as a step the chat shows while it runs and in its list of steps: plain words, no tool names. */
const stepLabels: Record<string, string> = {
  get_current_page: 'Дивлюся відкриту сторінку',
  appeal_totals: 'Рахую звернення',
  search_appeals: 'Шукаю звернення',
  get_appeal: 'Читаю звернення',
  read_appeal_document: 'Читаю текст звернення',
  recognize_appeal_document: 'Розпізнаю скан звернення',
  search_citizens: 'Шукаю громадян',
  get_citizen: 'Читаю дані громадянина',
  get_citizen_options: 'Дивлюся категорії громадян у DocNet',
  find_citizens_in_docnet: 'Шукаю громадянина в DocNet',
  search_docnet_citizens: 'Шукаю громадянина в DocNet',
  get_citizen_appeals_in_docnet: 'Дивлюся звернення громадянина в DocNet',
  search_executors: 'Шукаю виконавців',
  get_executor: 'Читаю дані виконавця',
  get_question_classifier: 'Дивлюся класифікатор питань',
  find_providers: 'Шукаю постачальника',
  open_provider_request: 'Відкриваю запит до постачальника',
  set_appeal_citizen_in_docnet: 'Вказую громадянина в DocNet',
  set_appeal_classification_in_docnet: 'Змінюю класифікацію в DocNet',
  register_appeal_in_docnet: 'Реєструю звернення в DocNet',
  create_resolution_in_docnet: 'Створюю проєкт резолюції в DocNet',
  create_provider_request_in_docnet: 'Створюю запит у DocNet',
  list_docnet_appeals: 'Дивлюся звернення в DocNet',
  import_appeals: 'Імпортую звернення з DocNet',
}

/** The step a tool call is, for the chat. */
export const stepLabel = (name: string) => stepLabels[name] ?? 'Працюю з даними'
