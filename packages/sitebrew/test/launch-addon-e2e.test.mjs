import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { callTool } from '../src/cli/facade.mjs'
import { resolveLaunchFactorySource } from '../src/compiler/launch-addon.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { composeArgs, withTemp } from './helpers.mjs'

const env = { DATABASE_URL: 'postgres://localhost/test' }
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')

async function prepare(root) {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  const args = composeArgs(projectId)
  args.contentCore.pages = [
    { id: 'home', route: '/', title: '솔빛 공방', sectionIds: ['hero'] },
    { id: 'about', route: '/about', title: '공방 소개', sectionIds: ['about'] },
  ]
  args.contentCore.sections = {
    hero: { id: 'hero', kind: 'block', componentId: 'hero/band',
      props: { headline: '오늘의 공예' }, assetIds: [], factRefs: [] },
    about: { id: 'about', kind: 'block', componentId: 'content/cards',
      props: { headline: '공방 사람들' }, assetIds: [], factRefs: [] },
  }
  const draft = await callTool('sitebrew_compose_candidates', args, registry, { env: {} })
  assert.equal(draft.ok, true, JSON.stringify(draft))
  return { registry, projectId }
}

function createLaunchFactoryFixture(root) {
  const lfDir = join(root, 'external-launch-factory')
  const write = (rel, content) => {
    const file = join(lfDir, rel)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content, 'utf8')
  }
  write('features/outcomes.generated.json', JSON.stringify({
    outcomes: [
      { id: 'signup', requires: [], needs: ['DATABASE_URL'] },
      { id: 'payments', requires: [] },
    ],
  }))
  write('template/e2e/loop-steps.json', JSON.stringify({
    steps: { signup: ['signUp'], payments: ['checkout'] },
  }))
  write('scripts/compose/compose-product.mjs', [
    "import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'",
    "import { dirname, join } from 'node:path'",
    "export function composeProduct({ siteDir, features, to }) {",
    "  cpSync(siteDir, to, { recursive: true })",
    "  const pkgPath = join(to, 'package.json')",
    "  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))",
    "  pkg.dependencies = { ...pkg.dependencies, '@launch-factory/auth': '1.0.0', '@launch-factory/billing-paddle': '1.0.0', '@launch-factory/db': '1.0.0' }",
    "  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\\n')",
    "  for (const [rel, body] of [['db/schema.ts', 'export const users = {}\\n'], ['app/(product)/dashboard/page.tsx', 'export default function Dashboard() { return null }\\n'], ['vendor/launch-factory/runtime.mjs', 'export const outcomes = ' + JSON.stringify(features.outcomes) + '\\n']]) {",
    "    mkdirSync(dirname(join(to, rel)), { recursive: true })",
    "    writeFileSync(join(to, rel), body)",
    "  }",
    "}",
  ].join('\n'))
  return lfDir
}

test('external Launch Factory compose preserves pages and L2, then undo removes addon files', (t) => withTemp(async (root) => {
  const { registry, projectId } = await prepare(root)
  const path = 'components/custom/calc.tsx'
  const { ir } = registry.readProject(root, 1)
  assert.deepEqual(ir.pages.map(({ route }) => route), ['/', '/about'])
  registry.commitRevision({ projectRoot: root, expectedRevision: 1, nextIR: ir,
    filesToWrite: { [path]: 'export default function Calc() { return <p>Workshop calculator</p> }' },
    ownerByPath: { [path]: 'custom' }, summary: 'Stage calculator' })
  const base = await callTool('sitebrew_compile', { projectId, expectedRevision: 2, outputMode: 'static', acceptDefaultCandidate: true }, registry)
  assert.equal(base.ok, true, JSON.stringify(base))
  const preserved = ['app/page.tsx', 'app/about/page.tsx', path]
  const before = Object.fromEntries(preserved.map((path) => [path, readFileSync(join(root, path))]))
  const previousPackage = readFileSync(join(root, 'package.json'))
  const launchFactoryDir = createLaunchFactoryFixture(root)
  const blocked = await callTool('sitebrew_compile', { projectId, expectedRevision: 3, outputMode: 'server',
    launchAddons: ['auth'], launchFactoryDir }, registry, { env, nodeVersion: '22.12.0' })
  assert.equal(blocked.ok, false, JSON.stringify(blocked))
  assert.equal(blocked.blockers[0].code, 'SERVER_REQUIRES_NODE_24_13')
  const result = await callTool('sitebrew_compile', { projectId, expectedRevision: 3, outputMode: 'server',
    launchAddons: ['auth', 'billing'], launchFactoryDir }, registry, { env: { ...process.env, ...env }, nodeVersion: '24.13.0' })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.data.launchAddon.applied, true)
  assert.equal(result.data.launchAddon.smokePassed, true)
  assert.deepEqual(result.data.launchAddon.outcomes, ['signup', 'payments'])
  assert.deepEqual(result.data.launchAddon.preservedPages, ['app/about/page.tsx', 'app/page.tsx'])
  assert.deepEqual(result.data.launchAddon.preservedL2Files, [path])
  for (const [path, bytes] of Object.entries(before)) assert.deepEqual(readFileSync(join(root, path)), bytes)
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  for (const name of ['next', '@launch-factory/auth', '@launch-factory/billing-paddle', '@launch-factory/db']) {
    assert.ok(pkg.dependencies[name], name)
  }
  const addonFiles = Object.keys(registry.readProject(root).manifest.fileOwnership)
  for (const prefix of ['db/', 'app/(product)/', 'vendor/launch-factory/']) {
    assert.ok(addonFiles.some((path) => path.startsWith(prefix)), prefix)
  }
  const undoStart = performance.now()
  const undone = await callTool('sitebrew_revise', { projectId, expectedRevision: 4, mode: 'undo' }, registry)
  t.diagnostic('Launch Add-on undo: ' + Math.round(performance.now() - undoStart) + ' ms')
  assert.equal(undone.ok, true, JSON.stringify(undone))
  assert.equal(undone.data.restoredFromRevision, 3)
  for (const [path, bytes] of Object.entries(before)) assert.deepEqual(readFileSync(join(root, path)), bytes)
  assert.deepEqual(readFileSync(join(root, 'package.json')), previousPackage)
  for (const path of addonFiles.filter((path) => /^(?:db|vendor)\//.test(path))) assert.equal(existsSync(join(root, path)), false)
}))

const tinyFiles = {
  'features/outcomes.generated.json': JSON.stringify({ outcomes: [{ id: 'signup', requires: [] }] }),
  'template/e2e/loop-steps.json': JSON.stringify({ steps: { signup: ['signUp'] } }),
  'scripts/compose/compose-product.mjs': [
    "import { cpSync, writeFileSync } from 'node:fs'",
    "import { join } from 'node:path'",
    "export function composeProduct({ siteDir, features, to }) {",
    "  cpSync(siteDir, to, { recursive: true })",
    "  writeFileSync(join(to, 'outcomes.json'), JSON.stringify(features.outcomes))",
    "}",
  ].join('\n'),
}

test('remote bundle is pinned, verified, staged once, cached and barred from unsafe paths', () => withTemp(async (root) => {
  const { registry, projectId } = await prepare(root)
  const makeBundle = (files) => Buffer.from(JSON.stringify({ files }))
  let bytes = makeBundle(tinyFiles)
  let downloads = 0
  const context = {
    env,
    nodeVersion: '24.13.0',
    lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    requestImpl: (options, callback) => {
      assert.equal(options.hostname, 'bundle.sitebrew.test')
      options.lookup(options.hostname, { all: true }, (error, addresses) => {
        assert.ifError(error)
        assert.deepEqual(addresses, [{ address: '93.184.216.34', family: 4 }])
      })
      downloads++
      const request = new EventEmitter()
      request.destroy = () => {}
      request.end = () => callback(Object.assign(Readable.from([bytes]), { statusCode: 200, headers: {} }))
      return request
    },
  }
  const url = 'https://bundle.sitebrew.test/launch.json'
  const compile = (expectedRevision, sha256, smokeRunner) => callTool('sitebrew_compile', { projectId, expectedRevision,
    outputMode: 'server', launchAddons: ['auth'], acceptDefaultCandidate: true, launchBundle: { url, ...(sha256 === undefined ? {} : { sha256 }) } },
  registry, { ...context, smokeRunner })
  for (const digest of [undefined, 'abc']) {
    assert.equal((await compile(1, digest)).blockers[0].code, 'LAUNCH_ADDON_SHA256_REQUIRED')
  }
  assert.equal(downloads, 0)
  assert.equal((await compile(1, 'a'.repeat(64))).blockers[0].code, 'LAUNCH_ADDON_CHECKSUM_MISMATCH')
  const applied = await compile(1, sha(bytes))
  assert.equal(applied.ok, true, JSON.stringify(applied))
  assert.equal(applied.data.launchAddon.cached, false)
  const beforeSmoke = await compile(2, sha(bytes), ({ stagedOutDir, preservedPages }) => {
    assert.ok(existsSync(join(stagedOutDir, 'outcomes.json')))
    assert.notEqual(stagedOutDir, root)
    assert.deepEqual(preservedPages, ['app/about/page.tsx', 'app/page.tsx'])
    return { ok: false }
  })
  assert.equal(beforeSmoke.blockers[0].code, 'LAUNCH_ADDON_SMOKE_FAILED')
  assert.equal(registry.readProject(root).ir.revision, 2)
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'outcomes.json'), 'utf8')), ['signup'])
  assert.equal((await compile(2, sha(bytes))).data.launchAddon.cached, true)
  assert.equal(downloads, 2)
  assert.deepEqual(readdirSync(join(root, '.sitebrew/staged-launch')), [])
  bytes = makeBundle({ ...tinyFiles, '../evil.txt': 'escape' })
  await assert.rejects(resolveLaunchFactorySource({ projectRoot: root, launchBundle: { url, sha256: sha(bytes) }, ...context }),
    { code: 'UNSAFE_PATH' })
}))
