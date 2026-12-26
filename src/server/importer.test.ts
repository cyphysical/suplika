import { describe, expect, it } from 'vitest'
import type { Appeal, AppealQuery } from '../docnet/index.js'
import { errorMessage } from './errors.js'
import { Importer, walkAppeals, type ImportStore, type Source } from './importer.js'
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

  async requestsOf(): Promise<[]> {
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

  async appealDocnetIds(ids: string[]): Promise<number[]> {
    return [...this.appeals.values()].filter((a) => ids.includes(a.id)).map((a) => a.docnetId)
  }

  appeals = new Map<number, StoredAppeal>()
  saves = 0

  async appealsImportedBefore(ids: string[]): Promise<string[]> {
    return ids
  }

  reached: Date | undefined

  async newAppealsReached(): Promise<Date | undefined> {
    return this.reached
  }

  async setNewAppealsReached(reached: Date): Promise<void> {
    this.reached = reached
  }

  async appealsByDocnetIds(ids: number[]): Promise<StoredAppeal[]> {
    return ids.flatMap((id) => this.appeals.get(id) ?? [])
  }

  async saveAppeals(appeals: AppealRecord[]): Promise<void> {
    this.saves++
    for (const a of appeals) {
      const { resolutions, requests, ...fields } = a
      void resolutions
      void requests
      this.appeals.set(a.docnetId, { ...fields, id: this.appeals.get(a.docnetId)?.id ?? `uuid-${a.docnetId}` })
    }
  }
}

function importer(src: Source, st: ImportStore) {
  return new Importer(src, st, { pageSize: 100, log: () => {}, now: () => now })
}

describe('new appeals', () => {
  it('first fetch: stores the appeals modified in the last 30 days', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(31 * day)), docnetAppeal(2, ago(29 * day)), docnetAppeal(3, ago(day))]
    const st = new FakeStore()

    const result = await importer(src, st).importNew()

    expect(result).toEqual({ imported: 2, since: ago(30 * day).toISOString() })
    expect([...st.appeals.keys()].sort()).toEqual([2, 3])
  })

  it('later fetches: start 10 minutes before where the last reached and leave stored ones as they are', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(day))]
    const st = new FakeStore()
    const imp = importer(src, st)
    await imp.importNew()

    // Changed in DocNet since, and a new one committed late with an earlier time.
    src.appeals = [docnetAppeal(1, ago(day / 2), { state: 'ONEXECUTION' }), docnetAppeal(2, ago(day + 5 * 60 * 1000))]
    const result = await imp.importNew()

    expect(result).toEqual({ imported: 1, since: ago(day + 10 * 60 * 1000).toISOString() })
    expect(st.appeals.get(1)!.state).toBe('ONCONSIDERATION')
    expect(st.appeals.has(2)).toBe(true)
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

    await Promise.all([imp.importNew(), imp.refresh(['uuid-1']), imp.importNew()])

    expect(most).toBe(1)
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

describe('error messages', () => {
  it('include the causes', () => {
    const err = new TypeError('fetch failed', { cause: new Error('Connect Timeout Error') })
    expect(errorMessage(err)).toBe('fetch failed: Connect Timeout Error')
  })
})
