import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { compileSiteToNextjs } from '../src/compiler/nextjs.mjs'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { DeploySession, executeDeploy, prepareDeploy } from '../src/deploy/gate.mjs'
import { DEPLOY_TARGETS } from '../src/deploy/types.mjs'
import { startStudioServer } from '../src/studio/server.mjs'
import { assertPortClosed, composeArgs, withTemp } from './helpers.mjs'

function fixture(projectDir, { outputMode = 'static', core } = {}) {
  const registry = new ProjectRegistry()
  const project = registry.registerProject({ projectDir })
  const ir = composeSiteIRFromBrief({ ...composeArgs(project.projectId), contentCore: {
    headline: 'Kiln workshop', ...core,
  } })
  registry.commitRevision({ projectRoot: project.projectRoot, expectedRevision: 0, nextIR: ir })
  const options = { ...project, registry, nodeVersion: '24.13.0', env: {} }
  const result = compileSiteToNextjs({ ...options, expectedRevision: 1, outputMode })
  assert.equal(result.ok, true)
  return { ...options, expectedRevision: result.data.revision }
}

const receipt = (approval) => ({ approvalId: approval.data.approvalId, confirmation: approval.data })
const read = (root, path) => readFileSync(join(root, path), 'utf8')
const firstBlocker = (result) => result.blockers[0]?.code

for (const [target, config] of Object.entries(DEPLOY_TARGETS)) {
  test('approval and adapter receipt for ' + target, () => withTemp(async (root) => {
    const options = fixture(root)
    const prepared = prepareDeploy({ ...options, target })
    assert.equal(prepared.ok, true, prepared.summary)
    const { approvalId, artifactHash, visibility } = prepared.data
    assert.match(approvalId, /^[0-9a-f]{64}$/)
    assert.match(artifactHash, /^[0-9a-f]{64}$/)
    assert.equal(visibility, config.visibilities[0])
    assert.equal(prepareDeploy({ ...options, target }).data.artifactHash, artifactHash)
    assert.equal(firstBlocker(await executeDeploy({ ...options, approvalId })), 'APPROVAL_CONFIRMATION_REQUIRED')
    const result = await executeDeploy({ ...options, ...receipt(prepared), dryRun: true })
    assert.equal(result.ok, true, result.summary)
    assert.equal(result.data.status, config.resultType)
    const { manifest } = options.registry.readProject(root)
    assert.equal(manifest.adapterId, target)
    assert.equal(manifest.lastDeploy.artifactHash, artifactHash)
    assert.equal(manifest.handoff.optbrew.readyForAudit, true)
    if (target === 'github-pages') {
      const workflow = read(root, '.github/workflows/deploy-pages.yml')
      const actions = [...workflow.matchAll(/uses: actions\/[^@]+@(\S+)/g)]
      assert.equal(actions.length, 4)
      for (const [, pin] of actions) assert.match(pin, /^[0-9a-f]{40}$/)
    }
    if (target === 'netlify') assert.match(read(root, 'netlify.toml'), /publish = "out"/)
    if (target === 'aws') assert.ok(existsSync(join(root, 'amplify.yml')) && existsSync(join(root, 'deploy/aws-s3-cloudfront.json')))
    if (target === 'docker') assert.match(read(root, 'Dockerfile'), /FROM nginxinc.*\nCOPY --from=build \/app\/out/)
    assert.equal(firstBlocker(await executeDeploy({ ...options, ...receipt(prepared), dryRun: true })), 'APPROVAL_ALREADY_USED')
  }))
}

test('external previews and production require Truth Gate; local Docker names the preview restriction', () =>
  withTemp(async (root) => {
    const options = fixture(root, { core: { headline: 'TODO replace this' } })
    for (const [target, visibility] of [['instant-share', 'shared-preview'], ['vercel', 'production'],
      ['cloudflare-pages', 'shared-preview'], ['cloudflare-pages', 'production'], ['docker', 'production']]) {
      assert.equal(firstBlocker(prepareDeploy({ ...options, target, visibility })), 'TRUTH_PLACEHOLDER_TEXT')
    }
    const local = prepareDeploy({ ...options, target: 'docker', visibility: 'local' })
    assert.equal(local.data.warnings[0].code, 'LOCAL_PREVIEW_ONLY')
    assert.equal((await executeDeploy({ ...options, ...receipt(local), dryRun: true })).ok, true)
    assert.equal(options.registry.readProject(root).manifest.handoff.optbrew.readyForAudit, false)
  }))

test('deploy catches hash changes and revision changes before calling an adapter', () => withTemp(async (root) => {
  const options = fixture(root)
  const prepared = prepareDeploy({ ...options, target: 'vercel' })
  const path = 'lib/site-model.json'
  const original = read(root, path)
  writeFileSync(join(root, path), original + ' ')
  const runner = () => assert.fail('Provider runner must stay idle')
  assert.equal(firstBlocker(await executeDeploy({ ...options, ...receipt(prepared), runner })), 'APPROVAL_HASH_MISMATCH')
  writeFileSync(join(root, path), original)
  const compiled = compileSiteToNextjs({ ...options, outputMode: 'static' })
  assert.equal(compiled.ok, true)
  assert.equal(firstBlocker(await executeDeploy({ ...options, ...receipt(prepared), runner })), 'REVISION_CONFLICT')
}))

test('Studio confirms a persisted approval, including revision, visibility and artifact hash', () =>
  withTemp(async (root) => {
    const options = fixture(root)
    const prepared = prepareDeploy({ ...options, target: 'docker' })
    const { approvalId, expectedRevision, target, visibility, artifactHash } = prepared.data
    const studio = await startStudioServer(options)
    const send = (body, nonce = studio.csrfNonce) => fetch(studio.controlOrigin + '/api/deploy/approve', {
      method: 'POST', headers: { Origin: studio.controlOrigin, 'Content-Type': 'application/json',
        'X-Sitebrew-Nonce': nonce, 'X-Sitebrew-Token': studio.sessionToken },
      signal: AbortSignal.timeout(5000), body: JSON.stringify(body),
    }).then(async (res) => ({ status: res.status, result: await res.json() }))
    const body = { approvalId, expectedRevision, target, visibility, artifactHash }
    try {
      assert.equal((await send(body, 'not-the-nonce')).status, 403)
      assert.equal((await send({ ...body, visibility: 'production' })).result.code, 'APPROVAL_CONFIRMATION_MISMATCH')
      const response = await send(body)
      assert.equal(response.status, 200)
      assert.equal(response.result.approval.confirmedInStudio, true)
    } finally {
      await studio.close()
    }
    await assertPortClosed(studio.controlOrigin)
    await assertPortClosed(studio.previewOrigin)
    assert.equal(JSON.parse(read(root, '.sitebrew/approvals.json'))[0].confirmedInStudio, true)
    assert.equal((await executeDeploy({ ...options, approvalId })).data.status, 'exported')
  }))

test('interrupted Vercel deployment reconciles via remote metadata before a second upload', () =>
  withTemp(async (root) => {
    const options = { ...fixture(root), env: { VERCEL_ORG_ID: 'team_sitebrew', VERCEL_PROJECT_ID: 'prj_sitebrew' } }
    const original = prepareDeploy({ ...options, target: 'vercel' })
    const commands = []
    const runner = async (file, args, { cwd }) => {
      assert.equal(file, 'vercel')
      assert.ok(!existsSync(join(cwd, '.sitebrew/approvals.json')))
      commands.push(args[0])
      const { manifest } = options.registry.readProject(root)
      assert.equal(manifest.lastDeploy.status, 'pending')
      assert.ok(JSON.parse(read(root, '.sitebrew/approvals.json')).some(({ used }) => used))
      if (args[0] === 'whoami') return { stdout: 'sitebrew-user\n', stderr: '' }
      if (args[0] === 'deploy') {
        assert.ok(args.includes('--prod'))
        assert.ok(args.includes('sitebrewDeployId=' + manifest.lastDeploy.deployId))
        throw Object.assign(new Error('Connection closed during upload.'), { code: 'DEPLOY_COMMAND_FAILED' })
      }
      assert.ok(args.includes('sitebrewDeployId=' + manifest.lastDeploy.deployId))
      return { stdout: 'https://launch-site.vercel.app', stderr: '' }
    }
    assert.equal(firstBlocker(await executeDeploy({ ...options, ...receipt(original), runner })), 'DEPLOY_COMMAND_FAILED')
    assert.equal(firstBlocker(await executeDeploy({ ...options, ...receipt(original), runner })), 'APPROVAL_ALREADY_USED')
    const retry = prepareDeploy({ ...options, target: 'vercel' })
    const recovered = await executeDeploy({ ...options, ...receipt(retry), runner })
    assert.equal(recovered.data.recovered, true)
    assert.equal(recovered.data.url, 'https://launch-site.vercel.app')
    assert.deepEqual(commands, ['whoami', 'deploy', 'list'])
    assert.equal(options.registry.readProject(root).manifest.handoff.optbrew.siteUrl, recovered.data.url)
  }))

test('an in-flight deployment prevents a simultaneous approval from starting another adapter', () =>
  withTemp(async (root) => {
    const options = fixture(root)
    const first = prepareDeploy({ ...options, target: 'vercel' })
    const second = prepareDeploy({ ...options, target: 'vercel' })
    let release
    const waiting = new Promise((resolve) => { release = resolve })
    const adapters = { vercel: { deploy: async () => { await waiting; return { status: 'deployed' } } } }
    const current = executeDeploy({ ...options, ...receipt(first), adapters })
    try {
      assert.equal(firstBlocker(await executeDeploy({ ...options, ...receipt(second), adapters })), 'DEPLOY_IN_PROGRESS')
    } finally {
      release()
      assert.equal((await current).ok, true)
    }
  }))

test('host capability gate blocks static-only targets before any server publication', () => withTemp(async (root) => {
  const options = fixture(root, { outputMode: 'server' })
  for (const target of ['cloudflare-pages', 'github-pages', 'netlify']) {
    assert.equal(firstBlocker(prepareDeploy({ ...options, target })), 'TARGET_UNSUPPORTED_FOR_SERVER')
  }
  assert.equal(firstBlocker(prepareDeploy({ ...options, target: 'docker', nodeVersion: '22.12.0' })), 'SERVER_REQUIRES_NODE_24_13')
  const docker = prepareDeploy({ ...options, target: 'docker' })
  assert.equal((await executeDeploy({ ...options, ...receipt(docker) })).data.status, 'exported')
  assert.match(read(root, 'Dockerfile'), /node:24\.13\.0-bookworm-slim/)
}))

function mockBuild(cwd, content) {
  const out = join(cwd, 'out')
  mkdirSync(out)
  writeFileSync(join(out, 'index.html'), content)
}

test('Cloudflare and Netlify publish an isolated, inspected static export via injected commands', () =>
  withTemp(async (root) => {
    const options = { ...fixture(root), env: { SITEBREW_CLOUDFLARE_PROJECT: 'workshop',
      SITEBREW_CLOUDFLARE_PRODUCTION_BRANCH: 'main', NETLIFY_SITE_ID: 'site-123' } }
    writeFileSync(join(root, '.env'), 'PRIVATE_CONFIG=local-only')
    for (const target of ['cloudflare-pages', 'netlify']) {
      const commands = []
      const runner = async (command, args, { cwd }) => {
        assert.ok(!existsSync(join(cwd, '.env')))
        assert.notEqual(cwd, root)
        commands.push(command)
        if (command === 'npm' && args[0] === 'run') mockBuild(cwd, '<h1>Workshop</h1>')
        if (command === 'wrangler') {
          assert.deepEqual(args.slice(-2), ['--branch', 'sitebrew-preview'])
          return { stdout: 'https://preview.workshop.pages.dev', stderr: '' }
        }
        if (command === 'netlify') {
          assert.ok(!args.includes('--prod'))
          return { stdout: '{"deploy_url":"https://site-123.netlify.app"}' }
        }
      }
      const prepared = prepareDeploy({ ...options, target, visibility: 'shared-preview' })
      const result = await executeDeploy({ ...options, ...receipt(prepared), runner })
      assert.equal(result.data?.status, 'deployed', result.summary)
      assert.deepEqual(commands, ['npm', 'npm', target === 'netlify' ? 'netlify' : 'wrangler'])
    }
    const prepared = prepareDeploy({ ...options, target: 'cloudflare-pages' })
    const runner = async (command, args, { cwd }) => {
      assert.equal(command, 'npm')
      if (args[0] === 'run') mockBuild(cwd, '<h1>TODO</h1>')
    }
    assert.equal(firstBlocker(await executeDeploy({ ...options, ...receipt(prepared), runner })), 'TRUTH_GATE_BLOCKED')
  }))

test('instant-share owns only the exported site and closes its origin and tunnel when the session ends', () =>
  withTemp(async (root) => {
    const options = fixture(root)
    const approval = prepareDeploy({ ...options, target: 'instant-share' })
    const session = new DeploySession()
    let origin, tunnelClosed = false, expire
    const expired = new Promise((resolve) => { expire = resolve })
    const startTunnel = async (url) => {
      origin = url
      const home = await fetch(url + '/', { signal: AbortSignal.timeout(3000) })
      assert.match(await home.text(), /Workshop/)
      const denied = await fetch(url + '/.sitebrew/approvals.json', { signal: AbortSignal.timeout(3000) })
      assert.equal(denied.status, 404)
      await denied.text()
      return { url: 'https://workshop-preview.trycloudflare.com', closed: expired,
        close: async () => { tunnelClosed = true; expire() } }
    }
    try {
      const result = await executeDeploy({ ...options, ...receipt(approval), session, startTunnel,
        runner: async (command, args, { cwd }) => { if (args[0] === 'run') mockBuild(cwd, '<h1>Workshop</h1>') } })
      assert.equal(result.data?.status, 'temporary', result.summary)
    } finally {
      await session.closeAll()
    }
    assert.equal(tunnelClosed, true)
    await assertPortClosed(origin)
  }))

function interrupted(extra = {}) {
  let attempts = 0
  return { ...extra, deploy: async (options) => {
    options.markRemoteStarted('remote-site')
    if (attempts++ === 0) throw new Error('Connection closed during upload.')
    return { status: 'deployed', remoteProjectId: 'remote-site', url: 'https://site.pages.dev' }
  } }
}

test('an interrupted upload to a provider that keeps one deployment per upload can simply be retried', () => withTemp(async (root) => {
  const options = fixture(root)
  const adapters = { 'cloudflare-pages': interrupted({ redeploySafe: true }) }
  const first = prepareDeploy({ ...options, target: 'cloudflare-pages' })
  assert.equal((await executeDeploy({ ...options, ...receipt(first), adapters })).ok, false)
  assert.equal(options.registry.readProject(root).manifest.lastDeploy.status, 'pending')
  const retry = prepareDeploy({ ...options, target: 'cloudflare-pages' })
  const done = await executeDeploy({ ...options, ...receipt(retry), adapters })
  assert.equal(done.data.status, 'deployed')
}))

test('an unverifiable interrupted deployment stays blocked until the owner checks the provider and says so', () => withTemp(async (root) => {
  const options = fixture(root)
  const adapters = { vercel: interrupted() }
  assert.equal((await executeDeploy({ ...options, ...receipt(prepareDeploy({ ...options, target: 'vercel' })), adapters })).ok, false)
  const blocked = await executeDeploy({ ...options, ...receipt(prepareDeploy({ ...options, target: 'vercel' })), adapters })
  assert.equal(firstBlocker(blocked), 'DEPLOY_RECOVERY_REQUIRED')
  assert.match(blocked.summary, /retryUnresolved true/)
  const done = await executeDeploy({ ...options, ...receipt(prepareDeploy({ ...options, target: 'vercel' })), adapters, retryUnresolved: true })
  assert.equal(done.data.status, 'deployed')
}))
