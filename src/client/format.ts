/** Formatting for the screens, in Ukrainian and in Kyiv time. */

const day = { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Kyiv' } as const
const dateTime = new Intl.DateTimeFormat('uk-UA', { ...day, hour: '2-digit', minute: '2-digit' })
const date = new Intl.DateTimeFormat('uk-UA', day)

export const formatDateTime = (d: Date | string) => dateTime.format(new Date(d))
export const formatDate = (d: Date | string) => date.format(new Date(d))

/** A size in bytes as КБ or МБ. */
export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} КБ`
  }

  return `${(bytes / 1024 / 1024).toLocaleString('uk-UA', { maximumFractionDigits: 1 })} МБ`
}

/** A day given as YYYY-MM-DD, as DD.MM.YYYY. */
export const formatDay = (day: string) => day.split('-').reverse().join('.')
