import type { Conn } from './conn.js'
import { errorFromResponse, UnityBaseError } from './errors.js'

/** A UBQL condition name, as used in a whereList item. Conditions on one query are combined with AND. */
export type Condition =
  | 'equal'
  | 'notEqual'
  | 'more'
  | 'moreEqual'
  | 'less'
  | 'lessEqual'
  | 'like'
  | 'in'
  | 'isNull'
  | 'notIsNull'

/**
 * One result row, keyed by attribute name as the server named it in the response. Values are as decoded by
 * `JSON.parse`; DocNet's IDs stay below 2^53, so numbers keep their precision.
 */
export type Row = Record<string, unknown>

interface Where {
  attr: string
  cond: Condition
  value: unknown
}

interface Order {
  attr: string
  desc: boolean
}

interface State {
  attrs: readonly string[]
  where: readonly Where[]
  order: readonly Order[]
  limit?: number
  start?: number
}

/**
 * Builds a select on one entity, in the style of ClientRepository from @unitybase/ub-pub.
 *
 * Every method returns a new Repository and leaves the one it was called on unchanged, so a base query can be shared
 * and extended in several directions. Builder methods never fail; problems are reported by toUbql and select.
 */
export class Repository {
  readonly #conn: Conn | undefined
  readonly #entity: string
  readonly #state: State

  constructor(conn: Conn | undefined, entity: string, state: State = { attrs: [], where: [], order: [] }) {
    this.#conn = conn
    this.#entity = entity
    this.#state = state
  }

  #with(change: Partial<State>): Repository {
    return new Repository(this.#conn, this.#entity, { ...this.#state, ...change })
  }

  /** Adds attributes to select. Attributes can follow references with dots, such as "docKindID.code". */
  attrs(...attrs: string[]): Repository {
    return this.#with({ attrs: [...this.#state.attrs, ...attrs] })
  }

  /** Adds the condition "attr cond value". A Date value is sent as an RFC 3339 time in UTC, to the second. */
  where(attr: string, cond: Condition, value: unknown): Repository {
    return this.#with({ where: [...this.#state.where, { attr, cond, value }] })
  }

  /** Adds ascending order by attr. */
  orderBy(attr: string): Repository {
    return this.#with({ order: [...this.#state.order, { attr, desc: false }] })
  }

  /** Adds descending order by attr. */
  orderByDesc(attr: string): Repository {
    return this.#with({ order: [...this.#state.order, { attr, desc: true }] })
  }

  /** Sets the maximum number of rows to return. */
  limit(n: number): Repository {
    return this.#with({ limit: n })
  }

  /** Sets how many rows to skip. */
  start(n: number): Repository {
    return this.#with({ start: n })
  }

  /** Returns the JSON of the query item that select sends, without sending it. */
  toUbql(): string {
    if (this.#entity === '') {
      throw new Error('unitybase: repository has no entity')
    }

    const { attrs, where, order, limit, start } = this.#state
    if (attrs.length === 0) {
      throw new Error(`unitybase: select on ${this.#entity} has no attributes`)
    }

    // Object keys keep their insertion order in JSON.stringify; UnityBase applies orderList items in that order.
    const item: Record<string, unknown> = { entity: this.#entity, method: 'select', fieldList: attrs }
    if (where.length > 0) {
      item.whereList = Object.fromEntries(
        where.map((w, i) => {
          const key = `w${i + 1}`
          return [key, { expression: `[${w.attr}]`, condition: w.cond, values: { [key]: ubqlValue(w.value) } }]
        }),
      )
    }

    if (order.length > 0) {
      item.orderList = Object.fromEntries(
        order.map((o, i) => [`o${i + 1}`, { expression: `[${o.attr}]`, order: o.desc ? 'desc' : 'asc' }]),
      )
    }

    if (limit !== undefined || start !== undefined) {
      item.options = { limit, start }
    }

    return JSON.stringify(item)
  }

  /**
   * Sends the query to POST /ubql and returns its rows in the order the server sent them.
   *
   * A refusal for lack of rights throws an AccessDeniedError; other server failures throw a UnityBaseError.
   * Transport errors and aborts are thrown as fetch throws them.
   */
  async select(signal?: AbortSignal): Promise<Row[]> {
    const conn = this.#conn
    if (conn === undefined) {
      throw new Error('unitybase: repository has no connection; create it with Conn.repository')
    }

    const body = `[${this.toUbql()}]`
    const resp = await conn.fetch(`${conn.baseUrl}/ubql`, {
      method: 'POST',
      headers: { Authorization: conn.authorization, 'Content-Type': 'application/json' },
      body,
      signal,
    })
    const text = await resp.text()
    if (!resp.ok) {
      throw errorFromResponse(resp.status, text)
    }

    return decodeRows(resp.status, text)
  }
}

function ubqlValue(value: unknown): unknown {
  return value instanceof Date ? value.toISOString().replace(/\.\d{3}Z$/, 'Z') : value
}

interface UbqlResult {
  resultData?: { fields?: unknown; data?: unknown }
}

/** Reads a successful UBQL response holding one result. Any unexpected body becomes a UnityBaseError. */
function decodeRows(status: number, text: string): Row[] {
  if (!text.trim().startsWith('[')) {
    throw errorFromResponse(status, text)
  }

  let results: unknown
  try {
    results = JSON.parse(text)
  } catch (err) {
    throw new UnityBaseError(status, `decoding response: ${(err as Error).message}`, { cause: err })
  }

  if (!Array.isArray(results) || results.length !== 1) {
    const n = Array.isArray(results) ? results.length : 0
    throw new UnityBaseError(status, `expected 1 result, got ${n}`)
  }

  const { fields, data } = (results[0] as UbqlResult).resultData ?? {}
  if (!Array.isArray(fields) || !Array.isArray(data)) {
    throw new UnityBaseError(status, 'result has no resultData.fields and resultData.data')
  }

  return data.map((values: unknown, i) => {
    if (!Array.isArray(values) || values.length !== fields.length) {
      const n = Array.isArray(values) ? values.length : 0
      throw new UnityBaseError(status, `row ${i} has ${n} values for ${fields.length} fields`)
    }

    return Object.fromEntries(fields.map((f, j) => [String(f), values[j]]))
  })
}
