import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

type TConfig = {
  extends: string
  compilerOptions: { paths: Record<string, string[]> }
}

function readAliases(config: URL) {
  const settings: TConfig = JSON.parse(readFileSync(config, 'utf8'))
  return {
    base: new URL(settings.extends, config).href,
    paths: Object.fromEntries(
      Object.entries(settings.compilerOptions.paths).map(([key, paths]) => [
        key,
        paths.map((path) => new URL(path, config).href)
      ])
    )
  }
}

it('shares the Yearn compiler baseline and resolves its replay aliases identically', () => {
  const yearn = readAliases(new URL('../../yearn/tsconfig.json', import.meta.url))
  const wrapped = readAliases(new URL('../tsconfig.json', import.meta.url))
  expect(wrapped.base).toBe(yearn.base)
  expect(wrapped.paths).toMatchObject(yearn.paths)
})
