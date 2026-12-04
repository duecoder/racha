import { describe, expect, it } from 'vitest'
import { LIMITS } from '../../src/shared/contract'

describe('contract', () => {
  it('exposes limits', () => {
    expect(LIMITS.maxMembers).toBe(30)
  })
})
