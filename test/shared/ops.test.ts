import { describe, expect, it } from 'vitest'
import { alignedStart, bucketCf, bucketRows, detectAnomalies, normalizeRoute } from '../../src/shared/ops'
import type { OpsPoint } from '../../src/shared/ops'

const point = (t: number, patch: Partial<OpsPoint> = {}): OpsPoint => ({ t, requests: 0, serverErrors: 0, clientErrors: 0, authFailures: 0, limited: 0, avgMs: 0, ...patch })

describe('bucketRows', () => {
  it('fills empty buckets and merges rows into steps', () => {
    const rows = [
      { t: 0, requests: 2, serverErrors: 0, clientErrors: 1, authFailures: 0, limited: 0, totalMs: 20 },
      { t: 300, requests: 2, serverErrors: 1, clientErrors: 0, authFailures: 1, limited: 1, totalMs: 40 },
      { t: 2000, requests: 5, serverErrors: 0, clientErrors: 0, authFailures: 0, limited: 0, totalMs: 50 },
      { t: 99999, requests: 9, serverErrors: 0, clientErrors: 0, authFailures: 0, limited: 0, totalMs: 9 },
    ]
    const out = bucketRows(rows, 0, 3600, 1800)
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ t: 0, requests: 4, serverErrors: 1, clientErrors: 1, authFailures: 1, limited: 1, avgMs: 15 })
    expect(out[1]).toMatchObject({ t: 1800, requests: 5, avgMs: 10 })
    expect(bucketRows([], 0, 0, 60)).toHaveLength(1)
  })
})

describe('bucketCf', () => {
  it('weighs medians by requests and keeps the worst tail', () => {
    const out = bucketCf(
      [
        { t: 0, requests: 1, errors: 0, cpuP50: 2, cpuP99: 4, wallP50: 100, wallP99: 200 },
        { t: 10, requests: 3, errors: 1, cpuP50: 6, cpuP99: 3, wallP50: 300, wallP99: 150 },
        { t: 5000, requests: 1, errors: 0, cpuP50: 1, cpuP99: 1, wallP50: 1, wallP99: 1 },
      ],
      0,
      3600,
      1800,
    )
    expect(out[0]).toMatchObject({ requests: 4, errors: 1, cpuP50: 5, cpuP99: 4, wallP50: 250, wallP99: 200 })
    expect(out[1]!.requests).toBe(0)
  })
})

describe('alignedStart', () => {
  it('aligns the window to the step', () => {
    expect(alignedStart(10000, 3600, 1800)).toBe(5400)
  })
})

describe('detectAnomalies', () => {
  it('is quiet when everything is fine', () => {
    expect(detectAnomalies([point(0, { requests: 3 }), point(60, { requests: 4 })])).toEqual([])
  })

  it('flags server errors, rate limiting and auth failures with severity', () => {
    const list = detectAnomalies([point(0, { requests: 10, serverErrors: 1 }), point(60, { requests: 90, limited: 2, authFailures: 12 })])
    expect(list.map((item) => item.id)).toEqual(['server-errors', 'rate-limited', 'auth-failures'])
    expect(list[0]!.severity).toBe('warning')
    const heavy = detectAnomalies([point(0, { requests: 10, serverErrors: 5 })])
    expect(heavy[0]!.severity).toBe('danger')
    expect(heavy[0]!.title).toBe('5 erros do servidor (5xx)')
    expect(detectAnomalies([point(0, { requests: 10, serverErrors: 1 })])[0]!.title).toBe('1 erro do servidor (5xx)')
  })

  it('flags a traffic spike and a latency regression', () => {
    const base = [1, 2, 3].map((i) => point(i, { requests: 5, avgMs: 20 }))
    const spike = detectAnomalies([...base, point(9, { requests: 60, avgMs: 20 })])
    expect(spike.find((item) => item.id === 'spike')?.title).toBe('Pico de 60 requisições')
    const slow = detectAnomalies(Array.from({ length: 9 }, (_, i) => point(i, { requests: 5, avgMs: i < 6 ? 50 : 400 })))
    expect(slow.map((item) => item.id)).toContain('latency')
  })

  it('reports cloudflare errors', () => {
    expect(detectAnomalies([point(0)], 2)[0]!.id).toBe('cf-errors')
    expect(detectAnomalies([point(0)], 1)[0]!.title).toContain('1 invocação')
  })
})

describe('normalizeRoute', () => {
  it('collapses ids', () => {
    expect(normalizeRoute('/api/groups/praia/entries/3f2a9c1e-1111-4222-8333-abcdefabcdef/receipt')).toBe('/api/groups/:gid/entries/:id/receipt')
    expect(normalizeRoute('/api/groups/abc/state')).toBe('/api/groups/:gid/state')
    expect(normalizeRoute('/api/invites/deadbeefcafe1234/join')).toBe('/api/invites/:token/join')
    expect(normalizeRoute('/api/groups/g1/members/xyz')).toBe('/api/groups/:gid/members/:id')
    expect(normalizeRoute('/api/auth/me')).toBe('/api/auth/me')
    expect(normalizeRoute('/api/groups')).toBe('/api/groups')
  })
})
