/**
 * The actions the assistant is meant to call, through a local MCP server that forwards them to Suplika's server. Only
 * the names and descriptions exist so far: the chat shows them while no model is connected.
 */
export const plannedTools = {
  search_appeals: 'Знайти звернення в Супліці за номером, станом, типом, виконавцем або громадянином',
  get_appeal: 'Показати звернення: метадані, громадянина, скан',
  list_docnet_appeals: 'Отримати з DocNet звернення, змінені за період, з позначкою, які вже імпортовано',
  import_appeals: 'Імпортувати вибрані звернення з DocNet',
  search_citizens: 'Знайти громадян у Супліці за ПІБ, адресою, телефоном або email',
  search_docnet_citizens: 'Знайти громадян у DocNet за ПІБ і статтю',
  assign_citizen: 'Призначити зверненню іншого громадянина',
} as const

export type ToolName = keyof typeof plannedTools
