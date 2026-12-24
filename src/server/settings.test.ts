import { describe, expect, it } from 'vitest'
import { isLoopback, readSettings } from './settings.js'

const env = {
  DOCNET_BASE_URL: 'https://docnet.invalid:8443',
  DOCNET_USER: 'integration',
  SUPLIKA_DATABASE_URL: 'postgres://localhost/suplika',
  SUPLIKA_ADDR: '127.0.0.1:8080',
  SUPLIKA_SYNC_PAGE_SIZE: '100',
}

describe('settings', () => {
  it('reads the settings, with a month of look-back and 5 minutes of overlap by default', () => {
    expect(readSettings(env)).toMatchObject({
      host: '127.0.0.1',
      port: 8080,
      syncPageSize: 100,
      syncLookbackDays: 30,
      syncOverlapSeconds: 300,
      docnetInsecure: false,
    })
  })

  it('takes a configured look-back', () => {
    expect(readSettings({ ...env, SUPLIKA_SYNC_LOOKBACK_DAYS: '7' }).syncLookbackDays).toBe(7)
  })

  it('names every missing setting at once', () => {
    expect(() => readSettings({})).toThrow(
      /DOCNET_BASE_URL is not set.*DOCNET_USER is not set.*SUPLIKA_DATABASE_URL is not set.*SUPLIKA_ADDR is not set.*SUPLIKA_SYNC_PAGE_SIZE is not set/,
    )
  })

  it('rejects an invalid address and number', () => {
    expect(() => readSettings({ ...env, SUPLIKA_ADDR: '8080', SUPLIKA_SYNC_LOOKBACK_DAYS: 'a month' })).toThrow(
      /SUPLIKA_SYNC_LOOKBACK_DAYS.*SUPLIKA_ADDR/,
    )
  })

  it.each([
    ['127.0.0.1', true],
    ['localhost', true],
    ['::1', true],
    ['0.0.0.0', false],
    ['192.168.1.5', false],
  ])('tells whether %s is loopback', (host, want) => {
    expect(isLoopback(host)).toBe(want)
  })
})
