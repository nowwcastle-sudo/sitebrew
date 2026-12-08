
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { ProjectRegistry } from '../src/core/project.mjs'
import { cli, composeArgs, withMcp, withTemp } from './helpers.mjs'

const names = ['preflight', 'extract_reference', 'compose_candidates', 'studio_open', 'pins_list',
  'pins_ack', 'revise', 'compile', 'deploy_prepare', 'deploy_execute']

for (const framing of ['ndjson', 'framed']) {
  test('MCP ' + framing + ' lists all tools and applies L1, pin and undo contracts', async () => withTemp((projectDir) =>
    withMcp({ framing }, async ({ request, call }) => {
      const protocolVersion = framing === 'framed' ? '2025-03-26' : '2024-11-05'
      const init = await request('initialize', { protocolVersion }, { split: true })
      assert.equal(init.result.protocolVersion, protocolVersion)
      assert.deepEqual(init.result.capabilities, { tools: {} })
      await request('notifications/initialized', {}, { notify: true })
      const listed = await request('tools/list', {}, { format: framing === 'framed' ? 'ndjson' : 'framed' })
      assert.deepEqual(listed.result.tools.map(({ name }) => name), names.map((name) => 'sitebrew_' + name))
      for (const { inputSchema } of listed.result.tools) {
        assert.equal(inputSchema.type, 'object')
        assert.ok(inputSchema.required.every((key) => Object.hasOwn(inputSchema.properties, key)))
      }
      const preflight = await call('preflight', { projectDir, checkBrowser: false })
      assert.equal(preflight.ok, true)
      const { projectId, projectRoot } = preflight.data
      assert.equal((await call('extract_reference', { projectId: 'unknown' })).blockers[0].code, 'UNKNOWN_PROJECT_ID')
      assert.equal((await call('extract_reference', { projectId })).blockers[0].code, 'INVALID_INPUT')
      assert.equal((await call('extract_reference', { projectId, url: 'http://127.0.0.1/' })).blockers[0].code, 'SSRF_BLOCKED')
      writeFileSync(join(projectDir, 'reference.svg'), '<svg viewBox="0 0 80 40"><rect fill="#345678"/></svg>')
      const reference = await call('extract_reference', { projectId, imagePath: 'reference.svg' })
      assert.equal(reference.ok, true)
      assert.equal(reference.data.referenceDna.aspectRatio, 2)
      const composed = await call('compose_candidates', composeArgs(projectId), { split: true })
      assert.equal(composed.ok, true)
      assert.equal(composed.data.revision, 1)
      assert.deepEqual(Object.keys(composed.data.candidates), ['a', 'b', 'c'])
      assert.equal(composed.data.candidates.b.sections.hero.props.headline, '손으로 만드는 하루')

      const studio = await call('studio_open', { projectId, mode: 'compare' })
      assert.equal(studio.ok, true)
      assert.notEqual(studio.data.controlUrl, studio.data.previewOrigin)
      assert.equal((await call('studio_open', { projectId, mode: 'revise' })).data.controlUrl, studio.data.controlUrl)
      const preview = await fetch(studio.data.previewOrigin + '/preview/b/', { signal: AbortSignal.timeout(5000) })
      assert.match(await preview.text(), /손으로 만드는 하루/)
      const registry = new ProjectRegistry()
      registry.projectByDirectory(projectRoot)
      const pins = { candidateId: 'a', pageId: 'home', sectionId: 'hero', elementId: 'headline', note: 'Review headline', baseRevision: 1 }
      registry.addPin(projectRoot, { ...pins, pinId: 'first' })
      registry.addPin(projectRoot, { ...pins, pinId: 'second' })
      assert.equal((await call('pins_list', { projectId, status: 'open' })).data.pins.length, 2)

      const revised = await call('revise', { projectId, expectedRevision: 1, mode: 'L1', payload: {
        brand: { colors: { primary: '#21645a' } }, sections: { hero: { props: { headline: 'New wording' } } },
      } })
      assert.equal(revised.ok, true)
      assert.equal(revised.data.ir.revision, 2)
      assert.equal(revised.data.ir.sections.hero.props.headline, 'New wording')
      assert.equal((await call('revise', { projectId, expectedRevision: 1, mode: 'L2_prepare' })).blockers[0].code, 'REVISION_CONFLICT')
      const staged = await call('revise', { projectId, expectedRevision: 2, mode: 'L2_prepare',
        payload: { targetSectionId: 'hero' } })
      assert.equal(staged.ok, true)
      const rejected = await call('revise', { projectId, expectedRevision: 2, mode: 'L2_verify', payload: {
        l2SessionId: staged.data.l2SessionId, stagedFiles: { [staged.data.allowedPaths[0]]:
          'export default function Draft() { return <p>TODO</p> }' },
      } })
      assert.equal(rejected.blockers[0].code, 'TRUTH_PLACEHOLDER_TEXT')
      const unsafe = await call('revise', { projectId, expectedRevision: 2, mode: 'L2_verify', payload: {
        l2SessionId: staged.data.l2SessionId, stagedFiles: { [staged.data.allowedPaths[0]]:
          'export default function Draft() { return <p>{process.env.NAME}</p> }' },
      } })
      assert.equal(unsafe.blockers[0].code, 'L2_UNSAFE_CODE')
      const acked = await call('pins_ack', { projectId, pinIds: ['first'], appliedRevision: 2 })
      assert.deepEqual(acked.data.pins.map(({ status }) => status), ['acked', 'stale'])
      const undone = await call('revise', { projectId, expectedRevision: 2, mode: 'undo' })
      assert.equal(undone.ok, true)
      assert.deepEqual(undone.data.ir, { ...composed.data.ir, revision: 3, restoredFromRevision: 1 })
      const compiled = await call('compile', { projectId, outputMode: 'static', expectedRevision: 3 })
      assert.equal(compiled.ok, true)
      assert.equal(compiled.data.revision, 4)
      const prepared = await call('deploy_prepare', { projectId, target: 'docker', expectedRevision: 4 })
      assert.equal(prepared.ok, true, prepared.summary)
      const { approvalId, target, visibility, artifactHash } = prepared.data
      assert.equal((await call('deploy_execute', { projectId, approvalId })).blockers[0].code, 'APPROVAL_CONFIRMATION_REQUIRED')
      const deployed = await call('deploy_execute', { projectId, approvalId, target, visibility, artifactHash })
      assert.equal(deployed.data.status, 'exported')
      assert.ok(existsSync(join(projectRoot, 'Dockerfile')))
      assert.equal((await call('deploy_execute', { projectId, approvalId })).blockers[0].code, 'APPROVAL_ALREADY_USED')
      assert.equal((await request('unknownMethod', {})).error.code, -32601)
    })))
}

test('CLI shares the structured registration, composition and revision behavior', async () => withTemp((dir) => {
  const project = join(dir, 'project')
  const file = join(dir, 'input.json')
  const invoke = (args, expectedExit = 0) => {
    const result = spawnSync(process.execPath, [cli, ...args, '--json', '--project', project], {
      encoding: 'utf8', timeout: 30000, windowsHide: true,
      env: { ...process.env, CUSTOM_MEDIA_DIR: '', HIGGSFIELD_DIR: '' },
    })
    assert.equal(result.error, undefined)
    assert.equal(result.status, expectedExit, result.stdout + result.stderr)
    assert.equal(result.stderr, '')
    return JSON.parse(result.stdout)
  }
  writeFileSync(file, '{ malformed')
  assert.equal(invoke(['new', '--input', file], 1).blockers[0].code, 'INVALID_INPUT')
  assert.equal(invoke(['preflight', '--node', 'unknown'], 1).blockers[0].code, 'INVALID_INPUT')
  writeFileSync(file, JSON.stringify({ brief: { name: 'Solbit Studio' }, contentCore: { headline: 'Kiln work' } }))
  assert.equal(invoke(['new', '--browser', 'false', '--node', 'false', '--input', file]).data.revision, 1)
  writeFileSync(file, JSON.stringify({ expectedRevision: 1, payload: { brand: { radius: 'lg' } } }))
  assert.equal(invoke(['revise', '--input', file]).data.ir.brand.radius, 'lg')
  assert.equal(invoke(['revise', '--mode', 'undo', '--expected-revision', '2']).data.restoredFromRevision, 1)
  assert.equal(invoke(['studio', '--host', '0.0.0.0'], 1).blockers[0].code, 'INVALID_INPUT')
  assert.equal(invoke(['deliver']).data.revision, 4)
  const { approvalId, artifactHash } = invoke(['deploy', '--target', 'docker']).data
  assert.equal(invoke(['deploy', '--approval-id', approvalId, '--target', 'docker',
    '--visibility', 'local', '--artifact-hash', artifactHash]).data.status, 'exported')
}))
