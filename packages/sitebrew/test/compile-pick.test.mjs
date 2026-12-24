import assert from 'node:assert/strict'
import test from 'node:test'
import { callTool } from '../src/cli/facade.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { composeArgs, withTemp } from './helpers.mjs'

test('compile asks for a pick instead of silently building candidate a, and builds once one is saved', () => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  assert.equal((await callTool('sitebrew_compose_candidates', composeArgs(projectId), registry)).ok, true)
  const compile = (expectedRevision, extra = {}) => callTool('sitebrew_compile', { projectId, expectedRevision, outputMode: 'static', ...extra }, registry)
  const asked = await compile(1)
  assert.equal(asked.ok, false)
  assert.equal(asked.nextAction, 'pick_candidate')
  assert.equal(asked.blockers[0].code, 'CANDIDATE_NOT_CHOSEN')
  const picked = await callTool('sitebrew_revise', { projectId, expectedRevision: 1, mode: 'L1', payload: { patch: { selectedCandidate: 'b' } } }, registry)
  assert.equal(picked.ok, true, JSON.stringify(picked))
  assert.equal((await compile(2)).ok, true)
  // A later compile of the same project is not asked again.
  assert.equal((await compile(3)).ok, true)
}))
