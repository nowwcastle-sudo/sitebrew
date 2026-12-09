
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { composeSiteIRFromBrief, SCHEMA_VERSION } from '../src/core/ir.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { safeRemoveFile } from '../src/core/safe-path.mjs'
import { withTemp } from './helpers.mjs'

function register(root) {
  const registry = new ProjectRegistry()
  const { projectId, projectRoot } = registry.registerProject({ projectDir: root })
  const ir = composeSiteIRFromBrief({ projectId, brief: { name: 'Solbit Studio' } })
  return { registry, projectId, projectRoot, ir }
}

test('project persists its manifest and rejects stale revisions and unregistered roots', async () => withTemp((root) => {
  const { registry, projectRoot, projectId, ir } = register(root)
  assert.equal(registry.registerProject({ projectDir: root }).projectId, projectId)
  assert.throws(() => registry.resolveProject('unknown'), { code: 'UNKNOWN_PROJECT_ID' })
  assert.throws(() => registry.commitRevision({ expectedRevision: 0, nextIR: ir }), { code: 'UNKNOWN_PROJECT_ID' })
  const initial = registry.commitRevision({ projectRoot, expectedRevision: 0, nextIR: ir,
    filesToWrite: { 'src/page.txt': 'First' } })
  const manifest = JSON.parse(readFileSync(join(root, '.sitebrew', 'project.json'), 'utf8'))
  assert.deepEqual(manifest, initial.manifest)
  assert.equal(SCHEMA_VERSION, '2.0.0')
  assert.equal(manifest.schemaVersion, SCHEMA_VERSION)
  assert.equal(manifest.compilerVersion, JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version)
  assert.equal(manifest.outputMode, 'static')
  assert.equal(manifest.irPath, '.sitebrew/site.ir.json')
  assert.equal(manifest.fileOwnership['src/page.txt'].owner, 'generated')
  assert.match(manifest.fileOwnership['src/page.txt'].sha256, /^[0-9a-f]{64}$/)
  assert.deepEqual(manifest.handoff.optbrew, {
    siteDir: projectRoot, locale: 'ko', locales: ['ko'], routes: ['/'],
    brandEntity: { name: 'Solbit Studio', archetypePreset: 'general' },
    verifiedFacts: {}, readyForAudit: false, truthGatePassed: true,
  })
  for (const file of ['ir.json', 'manifest.json', 'pins.json', 'meta.json', 'files']) {
    assert.ok(existsSync(join(root, '.sitebrew', 'snapshots', '1', file)))
  }
  const second = registry.commitRevision({ projectRoot, expectedRevision: 1, nextIR: ir })
  assert.equal(second.ir.revision, 2)
  assert.throws(() => registry.commitRevision({ projectRoot, expectedRevision: 1, nextIR: ir }),
    { code: 'REVISION_CONFLICT', details: { currentRevision: 2 } })
  const reopened = new ProjectRegistry()
  assert.throws(() => reopened.resolveProject(projectId), { code: 'UNKNOWN_PROJECT_ID' })
  assert.equal(reopened.projectByDirectory(root).projectId, projectId)
  assert.equal(reopened.readProject(projectRoot).manifest.revision, 2)
}))

test('undo reverses file transitions and restores IR and ownership at monotonic revisions', async () => withTemp((root) => {
  const { registry, projectRoot, ir } = register(root)
  registry.commitRevision({ projectRoot, expectedRevision: 0, nextIR: ir, filesToWrite: { 'copy.txt': 'One' } })
  const next = structuredClone(ir)
  next.brand.name = 'Second'
  registry.commitRevision({ projectRoot, expectedRevision: 1, nextIR: next,
    filesToWrite: { 'copy.txt': 'Two', 'new.txt': 'Created at 2' } })
  next.brand.name = 'Third'
  registry.commitRevision({ projectRoot, expectedRevision: 2, nextIR: next, filesToWrite: { 'copy.txt': 'Three' } })
  const undone = registry.undoRevision({ projectRoot, expectedRevision: 3, targetRevision: 1 })
  assert.deepEqual(undone.ir, { ...ir, revision: 4, restoredFromRevision: 1 })
  assert.equal(undone.manifest.revision, 4)
  assert.equal(undone.manifest.restoredFromRevision, 1)
  assert.equal(undone.manifest.fileOwnership['new.txt'], undefined)
  assert.equal(readFileSync(join(root, 'copy.txt'), 'utf8'), 'One')
  assert.equal(existsSync(join(root, 'new.txt')), false)
  const redo = registry.undoRevision({ projectRoot, expectedRevision: 4 })
  assert.equal(redo.ir.revision, 5)
  assert.equal(redo.ir.restoredFromRevision, 3)
  assert.equal(redo.ir.brand.name, 'Third')
  assert.equal(readFileSync(join(root, 'copy.txt'), 'utf8'), 'Three')
  assert.equal(readFileSync(join(root, 'new.txt'), 'utf8'), 'Created at 2')
}))

test('ownership conflicts and a held writer lock leave revisions and files intact', async () => withTemp((root) => {
  const { registry, projectRoot, ir } = register(root)
  registry.commitRevision({ projectRoot, expectedRevision: 0, nextIR: ir, filesToWrite: { 'copy.txt': 'One' } })
  const lock = join(root, '.sitebrew', 'write.lock')
  writeFileSync(lock, '')
  assert.throws(() => registry.commitRevision({ projectRoot, expectedRevision: 1, nextIR: ir }), { code: 'PROJECT_BUSY' })
  safeRemoveFile(projectRoot, lock)
  writeFileSync(join(root, 'copy.txt'), 'User edit')
  assert.throws(() => registry.commitRevision({ projectRoot, expectedRevision: 1, nextIR: ir,
    filesToWrite: { 'copy.txt': 'Replace' } }), { code: 'FILE_OWNERSHIP_CONFLICT' })
  assert.equal(registry.readProject(projectRoot).ir.revision, 1)
  assert.equal(readFileSync(join(root, 'copy.txt'), 'utf8'), 'User edit')
}))

test('pins persist, acknowledge idempotently, become stale and roll back with their snapshot', async () => withTemp((root) => {
  const { registry, projectRoot, ir } = register(root)
  registry.commitRevision({ projectRoot, expectedRevision: 0, nextIR: ir })
  const pin = { candidateId: 'a', pageId: 'home', sectionId: 'hero', elementId: 'headline', baseRevision: 1, note: 'Review headline' }
  registry.addPin(projectRoot, { ...pin, pinId: 'first' })
  registry.addPin(projectRoot, { ...pin, pinId: 'second' })
  assert.equal(registry.listPins(projectRoot, 'open').length, 2)
  registry.commitRevision({ projectRoot, expectedRevision: 1, nextIR: ir })
  registry.addPin(projectRoot, { ...pin, baseRevision: 2, pinId: 'third' })
  assert.throws(() => registry.ackPins(projectRoot, { pinIds: ['first'], appliedRevision: 1 }), { code: 'REVISION_CONFLICT' })
  const acknowledged = registry.ackPins(projectRoot, { pinIds: ['first'], appliedRevision: 2 })
  assert.deepEqual(acknowledged.map(({ status, appliedRevision }) => [status, appliedRevision]),
    [['acked', 2], ['stale', undefined], ['open', undefined]])
  assert.deepEqual(registry.ackPins(projectRoot, { pinIds: ['first'], appliedRevision: 2 }), acknowledged)
  assert.deepEqual(registry.listPins(projectRoot, 'stale').map(({ pinId }) => pinId), ['second'])
  registry.undoRevision({ projectRoot, expectedRevision: 2 })
  assert.deepEqual(registry.listPins(projectRoot, 'open').map(({ pinId }) => pinId), ['first', 'second'])
}))

test('initial generation creates only unoccupied managed files', async () => withTemp((root) => {
  const { registry, projectRoot, ir } = register(root)
  const existing = join(root, 'existing.txt')
  writeFileSync(existing, 'Keep this user file')
  assert.throws(() => registry.commitRevision({ projectRoot, expectedRevision: 0, nextIR: ir,
    filesToWrite: { 'new.txt': 'New', 'existing.txt': 'Generated' } }), { code: 'FILE_OWNERSHIP_CONFLICT' })
  assert.equal(readFileSync(existing, 'utf8'), 'Keep this user file')
  assert.equal(existsSync(join(root, 'new.txt')), false)
  assert.equal(existsSync(join(root, '.sitebrew', 'project.json')), false)
}))
