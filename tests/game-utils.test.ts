import { describe, it, expect } from 'vitest'
import { calculatePoints, generatePin } from '@/lib/game-utils'

describe('calculatePoints', () => {
  it('gives 1000 for an instant correct answer', () => {
    expect(calculatePoints(true, 0, 20)).toBe(1000)
  })
  it('gives 750 at the halfway mark', () => {
    expect(calculatePoints(true, 10_000, 20)).toBe(750)
  })
  it('never drops below 500 for a correct answer, even at or past the limit', () => {
    expect(calculatePoints(true, 20_000, 20)).toBe(500)
    expect(calculatePoints(true, 99_000, 20)).toBe(500)
  })
  it('gives 0 for a wrong answer however fast', () => {
    expect(calculatePoints(false, 0, 20)).toBe(0)
  })
  it('gives 0 when the time limit is invalid', () => {
    expect(calculatePoints(true, 0, 0)).toBe(0)
  })
  it('rewards faster answers more', () => {
    expect(calculatePoints(true, 2_000, 20)).toBeGreaterThan(calculatePoints(true, 8_000, 20))
  })
})

describe('generatePin', () => {
  it('always returns a 6-digit PIN that does not start with 0', () => {
    for (let i = 0; i < 2000; i++) {
      expect(generatePin()).toMatch(/^[1-9]\d{5}$/)
    }
  })
  it('is not the same every time', () => {
    const pins = new Set(Array.from({ length: 50 }, generatePin))
    expect(pins.size).toBeGreaterThan(40)
  })
})
