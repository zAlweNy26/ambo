import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cellLabel, drawAnnouncement } from '~/utils/a11y'

const locales = [
  'en-GB',
  'it-IT',
  'es-ES',
  'fr-FR',
  'de-DE',
]

function load(locale: string) {
  return JSON.parse(readFileSync(new URL(`../i18n/locales/${locale}.json`, import.meta.url), 'utf8'))
}

function flatten(value: unknown, prefix = ''): Record<string, string> {
  if (typeof value === 'string') return { [prefix]: value }
  if (!value || typeof value !== 'object') return {}
  const result: Record<string, string> = {}
  for (const [key, child] of Object.entries(value)) {
    Object.assign(
      result,
      flatten(
        child,
        prefix
          ? `${prefix}.${key}`
          : key,
      ),
    )
  }
  return result
}

function makeT(messages: Record<string, string>) {
  return (key: string, params?: Record<string, string | number>) => {
    const template = messages[key]
    if (template === undefined) throw new Error(`missing key ${key}`)
    return template.replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name] ?? `{${name}}`))
  }
}

describe('accessibility text', () => {
  it('labels filled and empty cartella cells', () => {
    const t = makeT(flatten(load('en-GB')))
    expect(cellLabel(42, t)).toBe('42')
    expect(cellLabel(0, t)).toBe('Empty cell')
  })

  it('announces the drawn number', () => {
    const t = makeT(flatten(load('en-GB')))
    expect(drawAnnouncement(42, t)).toBe('Number 42 drawn')
  })

  it('keeps every locale in key parity', () => {
    const reference = Object.keys(flatten(load('en-GB'))).sort()
    for (const locale of locales) {
      const messages = flatten(load(locale))
      expect(Object.keys(messages).sort(), locale).toEqual(reference)
      for (const [key, value] of Object.entries(messages))
        expect(value.trim(), `${locale} ${key}`).not.toBe('')
    }
  })
})
