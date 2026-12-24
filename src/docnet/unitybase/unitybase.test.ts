import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  AccessDeniedError,
  Conn,
  getDocument,
  IntegrityError,
  NotFoundError,
  parseFileMeta,
  UnityBaseError,
  verifyFile,
} from './index.js'

/** A fetch that records each request and answers with status and body. */
function fakeFetch(status: number, body: string | Uint8Array) {
  return vi.fn<typeof fetch>(async () => new Response(body, { status }))
}

function conn(fetch: typeof globalThis.fetch = fakeFetch(200, '[]')) {
  return new Conn({ baseUrl: 'https://docnet.invalid/', user: 'integration', fetch })
}

function request(fetch: ReturnType<typeof fakeFetch>) {
  const [url, init] = fetch.mock.calls[0]!
  return { url: String(url), init: init!, headers: new Headers(init!.headers) }
}

/** Compares a query's request with the expected JSON text, key order included, ignoring whitespace in want. */
function expectUbql(json: string, want: string) {
  expect(json).toBe(JSON.stringify(JSON.parse(want)))
}

const ubqlRows = (fields: string[], data: unknown[][]) => JSON.stringify([{ resultData: { fields, data } }])

describe('connection settings', () => {
  it('sends requests through the given fetch', async () => {
    const fetch = fakeFetch(200, ubqlRows(['ID'], []))
    await conn(fetch).repository('doc_appldoc').attrs('ID').select()
    expect(fetch).toHaveBeenCalledOnce()
    expect(request(fetch).url).toBe('https://docnet.invalid/ubql')
  })

  it.each([
    ['baseUrl', { baseUrl: '', user: 'u', fetch: fakeFetch(200, '') }],
    ['user', { baseUrl: 'https://x', user: '', fetch: fakeFetch(200, '') }],
    ['fetch', { baseUrl: 'https://x', user: 'u', fetch: undefined as unknown as typeof fetch }],
  ])('fails naming a missing %s', (name, config) => {
    expect(() => new Conn(config)).toThrow(name)
    if (typeof config.fetch === 'function') {
      expect(config.fetch).not.toHaveBeenCalled()
    }
  })
})

describe('UBIP authentication', () => {
  it('sends the header on a select', async () => {
    const fetch = fakeFetch(200, ubqlRows(['ID'], []))
    await conn(fetch).repository('doc_appldoc').attrs('ID').select()
    expect(request(fetch).headers.get('Authorization')).toBe('UBIP integration')
  })
})

describe('building select queries', () => {
  it('builds the full request', () => {
    const q = conn()
      .repository('doc_appldoc')
      .attrs('ID', 'regDate')
      .where('regDate', 'moreEqual', new Date('2026-12-01T00:00:00Z'))
      .where('ID', 'in', [1, 2])
      .orderByDesc('regDate')
      .orderBy('ID')
      .limit(10)
      .start(20)

    expectUbql(
      q.toUbql(),
      `{
        "entity": "doc_appldoc",
        "method": "select",
        "fieldList": ["ID", "regDate"],
        "whereList": {
          "w1": {"expression": "[regDate]", "condition": "moreEqual", "values": {"w1": "2026-12-01T00:00:00Z"}},
          "w2": {"expression": "[ID]", "condition": "in", "values": {"w2": [1, 2]}}
        },
        "orderList": {
          "o1": {"expression": "[regDate]", "order": "desc"},
          "o2": {"expression": "[ID]", "order": "asc"}
        },
        "options": {"limit": 10, "start": 20}
      }`,
    )
  })

  it('keeps orderList in the order given, past nine items', () => {
    let q = conn().repository('e').attrs('ID')
    for (let i = 1; i <= 11; i++) q = q.orderBy(`a${i}`)
    const keys = Object.keys(JSON.parse(q.toUbql()).orderList)
    expect(keys).toEqual(['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8', 'o9', 'o10', 'o11'])
  })

  it('lets branches of a shared base differ', () => {
    const base = conn().repository('doc_appldoc').attrs('ID')
    const a = base.where('ID', 'equal', 1)
    const b = base.where('ID', 'equal', 2)

    expect(JSON.parse(a.toUbql()).whereList).toEqual({
      w1: { expression: '[ID]', condition: 'equal', values: { w1: 1 } },
    })
    expect(JSON.parse(b.toUbql()).whereList).toEqual({
      w1: { expression: '[ID]', condition: 'equal', values: { w1: 2 } },
    })
    expect(JSON.parse(base.toUbql()).whereList).toBeUndefined()
  })

  it('reports a query without attributes', () => {
    expect(() => conn().repository('doc_appldoc').toUbql()).toThrow('no attributes')
  })
})

describe('running a select', () => {
  it('posts a one-element array and returns rows in server order', async () => {
    const fetch = fakeFetch(200, ubqlRows(['ID', 'regNumber'], [[2, 'b'], [1, 'a']]))
    const q = conn(fetch).repository('doc_appldoc').attrs('ID', 'regNumber')

    const rows = await q.select()

    expect(rows).toEqual([
      { ID: 2, regNumber: 'b' },
      { ID: 1, regNumber: 'a' },
    ])
    const { init } = request(fetch)
    expect(init.method).toBe('POST')
    expect(init.body).toBe(`[${q.toUbql()}]`)
  })

  it('passes the abort signal to fetch', async () => {
    const fetch = fakeFetch(200, ubqlRows(['ID'], []))
    const signal = new AbortController().signal
    await conn(fetch).repository('e').attrs('ID').select(signal)
    expect(request(fetch).init.signal).toBe(signal)
  })
})

describe('server errors', () => {
  it('identifies access denied, with status and message', async () => {
    const body = '{"success":false,"errCode":0,"errMsg":"<<<Access deny>>>"}'
    const err = await conn(fakeFetch(403, body)).repository('doc_appldoc').attrs('ID').select().catch((e) => e)

    expect(err).toBeInstanceOf(AccessDeniedError)
    expect(err.status).toBe(403)
    expect(err.serverMessage).toBe('<<<Access deny>>>')
  })

  it('identifies access denied from the message alone', async () => {
    const body = '{"success":false,"errMsg":"<<<Access deny>>>"}'
    const err = await conn(fakeFetch(200, body)).repository('e').attrs('ID').select().catch((e) => e)
    expect(err).toBeInstanceOf(AccessDeniedError)
  })

  it('reports a bare HTTP 500 as another error', async () => {
    const err = await conn(fakeFetch(500, '')).repository('doc_appldoc').attrs('noSuchAttr').select().catch((e) => e)

    expect(err).toBeInstanceOf(UnityBaseError)
    expect(err).not.toBeInstanceOf(AccessDeniedError)
    expect(err.status).toBe(500)
  })

  it('reports a body that is not a UBQL result', async () => {
    const err = await conn(fakeFetch(200, '<html>')).repository('e').attrs('ID').select().catch((e) => e)
    expect(err).toBeInstanceOf(UnityBaseError)
    expect(err.serverMessage).toBe('<html>')
  })
})

describe('file metadata', () => {
  it('decodes the metadata', () => {
    // The shape the test server returns for doc_appldoc.document, with made-up values.
    const value =
      '{"v":1,"store":"docs","fName":"x.pdf","origName":"scan.pdf","relPath":"2026/12/18",' +
      '"ct":"application/pdf","size":48213,"md5":"0123456789abcdef0123456789abcdef","revision":2}'

    expect(parseFileMeta(value)).toEqual({
      origName: 'scan.pdf',
      contentType: 'application/pdf',
      size: 48213,
      md5: '0123456789abcdef0123456789abcdef',
      revision: 2,
      store: 'docs',
      relPath: '2026/12/18',
      fName: 'x.pdf',
      v: 1,
    })
  })

  it.each([null, ''])('gives no metadata for %j', (value) => {
    expect(parseFileMeta(value)).toBeUndefined()
  })

  it('rejects a value that is not a string', () => {
    expect(() => parseFileMeta(42)).toThrow('want a JSON string')
  })
})

describe('downloading a file', () => {
  it('requests getDocument and returns the body', async () => {
    const fetch = fakeFetch(200, '%PDF-1.4 test')
    const body = await getDocument(conn(fetch), { entity: 'doc_appldoc', attribute: 'document', id: 42 })

    expect(await new Response(body).text()).toBe('%PDF-1.4 test')
    const { url, headers } = request(fetch)
    const u = new URL(url)
    expect(u.pathname).toBe('/getDocument')
    expect(Object.fromEntries(u.searchParams)).toEqual({ entity: 'doc_appldoc', attribute: 'document', ID: '42' })
    expect(headers.get('Authorization')).toBe('UBIP integration')
  })

  it('identifies a missing file as not found, not access denied', async () => {
    const ref = { entity: 'doc_appldoc', attribute: 'document', id: 1 }
    const err = await getDocument(conn(fakeFetch(404, 'Not Found')), ref).catch((e) => e)

    expect(err).toBeInstanceOf(NotFoundError)
    expect(err).not.toBeInstanceOf(AccessDeniedError)
  })
})

describe('checking a file', () => {
  const content = new TextEncoder().encode('%PDF-1.4 test')
  const meta = { size: content.length, md5: createHash('md5').update(content).digest('hex') }

  it('accepts matching content', () => {
    expect(() => verifyFile(content, meta)).not.toThrow()
  })

  it('rejects short content', () => {
    expect(() => verifyFile(content.slice(0, 5), meta)).toThrow(IntegrityError)
  })

  it('rejects content of the recorded size with one byte changed', () => {
    const changed = new TextEncoder().encode('%PDF-1.4 tesT')
    expect(() => verifyFile(changed, meta)).toThrow(IntegrityError)
  })
})
