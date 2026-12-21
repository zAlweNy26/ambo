import { describe, expect, it } from 'vitest'
import { earnedSince, hasPrize, PRIZES } from '#shared/utils/claim'

// The implementation before the Set-based fast path, kept as the reference
function referenceEarnedSince(card: number[], drawn: number[], prize: Parameters<typeof earnedSince>[2]) {
  for (let k = 0; k <= drawn.length; k++)
    if (hasPrize(card, drawn.slice(0, k), prize)) return k
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled<T>(items: T[], rand: () => number) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
  }
  return copy
}

function randomCard(rand: () => number) {
  const numbers = shuffled(
    Array.from({ length: 90 }, (_, i) => i + 1),
    rand,
  ).slice(0, 15)
  const card = Array.from<number>({ length: 27 }).fill(0)
  for (let row = 0; row < 3; row++) {
    const columns = shuffled(
      [0, 1, 2, 3, 4, 5, 6, 7, 8],
      rand,
    ).slice(0, 5).sort((a, b) => a - b)
    columns.forEach((column, i) => {
      card[row * 9 + column] = numbers[row * 5 + i]!
    })
  }
  return card
}

describe('earnedSince', () => {
  it('matches the reference on seeded random cartelle and draws', () => {
    const rand = mulberry32(20261221)
    const all = Array.from({ length: 90 }, (_, i) => i + 1)
    for (let sample = 0; sample < 40; sample++) {
      const card = randomCard(rand)
      const order = shuffled(all, rand)
      for (const length of [0, 1, 2, 5, 10, 20, 40, 70, 90]) {
        const drawn = order.slice(0, length)
        for (const prize of PRIZES) {
          expect(
            earnedSince(card, drawn, prize),
            `sample ${sample}, length ${length}, prize ${prize}`,
          ).toBe(referenceEarnedSince(card, drawn, prize))
        }
      }
    }
  })

  it('finds the exact draw each row completes', () => {
    const card = [
      4, 0, 21, 0, 43, 0, 62, 0, 85,
      0, 13, 0, 37, 48, 0, 66, 0, 88,
      9, 0, 28, 0, 0, 58, 0, 74, 90,
    ]
    const drawn = [
      7,
      21,
      13,
      43,
      9,
      66,
      28,
      48,
      58,
      4,
      62,
      85,
      37,
      74,
      88,
      90,
    ]
    for (const prize of PRIZES)
      expect(earnedSince(card, drawn, prize)).toBe(referenceEarnedSince(card, drawn, prize))
    expect(earnedSince(card, [21, 43, 7], 'ambo')).toBe(2)
    expect(earnedSince(card, [7, 21, 43], 'ambo')).toBe(3)
    expect(earnedSince(card, [21, 43, 7], 'terna')).toBeUndefined()
  })
})
