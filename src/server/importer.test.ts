import { describe, expect, it } from 'vitest'
import type { Appeal, AppealQuery } from '../docnet/index.js'
import { errorMessage } from './errors.js'
import { Importer, staleListing, walkAppeals, type ImportStore, type Source } from './importer.js'
import type { AppealRecord, StoredAppeal } from './store.js'

const now = new Date('2026-12-24T12:00:00Z')
const day = 24 * 60 * 60 * 1000
const ago = (ms: number) => new Date(now.getTime() - ms)

function docnetAppeal(id: number, modifiedAt: Date, extra: Partial<Appeal> = {}): Appeal {
  return {
    id,
    regNumber: `${id}/26`,
    regDate: new Date('2026-12-01T09:00:00Z'),
    state: 'ONCONSIDERATION',
    modifiedAt,
    appealType: 'Лист',
    executor: undefined,
    executionTerm: undefined,
    citizenId: undefined,
    executorId: undefined,
    file: {
      origName: 'x.pdf',
      contentType: 'application/pdf',
      size: 3,
      md5: `${id}`.padStart(32, '0'),
      revision: 1,
      store: '',
      relPath: '',
      fName: '',
      v: 1,
    },
    ...extra,
  }
}

/** A DocNet stand-in that filters and orders its appeals as DocNet does. */
class FakeSource implements Source {
  async citizensByIds(): Promise<[]> {
    return []
  }

  async executorsByIds(): Promise<[]> {
    return []
  }

  async appealsByIds(ids: number[]): Promise<Appeal[]> {
    return this.appeals.filter((a) => ids.includes(a.id))
  }

  async resolutionsOf(): Promise<[]> {
    return []
  }

  appeals: Appeal[] = []
  queries: AppealQuery[] = []

  async listAppeals(q: AppealQuery): Promise<Appeal[]> {
    this.queries.push(q)
    const t = (a: Appeal) => a.modifiedAt.getTime()
    return this.appeals
      .filter((a) => q.modifiedAt === undefined || t(a) === q.modifiedAt.getTime())
      .filter((a) => q.modifiedAfter === undefined || t(a) > q.modifiedAfter.getTime())
      .filter((a) => q.afterId === undefined || a.id > q.afterId)
      .sort((a, b) => t(a) - t(b) || a.id - b.id)
      .slice(0, q.limit)
  }
}

/** The store's behaviour, in memory. */
class FakeStore implements ImportStore {
  async saveCitizens(): Promise<void> {}

  async saveExecutors(): Promise<void> {}

  async executorDocnetId(): Promise<undefined> {
    return undefined
  }

  async appealDocnetIds(ids: string[]): Promise<number[]> {
    return [...this.appeals.values()].filter((a) => ids.includes(a.id)).map((a) => a.docnetId)
  }

  appeals = new Map<number, StoredAppeal>()
  saves = 0

  async appealsByDocnetIds(ids: number[]): Promise<StoredAppeal[]> {
    return ids.flatMap((id) => this.appeals.get(id) ?? [])
  }

  async saveAppeals(appeals: AppealRecord[]): Promise<void> {
    this.saves++
    for (const a of appeals) {
      const { resolutions, ...fields } = a
      void resolutions
      this.appeals.set(a.docnetId, { ...fields, id: this.appeals.get(a.docnetId)?.id ?? `uuid-${a.docnetId}` })
    }
  }
}

function importer(src: Source, st: ImportStore) {
  return new Importer(src, st, { pageSize: 100, log: () => {}, now: () => now })
}

describe('appeals listed for import', () => {
  it('one week: lists the appeals modified in the last week, newest first, and stores nothing', async () => {
    const src = new FakeSource()
    src.appeals = [
      docnetAppeal(1, ago(10 * day)),
      docnetAppeal(2, ago(3 * day)),
      docnetAppeal(3, ago(1 * day)),
      docnetAppeal(4, ago(8 * day)),
      docnetAppeal(5, ago(6 * day)),
    ]
    const st = new FakeStore()

    const listed = await importer(src, st).list('7d')

    expect(listed.map((a) => a.docnetId)).toEqual([3, 2, 5])
    expect(listed[0]).toMatchObject({ regNumber: '3/26', state: 'ONCONSIDERATION', hasDocument: true, status: 'new' })
    expect(listed[0]!.modifiedAt).toBe(ago(day).toISOString())
    expect(st.saves).toBe(0)
  })

  it.each([
    ['1d', 1],
    ['30d', 30],
    ['90d', 90],
    ['365d', 365],
  ] as const)('%s reaches %i days back', async (period, days) => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(days * day - 1000)), docnetAppeal(2, ago(days * day + 1000))]

    expect((await importer(src, new FakeStore()).list(period)).map((a) => a.docnetId)).toEqual([1])
  })

  it('unknown period: fails without asking DocNet', async () => {
    const src = new FakeSource()

    await expect(importer(src, new FakeStore()).list('2d' as '1d')).rejects.toThrow('Невідомий період')
    expect(src.queries).toEqual([])
  })

  it('an unregistered appeal and one without a document', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(day), { regNumber: '', regDate: undefined, file: undefined })]

    expect((await importer(src, new FakeStore()).list('7d'))[0]).toMatchObject({
      regNumber: null,
      regDate: null,
      hasDocument: false,
    })
  })
})

describe('appeals sharing a modification time', () => {
  it('lists all 250 sharing one time once each with pages of 100, with the appeals modified later', async () => {
    const src = new FakeSource()
    const t = ago(day)
    src.appeals = Array.from({ length: 250 }, (_, i) => docnetAppeal(i + 1, t))
    src.appeals.push(docnetAppeal(1000, ago(day / 2)))

    const all = await walkAppeals(src, ago(2 * day), 100)

    expect(all).toHaveLength(251)
    expect(new Set(all.map((a) => a.id)).size).toBe(251)
    expect(src.queries.length).toBeLessThan(10)
  })

  it('walks pages of appeals one second apart', async () => {
    const src = new FakeSource()
    src.appeals = Array.from({ length: 250 }, (_, i) => docnetAppeal(i + 1, new Date(ago(day).getTime() + i * 1000)))

    const all = await walkAppeals(src, ago(2 * day), 100)

    expect(all.map((a) => a.id)).toEqual(src.appeals.map((a) => a.id))
  })
})

describe('import status of listed appeals', () => {
  it('marks stored appeals imported, and changed when DocNet differs', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(3 * day)), docnetAppeal(2, ago(2 * day)), docnetAppeal(3, ago(1 * day))]
    const st = new FakeStore()
    const imp = importer(src, st)
    await imp.list('7d')
    await imp.importSelected([1, 2])

    // State changed in DocNet, with the modification time unchanged.
    src.appeals[1] = docnetAppeal(2, ago(2 * day), { state: 'ONEXECUTION' })
    const listed = await imp.list('7d')

    expect(Object.fromEntries(listed.map((a) => [a.docnetId, a.status]))).toEqual({
      1: 'imported',
      2: 'changed',
      3: 'new',
    })
    expect(listed.find((a) => a.docnetId === 1)!.appealId).toBe('uuid-1')
    expect(listed.find((a) => a.docnetId === 3)!.appealId).toBeUndefined()
  })

  it.each<[string, Partial<Appeal>]>([
    ['registration', { regNumber: '9/26' }],
    ['registration date', { regDate: undefined }],
    ['modification time', { modifiedAt: ago(1000) }],
    ['document', { file: undefined }],
  ])('a different %s is a change', async (_, extra) => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(day))]
    const imp = importer(src, new FakeStore())
    await imp.list('7d')
    await imp.importSelected([1])

    src.appeals = [docnetAppeal(1, ago(day), extra)]

    expect((await imp.list('7d'))[0]!.status).toBe('changed')
  })
})

describe('selected appeals imported', () => {
  it('two of three: stores those two in one save, and the third stays new', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(3 * day)), docnetAppeal(2, ago(2 * day)), docnetAppeal(3, ago(1 * day))]
    const st = new FakeStore()
    const imp = importer(src, st)
    await imp.list('7d')

    const result = await imp.importSelected([1, 3])

    expect(result.imported).toBe(2)
    expect(st.saves).toBe(1)
    expect([...st.appeals.keys()].sort()).toEqual([1, 3])
    expect(st.appeals.get(1)!.file).toEqual({
      contentType: 'application/pdf',
      size: 3,
      md5: '1'.padStart(32, '0'),
      revision: 1,
    })
    expect(Object.fromEntries(result.appeals.map((a) => [a.docnetId, a.status]))).toEqual({
      1: 'imported',
      2: 'new',
      3: 'imported',
    })
  })

  it('changed appeal updated: gets the current fields and keeps its ID', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(day))]
    const st = new FakeStore()
    const imp = importer(src, st)
    await imp.list('7d')
    await imp.importSelected([1])
    st.appeals.set(1, { ...st.appeals.get(1)!, id: 'kept-id' })

    src.appeals = [docnetAppeal(1, ago(day / 2), { state: 'ONEXECUTION' })]
    await imp.list('7d')
    const result = await imp.importSelected([1])

    expect(st.appeals.get(1)).toMatchObject({ id: 'kept-id', state: 'ONEXECUTION', modifiedAt: ago(day / 2) })
    expect(result.appeals[0]).toMatchObject({ status: 'imported', appealId: 'kept-id' })
  })

  it('stale selection: an ID not in the latest listing fails and stores nothing', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(day))]
    const st = new FakeStore()
    const imp = importer(src, st)
    await imp.list('7d')

    await expect(imp.importSelected([1, 2])).rejects.toThrow(staleListing)
    expect(st.saves).toBe(0)

    // A server that restarted has no listing at all.
    await expect(importer(src, st).importSelected([1])).rejects.toThrow(staleListing)
  })

  it('runs one import at a time', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(day)), docnetAppeal(2, ago(day / 2))]
    let active = 0
    let most = 0
    const st = new FakeStore()
    const save = st.saveAppeals.bind(st)
    st.saveAppeals = async (a) => {
      most = Math.max(most, ++active)
      await new Promise((r) => setTimeout(r, 10))
      await save(a)
      active--
    }
    const imp = importer(src, st)
    await imp.list('7d')

    await Promise.all([imp.importSelected([1]), imp.importSelected([2]), imp.importSelected([1, 2])])

    expect(most).toBe(1)
  })
})

describe('error messages', () => {
  it('include the causes', () => {
    const err = new TypeError('fetch failed', { cause: new Error('Connect Timeout Error') })
    expect(errorMessage(err)).toBe('fetch failed: Connect Timeout Error')
  })
})
