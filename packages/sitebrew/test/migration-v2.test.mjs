
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { callTool } from '../src/cli/facade.mjs'
import { compileSiteToNextjs } from '../src/compiler/nextjs.mjs'
import { analyzeOwnershipConflicts } from '../src/compiler/ownership.mjs'
import { composeSiteIRFromBrief, SCHEMA_VERSION } from '../src/core/ir.mjs'
import { migrateIR, migrateManifest } from '../src/core/migration.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { withTemp } from './helpers.mjs'

const sha = (data) => createHash('sha256').update(data).digest('hex')
const section = (id, componentId, props = {}, extra = {}) =>
  ({ id, kind: 'block', componentId, props, assetIds: [], factRefs: [], ...extra })

test('a v1 landing and its snapshots migrate through register, revise, recompile and rollback', () => withTemp(async (root) => {
  const read = (path) => readFileSync(join(root, path), 'utf8')
  const write = (path, value) => {
    const target = join(root, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n')
  }
  const projectId = 'sb-v1-anonymous'
  const asset = { id: 'cc0-display', source: 'cc0', slotType: 'decorative',
    path: 'sitebrew-media/display.svg', alt: 'Studio display', previewOnly: false }
  const empty = { id: 'empty-art', source: 'empty', slotType: 'decorative', alt: '', previewOnly: false }
  const core = {
    locale: 'en', archetypePreset: 'store', brand: { name: 'Lumen Studio', mode: 'light' },
    verifiedFacts: { weight: '420 g' }, assets: { [asset.id]: asset, [empty.id]: empty },
    pages: [
      { id: 'home', route: '/', title: 'Lumen Studio', sectionIds: ['hero', 'features'] },
      { id: 'specs', route: '/specs', title: 'Specifications', sectionIds: ['specs'] },
    ],
    sections: {
      header: section('header', 'header/nav'),
      hero: section('hero', 'hero/band', { headline: 'Tools for the workshop', ctaLabel: 'Explore specifications', ctaHref: '/specs' },
        { assetIds: [asset.id, empty.id], factRefs: ['weight'] }),
      features: section('features', 'content/cards', { items: [{ title: 'A lighter tool', description: 'An aluminium frame.' }] }),
      specs: section('specs', 'data/strip', { metrics: [{ value: '420 g', label: 'Weight' }] }),
      footer: section('footer', 'footer/band'),
    },
  }
  const ir = { ...composeSiteIRFromBrief({ projectId, contentCore: core, deltas: {
    b: { copyDelta: { headline: 'Sized for the workbench' } },
  } }), schemaVersion: '1.0.0', revision: 2 }
  // Version 1 stored compact copy, recipe and axis deltas in the snapshots.
  delete ir.candidates.b.axes
  const oldFiles = {
    'app/globals.css': '.v1 { color: black; }\n',
    'components/sitebrew/LegacyRenderer.tsx': 'export default function LegacyRenderer() { return null }\n',
    'tsconfig.json': '{"compilerOptions":{"allowJs":true}}\n',
  }
  const customPath = 'components/custom/manual.tsx'
  const manual = 'export default function Manual() { return null }\n'
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'
  for (const [path, data] of Object.entries({ ...oldFiles, [customPath]: manual, [asset.path]: svg })) write(path, data)
  const files = Object.keys(oldFiles)
  const lastDeploy = { deployId: 'local-v1-receipt', revision: 2, url: 'https://lumen.invalid' }
  const manifest = {
    schemaVersion: '1.0.0', compilerVersion: '1.0.0', projectId, irPath: '.sitebrew/site.ir.json', revision: 2,
    outputMode: 'static', handoff: { optbrew: { siteDir: root, routes: ['/', '/specs'], readyForAudit: true } },
    compilation: { revision: 1, files: [...files, customPath] }, lastDeploy, deployments: [lastDeploy],
    fileOwnership: {
      ...Object.fromEntries(files.map((path) => [path, { owner: 'generated', sha256: sha(oldFiles[path]) }])),
      [customPath]: { owner: 'custom', sha256: sha(manual) },
      [asset.path]: { owner: 'user', sha256: sha(svg) },
    },
  }
  const pin = { pinId: 'local-pin', pageId: 'home', sectionId: 'hero', elementId: 'headline', candidateId: 'a',
    baseRevision: 1, status: 'open', locked: true, createdAt: '2026-01-01T00:00:00.000Z', note: 'Preserve headline' }
  const approvals = [{ approvalId: 'local-approval', confirmed: true }]
  const legacyIR = { ...ir, revision: 1 }
  const legacyManifest = { ...manifest, revision: 1 }
  const v1Paths = {
    '.sitebrew/site.ir.json': ir, '.sitebrew/project.json': manifest, '.sitebrew/pins.json': [pin],
    '.sitebrew/approvals.json': approvals, '.sitebrew/snapshots/1/ir.json': legacyIR,
    '.sitebrew/snapshots/1/manifest.json': legacyManifest, '.sitebrew/snapshots/1/pins.json': [pin],
    '.sitebrew/snapshots/1/meta.json': { revision: 1, summary: 'Legacy copy edit', files: [] },
  }
  for (const [path, data] of Object.entries(v1Paths)) write(path, data)
  const original = Object.keys(v1Paths).map(read)
  const registry = new ProjectRegistry()
  const { projectRoot } = registry.registerProject({ projectDir: root })
  assert.equal(registry.resolveProject(projectId).projectRoot, projectRoot)
  const state = registry.readProject(projectRoot, 2)
  assert.deepEqual(state, { ir: migrateIR(ir), manifest: migrateManifest(manifest), pins: [pin] })
  assert.equal(state.ir.schemaVersion, SCHEMA_VERSION)
  assert.equal(state.manifest.schemaVersion, SCHEMA_VERSION)
  assert.equal(state.ir.candidates.b.heroTopology, 'hero/banded-full-bleed')
  assert.deepEqual(state.ir.candidates.b.axes, {})
  assert.deepEqual(state.ir.pages, ir.pages)
  assert.deepEqual(state.ir.sections, ir.sections)
  assert.deepEqual(state.ir.assets, { [asset.id]: { ...asset, source: 'empty', path: null, mimeType: null }, [empty.id]: empty })
  assert.deepEqual(Object.keys(v1Paths).map(read), original)

  const revised = await callTool('sitebrew_revise', { projectId, expectedRevision: 2, mode: 'L1',
    payload: { sections: { features: { topologyId: 'features/spec-ledger', props: { headline: 'Workshop details' } } } },
  }, registry)
  assert.equal(revised.ok, true, JSON.stringify(revised.blockers))
  const compile = (expectedRevision) =>
    compileSiteToNextjs({ projectId, projectRoot, expectedRevision, outputMode: 'static', registry })
  const obsolete = 'components/sitebrew/LegacyRenderer.tsx'
  write(obsolete, '// modified outside Sitebrew\n')
  assert.throws(() => compile(3), { code: 'FILE_OWNERSHIP_CONFLICT' })
  assert.equal(read('app/globals.css'), oldFiles['app/globals.css'])
  assert.equal(registry.readProject(projectRoot).ir.revision, 3)
  write(obsolete, oldFiles[obsolete])
  const compiled = compile(3)
  assert.equal(compiled.ok, true)
  assert.equal(compiled.data.revision, 4)
  assert.equal(existsSync(join(root, obsolete)), false)
  assert.equal(Object.hasOwn(registry.readProject(projectRoot).manifest.fileOwnership, obsolete), false)
  assert.equal(read(customPath), manual)
  assert.equal(read(asset.path), svg)
  assert.equal(existsSync(join(root, 'public/media', asset.path)), false)
  assert.match(read('lib/site-model.json'), /Workshop details/)
  assert.match(read('lib/site-model.json'), /features\/spec-ledger/)

  const compiledTsconfig = JSON.parse(read('tsconfig.json'))
  compiledTsconfig.include.push('.next/generated/types/**/*.ts')
  write('tsconfig.json', compiledTsconfig)
  for (const owner of ['user', 'custom']) {
    const locked = registry.readProject(projectRoot).manifest
    locked.fileOwnership['tsconfig.json'].owner = owner
    assert.throws(() => analyzeOwnershipConflicts({ projectRoot, manifest: locked, files: { 'tsconfig.json': '{}' } }),
      { code: 'FILE_OWNERSHIP_CONFLICT' })
  }
  assert.equal(compile(4).data.revision, 5)
  const restored = registry.undoRevision({ projectRoot, targetRevision: 1, expectedRevision: 5 })
  assert.equal(restored.ir.revision, 6)
  assert.equal(restored.ir.restoredFromRevision, 1)
  assert.equal(restored.ir.schemaVersion, SCHEMA_VERSION)
  assert.equal(restored.manifest.schemaVersion, SCHEMA_VERSION)
  assert.deepEqual(restored.manifest.fileOwnership, manifest.fileOwnership)
  assert.deepEqual(restored.manifest.deployments, [lastDeploy])
  assert.deepEqual(restored.pins, [pin])
  assert.deepEqual(restored.ir.sections, ir.sections)
  assert.deepEqual(JSON.parse(read('.sitebrew/approvals.json')), approvals)
  for (const path of files) assert.equal(read(path), oldFiles[path])
  for (const [path, data] of Object.entries(v1Paths).filter(([path]) => path.startsWith('.sitebrew/snapshots/1/'))) {
    assert.deepEqual(JSON.parse(read(path)), data)
  }
  assert.equal(compile(6).ok, true)
}))
