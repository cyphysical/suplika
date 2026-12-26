/**
 * What the user is looking at, sent with every message to the assistant so it understands «це звернення» or «ці
 * результати». IDs are Suplika's; the model looks the records up with its other tools.
 */
export interface PageContext {
  /** The page's address, as in the browser. */
  url: string
  /** The page, described in Ukrainian for the model. */
  page: string
  appealId?: string
  citizenId?: string
  executorId?: string
  /** A list's search and filters, as in the address. */
  filters?: Record<string, string>
  /** The list's page number. */
  listPage?: number
  /** On an appeal's page, what of its document is shown: the scan, its text, or both. */
  documentView?: string
}

const views: Record<string, string> = { scan: 'лише скан', text: 'лише текст', both: 'скан і текст поруч' }

/** The context of the page now open, from the address. */
export function pageContext(location: Location = window.location): PageContext {
  const path = location.pathname
  const params = new URLSearchParams(location.search)
  const listPage = Number(params.get('page')) || 1
  params.delete('page')
  // A citizen opened over the page, by ?citizen=.
  const citizen = params.get('citizen') ?? undefined
  params.delete('citizen')
  const filters = Object.fromEntries(params)
  const url = path + location.search
  const list = (page: string): PageContext => ({
    url,
    page,
    listPage,
    ...(Object.keys(filters).length > 0 ? { filters } : {}),
  })

  const base = describe()
  return citizen === undefined
    ? base
    : { ...base, page: `${base.page}; поверх неї відкрито картку громадянина з його зверненнями`, citizenId: citizen }

  function describe(): PageContext {
    let m
    if ((m = /^\/appeals\/([^/]+)\/request$/.exec(path)))
      return { url, page: 'Сторінка запиту до постачальника щодо звернення', appealId: m[1] }
    if ((m = /^\/appeals\/([^/]+)$/.exec(path))) {
      const view = localStorage.getItem('suplika.appeal.view') ?? 'both'
      return { url, page: 'Сторінка звернення', appealId: m[1], documentView: views[view] ?? view }
    }
    if ((m = /^\/citizens\/([^/]+)$/.exec(path)))
      return { url, page: 'Сторінка громадянина з його зверненнями', citizenId: m[1] }
    if ((m = /^\/executors\/([^/]+)$/.exec(path)))
      return { url, page: 'Сторінка виконавця з його зверненнями', executorId: m[1] }
    if (path === '/')
      return list('Список звернень (filters.q — пошук за номером, громадянином, виконавцем, станом або типом)')
    if (path === '/citizens')
      return list('Список громадян (filters: q — пошук за ПІБ, адресою, телефоном, email; gender; region; locality)')
    if (path === '/executors') return list('Список виконавців (filters.q — пошук)')
    if (path === '/questions') return list('Групи питань та питання класифікатора DocNet')
    return { url, page: 'Інша сторінка' }
  }
}
