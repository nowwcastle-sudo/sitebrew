
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { runPreflight } from '../src/core/preflight.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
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
  assert.match(output, /67 UI components, 15 active recipes/)
  const dir = join(packageDir, 'assets')
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  assert.equal(manifest.uiComponents.length, 67)
  assert.equal(manifest.recipes.length, 15)
  assert.deepEqual(manifest.excludedRecipes, [{ id: 'r11-nocturne', reason: 'excluded-by-default-until-operator-verified' }])
  assert.equal(existsSync(join(dir, 'recipes', 'r11-nocturne')), false)
  const heroes = JSON.parse(readFileSync(join(dir, 'recipes', 'heroes.json'), 'utf8'))
  for (const { id, hero, designPath } of manifest.recipes) {
    assert.ok(heroes[hero]?.label)
    assert.ok(manifest.files[designPath])
    assert.ok(manifest.files['recipes/' + id + '/metadata.json'])
  }
  for (const [path, digest] of Object.entries(manifest.files)) {
    const bytes = readFileSync(join(dir, path))
    const content = Object.hasOwn(manifest.cc0Pack, path) ? bytes : bytes.toString('utf8').replace(/\r\n?/g, '\n')
    assert.equal(createHash('sha256').update(content).digest('hex'), digest, path)
  }
  for (const dependencies of Object.values(manifest.localImports)) {
    for (const path of dependencies) assert.ok(manifest.files[path], path)
  }
  for (const path of ['ui/locale-labels.tsx', 'ui/site-shell.tsx', 'ui/site-shell-nav.tsx', 'styles/base.css',
    'lib/utils.ts', 'lib/phone.ts', 'lib/retention-offer.ts', 'lib/compat.json', 'hooks/use-mobile.ts',
    'components/theme-provider.tsx', 'icons/index.ts', 'content/content-core.ts']) {
    assert.ok(manifest.files[path], path)
  }
})

test('preflight can discover a deployment tool without needing an external lookup helper', async () => withTemp((dir) => {
  const file = join(dir, process.platform === 'win32' ? 'gh.exe' : 'gh')
  writeFileSync(file, '', { mode: 0o700 })
  const result = runPreflight({ ...options, env: { PATH: dir } })
  assert.deepEqual(result.data.deployClis.gh, { installed: true, path: file })
}))
