import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { callTool } from '../src/cli/facade.mjs'
import { candidateDistances } from '../src/core/grammar.mjs'
import { SCHEMA_VERSION } from '../src/core/ir.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { StudioManager } from '../src/studio/server.mjs'
import { assertPortClosed, composeArgs, packageDir, withTemp } from './helpers.mjs'

test('full post-deploy living lifecycle stays within v1.0 SLA budgets', async (t) => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const studioManager = new StudioManager()
  const url = 'https://v1-bench.pages.dev'
  const target = 'cloudflare-pages'
  const visibility = 'production'
  let deploymentCount = 0
  const context = {
    studioManager,
    env: { SITEBREW_CLOUDFLARE_PROJECT: 'v1-bench', SITEBREW_CLOUDFLARE_PRODUCTION_BRANCH: 'main' },
    deploy: {
      runner: async (command, args, { cwd, env }) => {
        const out = join(cwd, 'out')
        if (command === 'npm' && args[0] === 'install') return
        if (command === 'npm' && args[0] === 'run') {
          assert.deepEqual(args, ['run', 'build'])
          mkdirSync(out)
          writeFileSync(join(out, 'index.html'), '<h1>오늘의 공예</h1>')
          return
        }
        assert.equal(command, 'wrangler')
        assert.deepEqual(args, ['pages', 'deploy', out, '--project-name', 'v1-bench', '--branch', 'main'])
        assert.equal(env.WRANGLER_OUTPUT_FILE_PATH, join(cwd, '.sitebrew-wrangler.ndjson'))
        writeFileSync(env.WRANGLER_OUTPUT_FILE_PATH, JSON.stringify({ type: 'pages-deploy', version: 1,
          pages_project: 'v1-bench', url, deployment_id: `dep-${++deploymentCount}` }) + '\n')
        return { stdout: '', stderr: '' }
      },
    },
  }
  const call = (name, args) => callTool('sitebrew_' + name, args, registry, context)
  const run = async (name, args) => {
    const result = await call(name, args)
    assert.equal(result.ok, true, `${name}: ${result.summary} ${JSON.stringify(result.blockers)}`)
    return result.data
  }
  const readManifest = () => JSON.parse(readFileSync(join(root, '.sitebrew', 'project.json'), 'utf8'))

  let studio
  try {
    const previewStarted = performance.now()
    const { projectId } = await run('preflight', { projectDir: root, checkBrowser: false })
    const { ir, revision, tokenDeltaMetrics: { ratio }, qaReport } = await run('compose_candidates', composeArgs(projectId))
    assert.equal(ir.schemaVersion, SCHEMA_VERSION)
    assert.ok(ratio <= 0.30, `delta ratio: ${ratio}`)
    for (const [pair, { diffAxes }] of Object.entries(candidateDistances(ir.candidates, ir.brand.mode))) {
      assert.ok(diffAxes.filter((axis) => axis !== 'mode').length >= 2, pair + ' needs two non-mode axes')
    }
    studio = await run('studio_open', { projectId, mode: 'compare' })
    const previews = await Promise.all(['a', 'b', 'c'].map(async (candidate) => {
      const response = await fetch(`${studio.previewOrigin}/preview/${candidate}/`, { signal: AbortSignal.timeout(5000) })
      assert.equal(response.status, 200)
      return response.text()
    }))
    const warmPreviewMs = performance.now() - previewStarted
    assert.match(previews[0], /오늘의 공예/)
    assert.match(previews[1], /손으로 만드는 하루/)
    assert.match(previews[2], /오늘의 공예/)
    assert.match(previews[0], /<html[^>]*data-sb-theme="light"/)
    assert.match(previews[2], /<html[^>]*data-sb-theme="dark"/)
    for (const [index, id] of ['a', 'b', 'c'].entries()) {
      assert.ok(previews[index].includes('data-sb-topology="' + ir.candidates[id].heroTopology + '"'))
    }
    assert.ok(warmPreviewMs <= 15000, `warm preview: ${warmPreviewMs} ms`)
    const themePreview = await fetch(studio.previewOrigin + '/preview/c/')
    const csp = themePreview.headers.get('content-security-policy')
    assert.match(csp, /style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com https:\/\/cdn\.jsdelivr\.net/)
    assert.match(csp, /font-src 'self' data: https:\/\/fonts\.gstatic\.com https:\/\/cdn\.jsdelivr\.net/)
    const nonce = /script-src 'nonce-([^']+)'/.exec(csp)[1]
    const scripts = [...(await themePreview.text()).matchAll(/<script[^>]*>/g)]
    assert.ok(scripts.length >= 3)
    assert.ok(scripts.every(([tag]) => tag.includes('nonce="' + nonce + '"')))
    for (const mode of ['light', 'dark']) {
      const texture = await fetch(studio.previewOrigin + '/textures/glass-grain-' + mode + '.webp')
      assert.equal(texture.headers.get('content-type'), 'image/webp')
      assert.equal(Buffer.from(await texture.arrayBuffer()).toString('ascii', 8, 12), 'WEBP')
    }

    assert.notEqual(qaReport.status, 'blocked', JSON.stringify(qaReport.hardGates))
    assert.equal(qaReport.hardGates.candidateDistance.status, 'pass')
    assert.equal(qaReport.hardGates.truthGate.status, 'pass')
    const compile = (expectedRevision) => run('compile', { projectId, expectedRevision, outputMode: 'static', siteUrl: url, acceptDefaultCandidate: true })
    const deploy = async (expectedRevision) => {
      const { approvalId, artifactHash } = await run('deploy_prepare', { projectId, expectedRevision, target, visibility })
      return run('deploy_execute', { projectId, approvalId, target, visibility, artifactHash })
    }

    const compileStarted = performance.now()
    const compiled = await compile(revision)
    const compileMs = performance.now() - compileStarted
    for (const path of ['app/page.tsx', 'app/sitemap.ts', 'app/robots.ts', 'public/og-card.svg']) {
      assert.ok(existsSync(join(root, path)), path)
    }
    const page = readFileSync(join(root, 'app', 'page.tsx'), 'utf8')
    assert.ok(page.includes('"canonical":"https://v1-bench.pages.dev/"'))
    assert.ok(page.includes('"images":["https://v1-bench.pages.dev/og-card.svg"]'))
    assert.equal(readManifest().handoff.optbrew.readyForAudit, true)
    assert.ok(!existsSync(join(root, 'public', 'llms.txt')))
    assert.ok(!existsSync(join(root, 'app', 'llms.txt')))
    const first = await deploy(compiled.revision)
    assert.equal(first.deploymentId, 'dep-1')
    assert.equal(first.url, url)
    const firstReceipt = readManifest().lastDeploy
    assert.equal(firstReceipt.deployId, first.deployId)

    const reviseStarted = performance.now()
    const { controlOrigin, sessionToken, csrfNonce } = studioManager.get(projectId)
    const pinResponse = await fetch(controlOrigin + '/api/pins', {
      method: 'POST', signal: AbortSignal.timeout(5000),
      headers: { Origin: controlOrigin, 'Content-Type': 'application/json',
        'X-Sitebrew-Nonce': csrfNonce, 'X-Sitebrew-Token': sessionToken },
      body: JSON.stringify({ candidateId: 'a', pageId: 'home', sectionId: 'hero', elementId: 'headline',
        baseRevision: compiled.revision, note: 'Lock the hero copy', locked: true }),
    })
    assert.equal(pinResponse.status, 201)
    const { pin } = await pinResponse.json()
    const revised = await run('revise', { projectId, mode: 'L1', expectedRevision: compiled.revision,
      payload: { brand: { name: '솔빛 공예관' } } })
    assert.equal(revised.ir.brand.name, '솔빛 공예관')
    const heroEdit = { projectId, mode: 'L1', expectedRevision: revised.revision,
      payload: { sections: { hero: { props: { headline: '내일의 공예' } } } } }
    const beforeConflict = registry.readProject(root)
    const conflict = await call('revise', heroEdit)
    assert.equal(conflict.ok, false)
    assert.deepEqual(conflict.blockers, [{ code: 'PIN_CONFLICT' }])
    assert.deepEqual(conflict.data.pinIds, [pin.pinId])
    assert.deepEqual(registry.readProject(root), beforeConflict)
    const acknowledged = await run('revise', { ...heroEdit, payload: { ...heroEdit.payload, ackPinIds: [pin.pinId] } })
    const reviseMs = performance.now() - reviseStarted
    assert.equal(acknowledged.ir.sections.hero.props.headline, '내일의 공예')

    const recompiled = await compile(acknowledged.revision)
    const second = await deploy(recompiled.revision)
    assert.equal(second.deploymentId, 'dep-2')
    assert.equal(second.url, url)
    const manifest = readManifest()
    assert.equal(manifest.deployments.length, 2)
    assert.deepEqual(manifest.deployments, [firstReceipt, manifest.lastDeploy])
    assert.equal(manifest.lastDeploy.deployId, second.deployId)
    assert.equal(manifest.lastDeploy.deploymentId, 'dep-2')
    const revisions = [revision, first.expectedRevision, revised.revision, acknowledged.revision, second.expectedRevision]
    assert.ok(revisions.every((value, index) => index === 0 || value > revisions[index - 1]), String(revisions))
    assert.equal(manifest.revision, second.expectedRevision)
    assert.equal(manifest.handoff.optbrew.readyForAudit, true)
    assert.equal(manifest.handoff.optbrew.brandEntity.name, '솔빛 공예관')
    assert.deepEqual((await run('pins_list', { projectId })).pins,
      [{ ...pin, status: 'acked', appliedRevision: acknowledged.revision }])

    const skillsDir = resolve(packageDir, '..', '..', 'plugins', 'sitebrew', 'skills')
    let skillsBytes = 0
    if (existsSync(skillsDir)) {
      const skills = readdirSync(skillsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory())
        .map(({ name }) => name).sort()
      assert.deepEqual(skills, ['deliver', 'new', 'revise'])
      skillsBytes = skills.reduce((total, name) => {
        const text = readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8').replaceAll('\r\n', '\n')
        assert.ok(text.split('\n').length <= 180, `${name} SKILL.md lines > 180`)
        const desc = /^---\nname:\s*\S+\ndescription:\s*([^\n]+)\n---\n/.exec(text)?.[1] ?? ''
        assert.ok(desc.length > 0 && desc.length <= 450, `${name} SKILL.md description length: ${desc.length}`)
        return total + Buffer.byteLength(text)
      }, 0)
      assert.ok(skillsBytes <= 18432, `skill bytes: ${skillsBytes}`)
    }
    t.diagnostic(`[BENCHMARK] platform=${process.platform} node=${process.version} warm_preview_ms=${Math.round(warmPreviewMs)} delta_ratio=${ratio.toFixed(3)} compile_ms=${Math.round(compileMs)} post_deploy_revise_ms=${Math.round(reviseMs)} deployments=2 skills_bytes=${skillsBytes}`)
  } finally {
    await studioManager.closeAll()
  }
  assert.equal(studioManager.get(studio.projectId), undefined)
  await Promise.all([assertPortClosed(studio.controlUrl), assertPortClosed(studio.previewOrigin)])
}))
