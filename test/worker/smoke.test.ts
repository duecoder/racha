import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'

describe('worker', () => {
  it('responds 501 on api', async () => {
    const res = await SELF.fetch('https://racha.test/api/state')
    expect(res.status).toBe(501)
  })
})
