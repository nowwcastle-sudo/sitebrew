
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { runPreflight } from '../src/core/preflight.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { contrastRatio } from '../src/core/contrast.mjs'
import { isFontCdnUrl } from '../src/core/font-sources.mjs'
import { packageDir, withTemp } from './helpers.mjs'

const options = { checkBrowser: false, nodeVersion: '22.12.0' }

test('preflight reports media precedence, a legacy fallback and manual selection', async () => withTemp((projectDir) => {
  const preferred = join(projectDir, 'preferred')
  const fallback = join(projectDir, 'fallback')
  mkdirSync(preferred)
  mkdirSync(fallback)
  const env = { CUSTOM_MEDIA_DIR: preferred, HIGGSFIELD_DIR: fallback }
  const registry = new ProjectRegistry()
  const preflight = (properties = {}) => runPreflight({ ...options, projectDir, env, ...properties }, registry)
  const primary = preflight()
  assert.equal(primary.ok, true)
  assert.equal(primary.data.mediaRoot, preferred)
  assert.deepEqual(primary.data.customMedia, { dir: preferred, source: 'CUSTOM_MEDIA_DIR' })
  const legacy = preflight({ env: { CUSTOM_MEDIA_DIR: ' ', HIGGSFIELD_DIR: fallback } })
  assert.equal(legacy.data.mediaRoot, fallback)
  assert.deepEqual(legacy.data.customMedia, { dir: fallback, source: 'HIGGSFIELD_DIR' })
  assert.equal(preflight({ mediaDir: fallback }).data.mediaRoot, fallback)
  assert.deepEqual(preflight({ env: {} }).data.customMedia, { dir: null, source: 'none' })
  assert.deepEqual(primary.data.browser, { installed: false, checked: false })
  assert.deepEqual(Object.keys(primary.data.deployClis), ['vercel', 'wrangler', 'gh', 'netlify', 'aws', 'docker', 'cloudflared'])
}))

test('preflight gates Node 22.12.0 core and 24.13.0 server by parsed semver', () => {
  const preflight = (nodeVersion, requireServer = false) => runPreflight({ ...options, env: {}, nodeVersion, requireServer })
  for (const version of ['22.11.9', '22.12.0-rc.1', 'v22.12', '22.12.0\n', 'garbage']) {
    assert.equal(preflight(version).blockers[0].code, 'NODE_VERSION_UNSUPPORTED')
  }
  assert.equal(preflight('22.12.0').ok, true)
  assert.equal(preflight('v22.12.0+build.1').ok, true)
  assert.equal(preflight('24.12.9', true).ok, false)
  assert.equal(preflight('24.13.0', true).ok, true)
  assert.equal(preflight('25.0.0', true).ok, true)
})

test('sync-assets --check verifies the exact inventory, dependency closure and SHA-256 hashes', () => {
  const output = execFileSync(process.execPath, ['scripts/sync-assets.mjs', '--check'], {
    cwd: packageDir, encoding: 'utf8', timeout: 30000, windowsHide: true,
  })
  assert.match(output, /67 UI components, 16 active recipes/)
  const dir = join(packageDir, 'assets')
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  assert.equal(manifest.uiComponents.length, 67)
  assert.equal(manifest.recipes.length, 16)
  assert.deepEqual(manifest.excludedRecipes, [])
  assert.deepEqual(manifest.recipes.filter(({ dashboardOnly }) => dashboardOnly).map(({ id }) => id), ['r11-nocturne'])
  const heroes = JSON.parse(readFileSync(join(dir, 'recipes', 'heroes.json'), 'utf8'))
  for (const recipe of manifest.recipes) {
    const { id, hero, alternateHero, designPath } = recipe
    assert.ok(heroes[hero]?.label)
    if (alternateHero !== null) assert.ok(heroes[alternateHero]?.label)
    assert.ok(manifest.files[designPath])
    const path = 'recipes/' + id + '/metadata.json'
    assert.ok(manifest.files[path])
    assert.deepEqual(JSON.parse(readFileSync(join(dir, path), 'utf8')), recipe)
  }
  const nocturne = manifest.recipes.find(({ id }) => id === 'r11-nocturne')
  assert.equal(nocturne.axes.button, 'B3')
  assert.equal(nocturne.fonts.display.family, 'Tenor Sans')
  assert.equal(nocturne.fonts.display.item, 'font-tenor-sans')
  assert.notEqual(nocturne.color.light.background, nocturne.color.dark.background)
  assert.deepEqual(nocturne.archetypes, ['dashboard'])
  assert.equal(nocturne.defaultTheme, 'dark')
  assert.deepEqual(manifest.binaryFiles, ['textures/glass-grain-dark.webp', 'textures/glass-grain-light.webp'])
  assert.equal(Object.hasOwn(manifest, 'cc0Pack'), false)
  assert.ok(Object.keys(manifest.files).every((path) => !path.startsWith('cc0-pack/')))
  for (const [path, digest] of Object.entries(manifest.files)) {
    const bytes = readFileSync(join(dir, path))
    const content = manifest.binaryFiles.includes(path) ? bytes : bytes.toString('utf8').replace(/\r\n?/g, '\n')
    assert.equal(createHash('sha256').update(content).digest('hex'), digest, path)
  }
  for (const dependencies of Object.values(manifest.localImports)) {
    for (const path of dependencies) assert.ok(manifest.files[path], path)
  }
  for (const path of ['ui/locale-labels.tsx', 'ui/site-shell.tsx', 'ui/site-shell-nav.tsx', 'styles/base.css',
    'lib/utils.ts', 'lib/phone.ts', 'lib/retention-offer.ts', 'lib/compat.json', 'hooks/use-mobile.ts',
    'components/theme-provider.tsx', 'icons/index.ts', 'content/content-core.ts', 'design-catalog.json',
    'textures/glass-grain-light.webp', 'textures/glass-grain-dark.webp', 'styles/motion.css']) {
    assert.ok(manifest.files[path], path)
  }
})

test('the design catalog is compact and preserves AA pairs, curated fonts and bilingual presets', () => {
  const bytes = readFileSync(join(packageDir, 'assets', 'design-catalog.json'))
  assert.ok(bytes.length >= 50_000 && bytes.length <= 120_000, String(bytes.length))
  const { palettes, fontPairs, fontsIndex, presets, sectionRhythms } = JSON.parse(bytes)
  assert.ok(palettes.length >= 24 && palettes.length <= 40)
  assert.equal(new Set(palettes.map(({ id }) => id)).size, palettes.length)
  assert.ok(palettes.some(({ id }) => id === 'pal-recipe-r11-nocturne'))
  assert.ok(palettes.some(({ source }) => !source.startsWith('recipe:')))
  for (const { id, light, dark, label } of palettes) {
    assert.ok(label.ko && label.en)
    for (const palette of [light, dark]) {
      assert.ok(contrastRatio(palette.foreground, palette.background) >= 4.5, id)
      assert.ok(contrastRatio(palette['primary-foreground'], palette.primary) >= 4.5, id)
    }
  }
  assert.equal(fontPairs.length, 26)
  for (const { fonts, label } of fontPairs) {
    assert.ok(label.ko && label.en)
    for (const font of Object.values(fonts).filter(Boolean)) assert.ok(Object.hasOwn(fontsIndex, font.family), font.family)
  }
  for (const [family, font] of Object.entries(fontsIndex)) {
    assert.equal(font.family, family)
    assert.ok(font.weights.length && typeof font.korean === 'boolean', family)
    assert.ok(font.cdnUrl === null || isFontCdnUrl(font.cdnUrl), family)
  }
  for (const family of ['Pretendard', 'Pretendard Variable', 'SUIT', 'SUIT Variable', 'IBM Plex Sans KR', 'Martian Mono']) {
    assert.ok(fontsIndex[family].cdnUrl, family)
  }
  assert.ok(presets.every(({ label, axes, recipeHints }) => label.ko && label.en && Object.keys(axes).length && recipeHints))
  for (const { sequence, spacing } of Object.values(sectionRhythms)) assert.equal(sequence.length, spacing.length)
})

test('preflight can discover a deployment tool without needing an external lookup helper', async () => withTemp((dir) => {
  const file = join(dir, process.platform === 'win32' ? 'gh.exe' : 'gh')
  writeFileSync(file, '', { mode: 0o700 })
  const result = runPreflight({ ...options, env: { PATH: dir } })
  assert.deepEqual(result.data.deployClis.gh, { installed: true, path: file })
}))
