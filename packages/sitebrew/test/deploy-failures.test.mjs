import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { compileSiteToNextjs } from '../src/compiler/nextjs.mjs'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { ProjectRegistry, errorWithCode } from '../src/core/project.mjs'
import { executeDeploy, prepareDeploy } from '../src/deploy/gate.mjs'
import { executable, failureKind, runCommand } from '../src/deploy/runner.mjs'
import { composeArgs, withTemp } from './helpers.mjs'

function fixture(projectDir) {
  const registry = new ProjectRegistry()
  const project = registry.registerProject({ projectDir })
  const ir = composeSiteIRFromBrief({ ...composeArgs(project.projectId), contentCore: { headline: 'Kiln workshop' } })
  registry.commitRevision({ projectRoot: project.projectRoot, expectedRevision: 0, nextIR: ir })
  const options = { ...project, registry, nodeVersion: '24.13.0', env: {} }
  const result = compileSiteToNextjs({ ...options, expectedRevision: 1, outputMode: 'static' })
  assert.equal(result.ok, true)
  return { ...options, expectedRevision: result.data.revision }
}
const receipt = (approval) => ({ approvalId: approval.data.approvalId, confirmation: approval.data })
const first = (result) => result.blockers[0]
const failed = (code, details) => errorWithCode(code, 'x', details)

test('a failed command is named by kind and never quotes the provider\'s own words', async () => {
  assert.equal(failureKind({ killed: true }), 'timeout')
  assert.equal(failureKind({ stderr: 'Error: 401 Unauthorized' }), 'auth')
  assert.equal(failureKind({ stderr: 'Error: Your token has expired' }), 'auth')
  assert.equal(failureKind({ stderr: 'HTTP 429 Too many requests' }), 'limit')
  assert.equal(failureKind({ stderr: 'getaddrinfo ENOTFOUND api.vercel.com' }), 'network')
  assert.equal(failureKind({ stderr: 'something else broke' }), 'failed')
  const env = { PATH: process.env.PATH }
  const refused = await runCommand('node', ['-e', 'console.error("token sk_live_SECRET123 401 Unauthorized");process.exit(1)'], { cwd: process.cwd(), env }).catch((error) => error)
  assert.equal(refused.code, 'DEPLOY_AUTH_FAILED')
  assert.doesNotMatch(JSON.stringify({ message: refused.message, details: refused.details }), /SECRET123|Unauthorized/)
  const slow = await runCommand('node', ['-e', 'setTimeout(()=>{},5000)'], { cwd: process.cwd(), env, timeout: 300 }).catch((error) => error)
  assert.equal(slow.code, 'DEPLOY_COMMAND_TIMEOUT')
})

test('an expired login stops before anything is uploaded and says nothing is live', () => withTemp(async (root) => {
  const options = { ...fixture(root), env: { VERCEL_ORG_ID: 'team_sitebrew', VERCEL_PROJECT_ID: 'prj_sitebrew' } }
  const prepared = prepareDeploy({ ...options, target: 'vercel' })
  const runner = async (file, args) => { if (args[0] === 'whoami') throw failed('DEPLOY_AUTH_FAILED'); assert.fail('no upload after a failed login') }
  const result = await executeDeploy({ ...options, ...receipt(prepared), runner })
  assert.equal(first(result).code, 'VERCEL_LOGIN_REQUIRED')
  assert.equal(first(result).published, 'no')
  assert.match(first(result).next, /nothing is live/i)
}))

test('a build that fails says nothing was uploaded, and the retry after the fix goes through', () => withTemp(async (root) => {
  const env = { SITEBREW_CLOUDFLARE_PROJECT: 'kiln-site', SITEBREW_CLOUDFLARE_PRODUCTION_BRANCH: 'main' }
  const options = { ...fixture(root), env }
  let broken = true
  const runner = async (file, args, { cwd }) => {
    if (file === 'npm' && args[0] === 'run') {
      if (broken) throw failed('DEPLOY_COMMAND_FAILED', { command: 'npm' })
      mkdirSync(join(cwd, 'out'), { recursive: true })
      writeFileSync(join(cwd, 'out/index.html'), '<!doctype html><html lang="en"><title>Kiln</title><h1>Kiln workshop</h1>')
    }
    if (file === 'wrangler') return { stdout: 'https://kiln-site.pages.dev', stderr: '' }
    return { stdout: '', stderr: '' }
  }
  const result = await executeDeploy({ ...options, ...receipt(prepareDeploy({ ...options, target: 'cloudflare-pages', visibility: 'shared-preview' })), runner })
  assert.equal(first(result).code, 'DEPLOY_BUILD_FAILED')
  assert.equal(first(result).step, 'build')
  assert.equal(first(result).published, 'no')
  assert.equal(options.registry.readProject(root).manifest.lastDeploy.status, 'failed')
  broken = false
  const retried = await executeDeploy({ ...options, ...receipt(prepareDeploy({ ...options, target: 'cloudflare-pages', visibility: 'shared-preview' })), runner })
  assert.equal(retried.ok, true, retried.summary)
  assert.equal(retried.data.url, 'https://kiln-site.pages.dev')
}))

test('a deploy that hangs after the upload began says it may be live, names the deploy id, and needs a checked retry', () => withTemp(async (root) => {
  const options = { ...fixture(root), env: { VERCEL_ORG_ID: 'team_sitebrew', VERCEL_PROJECT_ID: 'prj_sitebrew' } }
  const hang = async (file, args) => {
    if (args[0] === 'whoami') return { stdout: 'owner', stderr: '' }
    if (args[0] === 'deploy') throw failed('DEPLOY_COMMAND_TIMEOUT', { command: 'vercel', reason: 'timeout' })
    return { stdout: 'no deployments', stderr: '' }
  }
  const result = await executeDeploy({ ...options, ...receipt(prepareDeploy({ ...options, target: 'vercel' })), runner: hang })
  const { code, published, next, deployId } = first(result)
  assert.equal(code, 'DEPLOY_COMMAND_TIMEOUT')
  assert.equal(published, 'unknown')
  assert.match(next, new RegExp('deploy id ' + deployId))
  assert.match(next, /retryUnresolved true/)
  assert.equal(options.registry.readProject(root).manifest.lastDeploy.status, 'pending')
  // The provider shows nothing: a plain retry is refused with the recovery steps, the checked one goes through.
  const nothing = async (file, args) => args[0] === 'whoami' ? { stdout: 'owner', stderr: '' } : args[0] === 'deploy' ? { stdout: 'https://kiln.vercel.app', stderr: '' } : { stdout: 'no deployments', stderr: '' }
  const plain = await executeDeploy({ ...options, ...receipt(prepareDeploy({ ...options, target: 'vercel' })), runner: nothing })
  assert.equal(first(plain).code, 'DEPLOY_RECOVERY_REQUIRED')
  const checked = await executeDeploy({ ...options, ...receipt(prepareDeploy({ ...options, target: 'vercel' })), runner: nothing, retryUnresolved: true })
  assert.equal(checked.ok, true, checked.summary)
  assert.equal(checked.data.url, 'https://kiln.vercel.app')
}))

test('a first-time owner is told where to get what is missing: the CLI, the Vercel ids, the Cloudflare branch', () => withTemp(async (root) => {
  const missing = (command) => { try { executable(command, [], { PATH: '/nonexistent-path' }) } catch (error) { return error } }
  assert.match(missing('vercel').message, /npm install -g vercel/)
  assert.equal(missing('vercel').details.command, 'vercel')
  assert.match(missing('cloudflared').message, /developers\.cloudflare\.com/)
  const noIds = { ...fixture(root), env: {} }
  const result = await executeDeploy({ ...noIds, ...receipt(prepareDeploy({ ...noIds, target: 'vercel' })), runner: async () => assert.fail('nothing runs without the ids') })
  assert.equal(first(result).code, 'VERCEL_PROJECT_REQUIRED')
  assert.match(result.summary, /vercel link.*project\.json/)
  assert.equal(first(result).published, 'no')
}))
