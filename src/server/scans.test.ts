import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { IntegrityError, NotFoundError } from '../docnet/index.js'
import { Scans, type ScanRequest, type ScanSource, type ScanStore } from './scans.js'
import type { FileInfo } from './store.js'

const pdf = Buffer.from('%PDF scan')
const info: FileInfo = {
  contentType: 'application/pdf',
  size: pdf.length,
  md5: createHash('md5').update(pdf).digest('hex'),
  revision: 1,
}
const request: ScanRequest = { appealId: 'uuid-1', docnetId: 1, file: info }

class FakeSource implements ScanSource {
  downloads = 0
  content = pdf
  missing = false
  /** Resolves a download that waits, when set. */
  gate: Promise<void> | undefined

  async appealDocument(): Promise<ReadableStream<Uint8Array>> {
    this.downloads++
    await this.gate
    if (this.missing) throw new NotFoundError(404, 'Not Found')
    return new Response(this.content).body!
  }
}

class FakeStore implements ScanStore {
  files = new Map<string, { contentType: string; content: Buffer }>()

  async file(md5: string) {
    return this.files.get(md5)
  }

  async storeFile(i: FileInfo, content: Buffer) {
    if (!this.files.has(i.md5)) this.files.set(i.md5, { contentType: i.contentType, content })
  }
}

function setup() {
  const src = new FakeSource()
  const st = new FakeStore()
  const log: string[] = []
  return { src, st, log, scans: new Scans(src, st, (m) => log.push(m)) }
}

describe('scan downloaded on request', () => {
  it('first request: downloads, stores under the MD5 and returns it', async () => {
    const { src, st, scans } = setup()

    const scan = await scans.scan(request)

    expect(scan).toEqual({ contentType: 'application/pdf', content: pdf })
    expect(st.files.has(info.md5)).toBe(true)
    expect(src.downloads).toBe(1)
  })

  it('later request: served from the store without asking DocNet', async () => {
    const { src, scans } = setup()
    await scans.scan(request)

    await scans.scan(request)

    expect(src.downloads).toBe(1)
  })

  it('missing in DocNet: fails, stores nothing, logs the appeal, and the next request tries again', async () => {
    const { src, st, log, scans } = setup()
    src.missing = true

    await expect(scans.scan(request)).rejects.toBeInstanceOf(NotFoundError)
    expect(st.files.size).toBe(0)
    expect(log.join()).toContain('uuid-1')

    src.missing = false
    await scans.scan(request)
    expect(src.downloads).toBe(2)
  })

  it('content does not match: fails and stores nothing', async () => {
    const { src, st, scans } = setup()
    src.content = Buffer.from('%PDF other')

    await expect(scans.scan(request)).rejects.toBeInstanceOf(IntegrityError)
    expect(st.files.size).toBe(0)
  })

  it('two requests at once: DocNet is asked once, and both get the scan', async () => {
    const { src, scans } = setup()
    let open!: () => void
    src.gate = new Promise((r) => (open = r))

    const both = Promise.all([scans.scan(request), scans.scan(request)])
    open()

    expect((await both).map((s) => s.content.equals(pdf))).toEqual([true, true])
    expect(src.downloads).toBe(1)
  })
})
