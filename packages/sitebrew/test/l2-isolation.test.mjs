import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { callTool } from '../src/cli/facade.mjs'
import { prepareL2Revision, verifyL2Revision } from '../src/core/l2.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { startStudioServer } from '../src/studio/server.mjs'
import { renderPreviewHtml } from '../src/studio/shell.mjs'
import { assertPortClosed, composeArgs, withTemp } from './helpers.mjs'

const component = 'export default function Custom() { return <div><h1>Workshop hours</h1><details><summary>Opening days</summary><p>Monday to Friday</p></details></div> }'

async function setup(root) {
  const registry = new ProjectRegistry()
  const registered = registry.registerProject({ projectDir: root })
  const draft = await callTool('sitebrew_compose_candidates', composeArgs(registered.projectId), registry)
  assert.equal(draft.ok, true)
  return { ...registered, expectedRevision: 1, registry }
}

test('isolated verify promotes a checked module, compiles it and rolls back the IR and custom file', () => withTemp(async (root) => {
  const options = await setup(root)
  const { registry, projectId } = options
  const prepare = prepareL2Revision({ ...options, payload: { targetSectionId: 'hero' } })
  assert.equal(prepare.baseRevision, 1)
  const [path] = prepare.allowedPaths
  const snapshot = readFileSync(join(root, prepare.workspaceRelDir, '..', 'snapshot.json'), 'utf8')
  assert.doesNotMatch(snapshot, /verifiedFacts|sessionToken|csrfNonce|pinNonce/)
  let studio
  try {
    studio = await startStudioServer({ ...options, mode: 'revise' })
    const result = await verifyL2Revision({ ...options, payload: {
      l2SessionId: prepare.l2SessionId, stagedFiles: { [path]: component },
    } })
    assert.equal(result.revision, 2)
    assert.equal(result.undoAvailable, true)
    assert.deepEqual(result.promotedFiles, [path])
    assert.notEqual(result.verificationOrigin, studio.previewOrigin)
    assert.notEqual(result.verificationOrigin, studio.controlUrl)
    assert.match(result.verificationOrigin, /^http:\/\/127\.0\.0\.1:\d+$/)
    await assertPortClosed(result.verificationOrigin)
    assert.equal(existsSync(join(root, prepare.workspaceRelDir, '..')), false)
    const { ir, manifest } = registry.readProject(root)
    assert.equal(ir.sections.hero.kind, 'l2-custom')
    assert.equal(ir.customModules[0].path, path)
    assert.equal(manifest.fileOwnership[path].owner, 'custom')
    assert.equal(readFileSync(join(root, path), 'utf8'), component)
    const preview = renderPreviewHtml(ir)
    assert.match(preview, /data-sb-l2-module="l2-/)
    assert.match(preview, /Monday to Friday/)
    const compiled = await callTool('sitebrew_compile', { projectId, expectedRevision: 2, outputMode: 'static' }, registry)
    assert.equal(compiled.ok, true)
    assert.equal(compiled.data.parityModel.documents[0].sections[0].custom.tag, 'div')
    const restored = registry.undoRevision({ projectRoot: root, expectedRevision: 3, targetRevision: 1 })
    assert.equal(restored.ir.revision, 4)
    assert.equal(restored.ir.sections.hero.kind, 'block')
    assert.equal(existsSync(join(root, path)), false)
    assert.equal(restored.manifest.fileOwnership[path], undefined)
  } finally {
    await studio?.close()
  }
}))

test('unsafe staged content, unapproved paths and a workspace junction leave the live revision untouched', () => withTemp(async (root) => {
  const options = await setup(root)
  const { projectId, registry } = options
  const prepared = prepareL2Revision({ ...options, payload: { targetSectionId: 'hero' } })
  const [path] = prepared.allowedPaths
  const verify = (stagedFiles) => verifyL2Revision({ ...options, payload: { l2SessionId: prepared.l2SessionId, stagedFiles } })
  for (const file of ['.sitebrew/swap.tsx', 'components/custom/../swap.tsx', 'components/custom/extra.tsx']) {
    await assert.rejects(verify({ [file]: component }), { code: 'UNSAFE_PATH' })
  }
  for (const code of [
    'export default function Custom() { return <p>{process.env.NAME}</p> }',
    'export default function Custom() { return <div onClick={handler}>Unsafe</div> }',
    'export default function Custom() { return <form action="mailto:studio@local.test">Unsafe</form> }',
  ]) await assert.rejects(verify({ [path]: code }), { code: 'L2_UNSAFE_CODE' })
  await assert.rejects(verify({ [path]: component.replace('Workshop hours', 'TODO') }), { code: 'TRUTH_PLACEHOLDER_TEXT' })
  await assert.rejects(verify({ [path]: component.replace('<h1>Workshop hours</h1>', '<h1>Hours</h1><h1>Days</h1>') }),
    { code: 'L2_VERIFICATION_FAILED' })
  const workspace = join(root, prepared.workspaceRelDir)
  symlinkSync(root, join(workspace, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(verify({ [path]: component }), { code: 'UNSAFE_PATH' })
  assert.equal(registry.readProject(root).ir.revision, 1)
  assert.equal(existsSync(join(root, path)), false)
  assert.equal((await callTool('sitebrew_revise', { projectId, mode: 'L2_verify', expectedRevision: 1,
    payload: { l2SessionId: '../x' } }, registry)).blockers[0].code, 'INVALID_INPUT')
}))

test('existing user files, generated drift and stale sessions stay protected', () => withTemp(async (root) => {
  const options = await setup(root)
  const { registry } = options
  const path = 'components/custom/hero.tsx'
  const current = registry.readProject(root)
  const first = prepareL2Revision({ ...options, payload: { targetSectionId: 'hero' } })
  mkdirSync(join(root, 'components/custom'), { recursive: true })
  writeFileSync(join(root, path), '// Local work')
  assert.throws(() => prepareL2Revision({ ...options, payload: { targetSectionId: 'hero' } }), { code: 'FILE_OWNERSHIP_CONFLICT' })
  const generated = 'components/custom/notice.tsx'
  registry.commitRevision({ ...options, nextIR: current.ir, filesToWrite: { [generated]: component } })
  const prepare = prepareL2Revision({ ...options, expectedRevision: 2, payload: { targetSectionId: 'hero', files: [generated] } })
  writeFileSync(join(root, generated), '// Edited outside Sitebrew')
  await assert.rejects(verifyL2Revision({ ...options, expectedRevision: 2, payload: { l2SessionId: prepare.l2SessionId } }),
    { code: 'FILE_OWNERSHIP_CONFLICT' })
  await assert.rejects(verifyL2Revision({ ...options, expectedRevision: 2, payload: { l2SessionId: first.l2SessionId } }),
    { code: 'REVISION_CONFLICT' })
  assert.equal(readFileSync(join(root, path), 'utf8'), '// Local work')
  assert.equal(readFileSync(join(root, generated), 'utf8'), '// Edited outside Sitebrew')
  assert.equal(registry.readProject(root).ir.revision, 2)
}))
