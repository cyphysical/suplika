import { describe, expect, it, vi } from 'vitest'
import { AccessDeniedError, DocnetClient, NotFoundError, verifyFile } from './index.js'
import { createHash } from 'node:crypto'

const fields = [
  'ID',
  'regNumber',
  'regDate',
  'mi_wfState',
  'mi_modifyDate',
  'document',
  'applTypeID.name',
  'respExecutorEOSID.caption',
  'respExecutorID.caption',
  'executionTerm',
  'personID',
  'respExecutorEOSID.employeeID',
]

const scan = new TextEncoder().encode('%PDF-1.4 scan')
const scanMeta = JSON.stringify({
  origName: 'scan.pdf',
  ct: 'application/pdf',
  size: scan.length,
  md5: createHash('md5').update(scan).digest('hex'),
  revision: 1,
})

function row(id: number, modifiedAt: string, extra: Partial<Record<string, unknown>> = {}) {
  const r: Record<string, unknown> = {
    ID: id,
    regNumber: `${id}/26`,
    regDate: '2026-12-01T09:00:00Z',
    mi_wfState: 'ONCONSIDERATION',
    mi_modifyDate: modifiedAt,
    document: scanMeta,
    'applTypeID.name': 'Лист',
    'respExecutorEOSID.caption': null,
    'respExecutorID.caption': null,
    executionTerm: null,
    personID: null,
    'respExecutorEOSID.employeeID': null,
    ...extra,
  }
  return fields.map((f) => r[f])
}

/** A DocNet stand-in answering every select with rows, and every getDocument with the scan. */
function fakeDocnet(rows: unknown[][], status = 200, body?: string) {
  const fetch = vi.fn<typeof globalThis.fetch>(async (url) => {
    if (String(url).includes('/getDocument')) {
      return new Response(scan, { status })
    }

    return new Response(body ?? JSON.stringify([{ resultData: { fields, data: rows } }]), { status })
  })
  const client = new DocnetClient({ baseUrl: 'https://docnet.invalid', user: 'integration', fetch })
  return { client, fetch }
}

function sentItem(fetch: ReturnType<typeof fakeDocnet>['fetch']) {
  const body = fetch.mock.calls[0]![1]!.body as string
  return JSON.parse(body)[0]
}

describe('listing appeals', () => {
  it('returns appeals with their fields, in server order', async () => {
    const { client } = fakeDocnet([row(2, '2026-12-20T10:00:01Z'), row(1, '2026-12-20T10:00:00Z')])

    const appeals = await client.listAppeals({ limit: 5, order: 'newestFirst' })

    expect(appeals.map((a) => a.id)).toEqual([2, 1])
    expect(appeals[0]).toMatchObject({
      regNumber: '2/26',
      regDate: new Date('2026-12-01T09:00:00Z'),
      state: 'ONCONSIDERATION',
      modifiedAt: new Date('2026-12-20T10:00:01Z'),
    })
  })

  it('asks newest first, by modification time then ID', async () => {
    const { client, fetch } = fakeDocnet([])
    await client.listAppeals({ limit: 5, order: 'newestFirst' })

    const item = sentItem(fetch)
    expect(item.orderList).toEqual({
      o1: { expression: '[mi_modifyDate]', order: 'desc' },
      o2: { expression: '[ID]', order: 'desc' },
    })
    expect(item.options).toEqual({ limit: 5 })
  })

  it('returns an unregistered appeal with empty registration fields', async () => {
    const { client } = fakeDocnet([row(1, '2026-12-20T10:00:00Z', { regNumber: null, regDate: null })])
    const [a] = await client.listAppeals({ limit: 1, order: 'newestFirst' })
    expect(a).toMatchObject({ regNumber: '', regDate: undefined })
  })

  it('keeps IDs above 2^32', async () => {
    const { client } = fakeDocnet([row(2 ** 40 + 1, '2026-12-20T10:00:00Z')])
    const [a] = await client.listAppeals({ limit: 1, order: 'newestFirst' })
    expect(a!.id).toBe(2 ** 40 + 1)
  })

  it('rejects an invalid query before sending it', async () => {
    const { client, fetch } = fakeDocnet([])
    const t = new Date('2026-12-20T10:00:00Z')
    await expect(client.listAppeals({ limit: 0, order: 'newestFirst' })).rejects.toThrow('limit')
    await expect(
      client.listAppeals({ limit: 1, order: 'oldestFirst', modifiedAt: t, modifiedAfter: t }),
    ).rejects.toThrow('cannot both')
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('listing appeals from a position', () => {
  it('lists appeals at exactly a time with an ID above a given one, oldest first', async () => {
    const { client, fetch } = fakeDocnet([])
    await client.listAppeals({
      limit: 5,
      order: 'oldestFirst',
      modifiedAt: new Date('2026-12-20T10:00:00Z'),
      afterId: 10,
    })

    const item = sentItem(fetch)
    expect(item.whereList).toEqual({
      w1: { expression: '[mi_modifyDate]', condition: 'equal', values: { w1: '2026-12-20T10:00:00Z' } },
      w2: { expression: '[ID]', condition: 'more', values: { w2: 10 } },
    })
    expect(item.orderList).toEqual({
      o1: { expression: '[mi_modifyDate]', order: 'asc' },
      o2: { expression: '[ID]', order: 'asc' },
    })
  })

  it('lists appeals modified after a time', async () => {
    const { client, fetch } = fakeDocnet([])
    await client.listAppeals({ limit: 5, order: 'oldestFirst', modifiedAfter: new Date('2026-12-20T10:00:00Z') })

    expect(sentItem(fetch).whereList).toEqual({
      w1: { expression: '[mi_modifyDate]', condition: 'more', values: { w1: '2026-12-20T10:00:00Z' } },
    })
  })
})

describe('reading through access-checked records', () => {
  it('selects from doc_appldoc', async () => {
    const { client, fetch } = fakeDocnet([])
    await client.listAppeals({ limit: 1, order: 'newestFirst' })
    expect(sentItem(fetch).entity).toBe('doc_appldoc')
  })
})

describe('no personal data read', () => {
  it('asks only for the ID, registration, state, modification time and document metadata', async () => {
    const { client, fetch } = fakeDocnet([])
    await client.listAppeals({ limit: 1, order: 'newestFirst' })
    expect(sentItem(fetch).fieldList).toEqual(fields)
  })
})

describe('errors passed through', () => {
  it('keeps access denied identifiable, with no appeals', async () => {
    const { client } = fakeDocnet([], 403, '{"success":false,"errMsg":"<<<Access deny>>>"}')
    await expect(client.listAppeals({ limit: 1, order: 'newestFirst' })).rejects.toBeInstanceOf(AccessDeniedError)
  })
})

describe('main document metadata', () => {
  it('carries the scan’s content type, size and MD5', async () => {
    const { client } = fakeDocnet([row(1, '2026-12-20T10:00:00Z')])
    const [a] = await client.listAppeals({ limit: 1, order: 'newestFirst' })
    expect(a!.file).toMatchObject({ contentType: 'application/pdf', size: scan.length })
    expect(a!.file!.md5).toMatch(/^[0-9a-f]{32}$/)
  })

  it('carries no metadata for an appeal without a document', async () => {
    const { client } = fakeDocnet([row(1, '2026-12-20T10:00:00Z', { document: null })])
    const [a] = await client.listAppeals({ limit: 1, order: 'newestFirst' })
    expect(a!.file).toBeUndefined()
  })
})

describe('downloading the main document', () => {
  it('downloads through doc_appldoc and matches the metadata', async () => {
    const { client, fetch } = fakeDocnet([row(42, '2026-12-20T10:00:00Z')])
    const [a] = await client.listAppeals({ limit: 1, order: 'newestFirst' })

    const content = new Uint8Array(await new Response(await client.appealDocument(42)).arrayBuffer())

    expect(() => verifyFile(content, a!.file!)).not.toThrow()
    const url = new URL(String(fetch.mock.calls[1]![0]))
    expect(Object.fromEntries(url.searchParams)).toEqual({ entity: 'doc_appldoc', attribute: 'document', ID: '42' })
  })

  it('throws not found for a missing file', async () => {
    const { client } = fakeDocnet([], 404, 'Not Found')
    await expect(client.appealDocument(1)).rejects.toBeInstanceOf(NotFoundError)
  })
})
