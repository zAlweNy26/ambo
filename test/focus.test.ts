import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../app/assets/main.css', import.meta.url), 'utf8')

function luminance(hex: string) {
  const channels = hex.replace('#', '').match(/../g)!.map((c) => {
    const v = Number.parseInt(c, 16) / 255
    return v <= 0.04045
      ? v / 12.92
      : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
}

function contrast(a: string, b: string) {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

describe('card bar focus', () => {
  it('keeps the focus ring visible on the red bar', () => {
    const rule = css.match(/\.card-bar\s*:focus-visible\s*\{([^}]*)\}/)
    expect(rule).not.toBeNull()
    const color = rule![1]!.match(/outline-color:\s*(#[0-9a-f]{3,6}|white)/i)?.[1]
    expect(color).toBeDefined()
    const hex = color!.toLowerCase() === 'white'
      ? '#ffffff'
      : color!
    expect(contrast(hex, '#c41e2a')).toBeGreaterThanOrEqual(3)
  })
})
