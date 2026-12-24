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
