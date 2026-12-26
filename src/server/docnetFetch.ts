import { Agent, fetch as undiciFetch } from 'undici'

/**
 * Returns the fetch the DocNet client sends its requests with. With insecure set, it accepts the test server's
 * self-signed certificate, for these requests only rather than for the whole process. Requests time out after
 * timeoutMs without a response, so the largest scans (tens of MB) still have time to arrive.
 */
export function docnetFetch(options: { insecure: boolean; timeoutMs: number }): typeof fetch {
  const dispatcher = new Agent({
    connect: { rejectUnauthorized: !options.insecure },
    headersTimeout: options.timeoutMs,
    bodyTimeout: options.timeoutMs,
  })

  // undici's fetch is the one Node.js ships; its types differ from the DOM's only in details the client does not use.
  return ((input: Parameters<typeof fetch>[0], init?: RequestInit) =>
    undiciFetch(input as never, { ...(init as object), dispatcher })) as unknown as typeof fetch
}

/**
 * Wraps a fetch to record each request and DocNet's answer through record: the method, the path with its query, the
 * JSON body (other bodies by size only), the status and the response text. Meant for the writer, so what Suplika sends
 * can be compared with what DocNet's own forms send.
 */
export function recordingFetch(inner: typeof fetch, record: (entry: string) => void): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const body = init?.body
    const sent =
      typeof body === 'string' ? body : body instanceof Uint8Array ? `<${body.length} bytes>` : body ? '<body>' : ''
    const resp = await inner(input, init)
    const text = await resp.clone().text()
    record(
      [
        `${new Date().toISOString()} ${init?.method ?? 'GET'} ${url.pathname}${url.search}`,
        `  sent: ${sent}`,
        `  got ${resp.status}: ${text.slice(0, 2000)}`,
      ].join('\n'),
    )
    return resp
  }) as typeof fetch
}
