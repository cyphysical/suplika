/** The error's message followed by those of its causes, so "fetch failed" says why, such as a connect timeout. */
export function errorMessage(err: unknown): string {
  const parts: string[] = []
  for (let e: unknown = err; e !== undefined && parts.length < 5; e = e instanceof Error ? e.cause : undefined) {
    const m = e instanceof Error ? e.message : String(e)
    if (m !== '' && !parts.includes(m)) parts.push(m)
  }
  return parts.join(': ')
}
