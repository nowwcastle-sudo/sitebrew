import assert from 'node:assert/strict'
import test from 'node:test'
import { agentView } from '../src/cli/agent-view.mjs'
import { callTool } from '../src/cli/facade.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { brief } from './design-fixtures.mjs'
import { composeArgs, withMcp, withTemp } from './helpers.mjs'

const page = { design: { pages: { '/': '<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p></main>' }, css: 'body{color:#222}', concept: 'Warm paper' } }

test('an agent gets the verdicts and what to do next, not the saved model; the unabridged answer is one switch away', () => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  const env = { ...process.env, SITEBREW_NO_BROWSER: '1' }
  const full = await callTool('sitebrew_compose_candidates', { projectId, brief: {}, contentCore: { ...brief('x').contentCore, candidates: { a: page } } }, registry, { env })
  const slim = agentView(full, { SITEBREW_FULL_RESULT: '' })
  for (const key of ['ir', 'candidates', 'truthByCandidate', 'tokenDeltaMetrics']) assert.equal(slim.data[key], undefined, key)
  // The gate tables shrink to one verdict word per gate, the owner list to a pointer at data.awaitingOwner.
  assert.deepEqual(slim.data.qaReport.hardGates, Object.fromEntries(Object.entries(full.data.qaReport.hardGates).map(([gate, result]) => [gate, result.status])))
  assert.deepEqual(slim.data.qaReport.awaitingOwner ?? { sameAs: 'data.awaitingOwner' }, { ...(full.data.qaReport.awaitingOwner ? { count: full.data.qaReport.awaitingOwner.length } : {}), sameAs: 'data.awaitingOwner' })
  // What the skills tell the agent to read stays whole.
  for (const key of ['revision', 'ownerDecisions', 'inputReport', 'missingMediaSlots', 'truthGate']) assert.deepEqual(slim.data[key], full.data[key], key)
  // The owner list loses only what repeats; the pictures keep candidate, page, size and path.
  assert.deepEqual(slim.data.awaitingOwner?.map(({ candidateId, route, high, low }) => ({ candidateId, route, high, low })),
    full.data.awaitingOwner?.map(({ candidateId, route, high, low }) => ({ candidateId, route, high, low })))
  // The verdict leads and the long lists come last, so a cut answer loses the least useful part.
  const keys = Object.keys(slim.data)
  assert.equal(keys[0], 'verdict')
  assert.deepEqual(keys.slice(-2).filter((key) => ['awaitingOwner', 'screenshots'].includes(key)), keys.slice(-2).filter((key) => ['awaitingOwner', 'screenshots'].includes(key)))
  assert.equal(slim.data.verdict.qaStatus, full.data.qaReport.status)
  assert.deepEqual(Object.keys(slim).slice(0, 4), ['ok', 'summary', 'nextAction', 'blockers'])
  assert.deepEqual(slim.data.qaReport.blockingReasons, full.data.qaReport.blockingReasons)
  assert.deepEqual(slim.blockers, full.blockers)
  assert.deepEqual(slim.data.project.pages.map(({ route }) => route), ['/'])
  assert.deepEqual(slim.data.project.designed, { a: { concept: 'Warm paper', pages: ['/'] } })
  assert.ok(JSON.stringify(slim).length < JSON.stringify(full).length / 3, 'the trimmed answer is a fraction of the full one')
  assert.equal(agentView(full, { SITEBREW_FULL_RESULT: '1' }), full)
  // An answer without a project model (preflight, deploy, studio) passes through untouched.
  const other = { ok: true, summary: 's', nextAction: 'n', data: { revision: 1 }, blockers: [] }
  assert.equal(agentView(other, {}), other)
}))

test('the MCP server hands out the trimmed answer unless the full one is asked for', () => withTemp((projectDir) => {
  const before = process.env.SITEBREW_FULL_RESULT
  process.env.SITEBREW_FULL_RESULT = ''
  return withMcp({}, async ({ request, call }) => {
    await request('initialize', { protocolVersion: '2024-11-05' })
    const { data: { projectId } } = await call('preflight', { projectDir, checkBrowser: false })
    const composed = await call('compose_candidates', composeArgs(projectId))
    assert.equal(composed.ok, true)
    assert.equal(composed.data.ir, undefined)
    assert.equal(composed.data.candidates, undefined)
    assert.equal(composed.data.revision, 1)
    assert.ok(composed.data.project.pages.length)
    assert.ok(composed.data.omitted.why.includes('SITEBREW_FULL_RESULT'))
  }).finally(() => { if (before === undefined) delete process.env.SITEBREW_FULL_RESULT; else process.env.SITEBREW_FULL_RESULT = before })
}))
