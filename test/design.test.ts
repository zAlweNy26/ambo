import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const appDir = fileURLToPath(new URL('../app', import.meta.url))
const forbidden = [
  'shadow-[',
  'font-extrabold',
  'font-bold',
  'uppercase',
  'text-2xs',
  'rounded-xl',
  'rounded-md',
  'text-warning',
]
// Files or file:line entries allowed to keep a forbidden class, with the reason
const exceptions: string[] = []

function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return vueFiles(path)
    return path.endsWith('.vue')
      ? [path]
      : []
  })
}

describe('design tokens', () => {
  it('does not use off-system styles in Vue components', () => {
    const hits: string[] = []
    for (const file of vueFiles(appDir)) {
      const rel = relative(appDir, file)
      const lines = readFileSync(file, 'utf8').split('\n')
      lines.forEach((line, index) => {
        for (const token of forbidden) {
          if (line.includes(token) && !exceptions.includes(`${rel}:${index + 1}`))
            hits.push(`${rel}:${index + 1} ${token}`)
        }
      })
    }
    expect(hits).toEqual([])
  })
})
