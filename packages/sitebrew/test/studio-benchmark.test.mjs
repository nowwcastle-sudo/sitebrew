import assert from 'node:assert/strict'
import test from 'node:test'
import { callTool } from '../src/cli/facade.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { StudioManager } from '../src/studio/server.mjs'
import { composeArgs, withTemp } from './helpers.mjs'

test('warm candidate comparison stays below 15 seconds and the delta budget', async (t) => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  const studioManager = new StudioManager()
  try {
    const started = performance.now()
    const composed = await callTool('sitebrew_compose_candidates', composeArgs(projectId), registry)
    assert.equal(composed.ok, true)
    const { ratio } = composed.data.tokenDeltaMetrics
    assert.ok(ratio <= 0.30, 'delta ratio: ' + ratio)
    const studio = await callTool('sitebrew_studio_open', { projectId, mode: 'compare' }, registry, { studioManager })
    assert.equal(studio.ok, true)
    const html = await Promise.all(['a', 'b', 'c'].map(async (candidate) => {
      const page = await fetch(studio.data.previewOrigin + '/preview/' + candidate + '/', { signal: AbortSignal.timeout(5000) })
      assert.equal(page.status, 200)
      return page.text()
    }))
    assert.match(html[0], /오늘의 공예/)
    assert.match(html[1], /손으로 만드는 하루/)
    assert.match(html[2], /오늘의 공예/)
    const elapsed = performance.now() - started
    assert.ok(elapsed < 15000, 'elapsed milliseconds: ' + elapsed)
    t.diagnostic('Three previews: ' + Math.round(elapsed) + ' ms; delta ratio: ' + ratio.toFixed(3))
  } finally {
    await studioManager.closeAll()
  }
  assert.equal(studioManager.get(projectId), undefined)
}))
