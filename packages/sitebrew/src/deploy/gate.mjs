import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isRecord, isRevision } from '../core/ir.mjs'
import { errorWithCode, projectRegistry } from '../core/project.mjs'
import { atomicWriteFileSafe, lstatIfPresent, readLocalInputFile, resolveSafeWritePath } from '../core/safe-path.mjs'
import { runTruthGate } from '../core/truth.mjs'
import { validateLaunchAddonPreflight } from '../compiler/launch-addon.mjs'
import { canonicalSiteUrl } from '../compiler/og-i18n.mjs'
import { craftRemediationFor } from '../qa/self-heal.mjs'
import { aws, docker } from './aws-docker.mjs'
import { cloudflare, cloudflareWorkers } from './cloudflare.mjs'
import { githubPages, netlify } from './git-pages.mjs'
import { instant } from './instant.mjs'
import { runCommand } from './runner.mjs'
import { DEPLOY_TARGETS } from './types.mjs'
import { vercel } from './vercel.mjs'

export const deployAdapters = { 'instant-share': instant, vercel, 'cloudflare-pages': cloudflare,
  'cloudflare-workers': cloudflareWorkers, 'github-pages': githubPages, netlify, aws, docker }

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const now = () => new Date().toISOString()
const approvalCode = /^[a-f0-9]{64}$/
const completedStatuses = ['deployed', 'temporary', 'exported']
const success = (summary, nextAction, data) => ({ ok: true, summary, nextAction, data, blockers: [] })
const withRemediation = (item) => isRecord(item) && typeof item.code === 'string' && !item.craft_remediation
  ? { ...item, craft_remediation: craftRemediationFor(item.code) }
  : item
const blocked = (summary, blockers, data = null) => {
  const mapped = Array.isArray(blockers) ? blockers.map(withRemediation) : []
  const firstRemediation = mapped.find((item) => item?.craft_remediation)?.craft_remediation
  const nextData = firstRemediation && isRecord(data) && !data.craft_remediation
    ? { ...data, craft_remediation: firstRemediation }
    : data
  return { ok: false, summary, nextAction: 'resolve_blockers', data: nextData, blockers: mapped }
}
const errorResult = (error, extra) => blocked(error.code ? error.message : 'Deployment failed.',
  [{ code: error.code ?? 'DEPLOY_FAILED', ...error.details, ...extra }])

function afterFailure({ remoteStarted, deployId, target, redeploySafe }) {
  if (!remoteStarted) {
    return { published: 'no', deployId,
      next: 'Nothing reached the provider, so nothing is live. Fix the cause named above, then sitebrew_deploy_prepare again, get a new yes, and execute.' }
  }
  return { published: 'unknown', deployId,
    next: `The upload to ${target} had started, so the site may already be live. Look at the provider's dashboard for deploy id ${deployId} before anything else. ` +
      (redeploySafe ? 'If it is not there, prepare and execute again: one upload is one deployment.'
        : 'If it is there, tell the owner the address and stop. If it is not, prepare again and execute with retryUnresolved true.') }
}

function targetFor(target, visibility, manifest) {
  if (!Object.hasOwn(DEPLOY_TARGETS, target)) throw errorWithCode('INVALID_DEPLOY_TARGET', 'Select a supported deployment target.')
  const config = DEPLOY_TARGETS[target]
  visibility ??= config.visibilities[0]
  if (!config.visibilities.includes(visibility)) throw errorWithCode('INVALID_VISIBILITY', 'This target does not support the requested visibility.')
  const supported = manifest.outputMode === 'server' ? config.supportsServer : config.supportsStatic
  if (!supported) throw errorWithCode('TARGET_UNSUPPORTED_FOR_SERVER', 'Choose Vercel, AWS or Docker for server output.',
    { recommendedTargets: ['vercel', 'aws', 'docker'] })
  return visibility
}

function assertProject({ ir, manifest }, { projectId, expectedRevision }) {
  if (!ir || !manifest || ir.projectId !== projectId) throw errorWithCode('UNKNOWN_PROJECT_ID', 'Register and compile this project first.')
  if (!isRevision(expectedRevision)) throw errorWithCode('INVALID_INPUT', 'Provide the expected compiled revision.')
  if (ir.revision !== expectedRevision) throw errorWithCode('REVISION_CONFLICT', `The project is at revision ${ir.revision}, not ${expectedRevision}. Compile again, then retry with expectedRevision ${ir.revision}.`,
    { currentRevision: ir.revision })
}

function artifact(projectRoot, manifest) {
  const compilation = manifest.compilation
  if (compilation?.revision !== manifest.revision || !Array.isArray(compilation.files) ||
      !['package.json', 'next.config.mjs', 'lib/site-model.json'].every((path) => compilation.files.includes(path))) {
    throw errorWithCode('COMPILED_OUTPUT_REQUIRED', 'Compile the current revision before preparing a deployment.')
  }
  const paths = [...new Set([...compilation.files, ...Object.entries(manifest.fileOwnership)
    .filter(([path, entry]) => entry.owner === 'custom' && path.startsWith('components/custom/')).map(([path]) => path)])].sort()
  const files = new Map()
  const entries = []
  const drift = []
  for (const path of paths) {
    const entry = Object.hasOwn(manifest.fileOwnership, path) ? manifest.fileOwnership[path] : undefined
    if (!entry || !/^(?:app\/|components\/|lib\/|public\/|workers\/|(?:package\.json|next\.config\.mjs|postcss\.config\.mjs|tsconfig\.json)$)/.test(path)) {
      throw errorWithCode('PROJECT_STATE_INVALID', 'Compiled output includes an unmanaged path.')
    }
    const file = resolveSafeWritePath(projectRoot, path)
    if (!lstatIfPresent(file)?.isFile()) throw errorWithCode('COMPILED_OUTPUT_MISSING', 'A compiled output file is missing.', { path })
    const bytes = readLocalInputFile(file, { root: projectRoot })
    const hash = sha(bytes)
    if (entry.sha256 !== hash) drift.push(path)
    files.set(path, bytes)
    entries.push([path, hash])
  }
  if (manifest.launchAddon) {
    const path = '.sitebrew/launch-addon.json'
    if (!lstatIfPresent(resolveSafeWritePath(projectRoot, path))) {
      throw errorWithCode('COMPILED_OUTPUT_MISSING', 'The Launch Add-on manifest is missing.', { path })
    }
    const bytes = readLocalInputFile(path, { root: projectRoot })
    if (!bytes.equals(Buffer.from(JSON.stringify(manifest.launchAddon, null, 2) + '\n'))) drift.push(path)
    entries.push([path, sha(bytes)])
  }
  const artifactHash = sha(JSON.stringify([manifest.outputMode, entries]))
  return { artifactHash, files, drift }
}

const textOutput = /\.(?:html?|json|txt|xml|svg|md|rsc)$/i
function truthFor(ir, files, env) {
  const texts = []
  for (const [path, bytes] of files) {
    if (!textOutput.test(path)) continue
    const text = bytes.toString('utf8')
    texts.push(/\.json$/i.test(path) ? JSON.parse(text) : text)
  }
  return runTruthGate(ir, texts, { env })
}

function inspectExport(root, ir, env) {
  const files = new Map()
  function visit(prefix = '') {
    for (const item of readdirSync(join(root, prefix), { withFileTypes: true })) {
      const path = prefix + item.name
      if (item.isSymbolicLink()) throw errorWithCode('UNSAFE_PATH', 'Static export contains a linked file.')
      if (item.isDirectory()) visit(path + '/')
      else if (item.isFile() && textOutput.test(path) && !path.startsWith('_next/')) {
        files.set(path, readLocalInputFile(path, { root }))
      }
    }
  }
  visit()
  const truth = truthFor(ir, files, env)
  if (!truth.allowExternalPublish) throw errorWithCode('TRUTH_GATE_BLOCKED', 'Truth Gate blocked the built export.',
    { truthBlockers: truth.blockers })
}

function readApproval(approvals, projectId, approvalId) {
  const found = approvalCode.test(approvalId ?? '') && approvals.find((item) =>
    item.approvalId === approvalId && (!item.projectId || item.projectId === projectId))
  if (!found) throw errorWithCode('APPROVAL_NOT_FOUND', 'No approval matches this project.')
  if (found.used || found.consumedAt) throw errorWithCode('APPROVAL_ALREADY_USED', 'A deployment already consumed this approval.')
  if (found.expiresAt && Date.parse(found.expiresAt) <= Date.now()) {
    throw errorWithCode('APPROVAL_EXPIRED', 'This deployment approval has expired. Prepare a fresh approval.')
  }
  return found
}

const matchesConfirmation = (approval, confirmation) => ['target', 'visibility', 'artifactHash']
  .every((key) => approval[key] === confirmation?.[key])
const mismatchedConfirmation = (approval, confirmation) => ['target', 'visibility', 'artifactHash']
  .some((key) => confirmation?.[key] !== undefined && approval[key] !== confirmation[key])

export function prepareDeploy({ projectRoot, projectId, target, visibility, expectedRevision, registry = projectRegistry,
  nodeVersion = process.versions.node, env = process.env }) {
  try {
    return registry.mutateDeployment(projectRoot, (state) => {
      assertProject(state, { projectId, expectedRevision })
      const { manifest, ir, approvals, save } = state
      visibility = targetFor(target, visibility, manifest)
      const preflight = validateLaunchAddonPreflight({ outputMode: manifest.outputMode, target,
        launchAddons: manifest.launchAddon?.launchAddons, nodeVersion, env })
      if (!preflight.ok) return blocked('Deployment preflight found blockers.', preflight.blockers)
      const { artifactHash, files, drift } = artifact(projectRoot, manifest)
      const truthGate = truthFor(ir, files, env)
      if (visibility !== 'local' && !truthGate.allowExternalPublish) return blocked('Truth Gate blocked external publishing.', truthGate.blockers)
      if (drift.length) throw errorWithCode('FILE_OWNERSHIP_CONFLICT', 'Compiled files changed after generation.', { paths: drift })
      const preparedAt = now()
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      const approval = { approvalId: randomBytes(32).toString('hex'), projectId, target, visibility,
        expectedRevision, artifactHash, createdAt: preparedAt, preparedAt, expiresAt, consumedAt: null,
        used: false, confirmedInStudio: false }
      save({ approvals: [...approvals, approval] })
      return success('Deployment prepared. Confirm the target, visibility and artifact hash.', 'confirm_deploy', {
        ...approval, truthGate, warnings: visibility === 'local' && !truthGate.allowExternalPublish
          ? [{ code: 'LOCAL_PREVIEW_ONLY', blockers: truthGate.blockers }] : [],
      })
    })
  } catch (error) {
    return errorResult(error)
  }
}

export function confirmDeployInStudio({ projectRoot, projectId, approvalId, expectedRevision, registry, ...confirmation }) {
  return registry.mutateDeployment(projectRoot, (state) => {
    assertProject(state, { projectId, expectedRevision })
    const approval = readApproval(state.approvals, projectId, approvalId)
    if (approval.expectedRevision !== expectedRevision || !matchesConfirmation(approval, confirmation)) {
      throw errorWithCode('APPROVAL_CONFIRMATION_MISMATCH', 'The selected approval does not match the displayed deployment.')
    }
    if (artifact(projectRoot, state.manifest).artifactHash !== approval.artifactHash) {
      throw errorWithCode('APPROVAL_HASH_MISMATCH', 'Compiled output changed. Prepare a new approval.')
    }
    approval.confirmedInStudio = true
    approval.approvedAt = now()
    state.save({ approvals: state.approvals })
    return approval
  })
}

export function listDeployApprovals(projectRoot, registry) {
  return registry.mutateDeployment(projectRoot, ({ approvals, manifest }) => approvals.filter((approval) =>
    approval.projectId === manifest?.projectId && !approval.used && !approval.confirmedInStudio &&
    approval.expectedRevision === manifest.revision))
}

function active(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code !== 'ESRCH'
  }
}

const RECOVERY_HELP = (previous) => `A ${previous.target ?? 'remote'} deployment (sitebrewDeployId ${previous.deployId}) started but never finished, ` +
  'and Sitebrew cannot see it at the provider. Open the provider dashboard. If a deployment with that id exists, the site is live: tell the owner. ' +
  'If none exists, call sitebrew_deploy_execute again with retryUnresolved true.'

export async function executeDeploy({ projectRoot, projectId, approvalId, confirmation, registry = projectRegistry,
  adapters = deployAdapters, env = process.env, nodeVersion = process.versions.node, runner = runCommand, dryRun = false,
  session, startTunnel, retryUnresolved = false }) {
  let stage, disposeStage, closeShare, previous, approval, deployId
  let exportHashes = {}
  let remoteProjectId, remoteStarted = false
  const finish = (status, data = {}) => registry.mutateDeployment(projectRoot, ({ manifest, save }) => {
    const { url, files, lifetime, recovered, deploymentId } = data
    const receipt = { deployId, target: approval.target, status, visibility: approval.visibility,
      artifactHash: approval.artifactHash, expectedRevision: approval.expectedRevision, updatedAt: now(), ...(url ? { url } : {}),
      ...(deploymentId ? { deploymentId } : {}),
      ...(files ? { files } : {}), ...(lifetime ? { lifetime } : {}), ...(recovered ? { recovered } : {}),
      ...(dryRun ? { dryRun: true } : {}) }
    if (manifest.lastDeploy?.deployId !== deployId) throw errorWithCode('PROJECT_BUSY', 'Deployment state changed during execution.')
    manifest.lastDeploy = receipt
    if (status !== 'failed') {
      manifest.deployments = [...(manifest.deployments ?? []), receipt]
      manifest.adapterId = approval.target
      manifest.remoteProjectId = data.remoteProjectId ?? null
      manifest.deployExports = { ...manifest.deployExports, ...exportHashes }
      if (manifest.revision === approval.expectedRevision) {
        const handoff = manifest.handoff.optbrew
        if (url) handoff.siteUrl = canonicalSiteUrl(url)
        handoff.truthGatePassed = data.truthPassed
        handoff.readyForAudit = data.truthPassed
      }
    }
    save({ manifest })
    return receipt
  })
  try {
    const start = registry.mutateDeployment(projectRoot, (state) => {
      const { manifest, ir, approvals, save } = state
      approval = readApproval(approvals, projectId, approvalId)
      assertProject(state, approval)
      const { target, visibility, expectedRevision } = approval
      targetFor(target, visibility, manifest)
      if (mismatchedConfirmation(approval, confirmation)) {
        throw errorWithCode('APPROVAL_CONFIRMATION_MISMATCH', 'The confirmation does not match the prepared target, visibility or artifact hash.')
      }
      if (!approval.confirmedInStudio && !matchesConfirmation(approval, confirmation)) {
        throw errorWithCode('APPROVAL_CONFIRMATION_REQUIRED', 'Confirm the target, visibility and artifact hash before deploying.')
      }
      const preflight = validateLaunchAddonPreflight({ outputMode: manifest.outputMode, target,
        launchAddons: manifest.launchAddon?.launchAddons, nodeVersion, env })
      if (!preflight.ok) return blocked('Deployment preflight found blockers.', preflight.blockers)
      let bundle
      try {
        bundle = artifact(projectRoot, manifest)
      } catch (error) {
        if (['UNSAFE_PATH', 'COMPILED_OUTPUT_MISSING'].includes(error.code)) {
          throw errorWithCode('APPROVAL_HASH_MISMATCH', 'An approved file is missing or unsafe. Prepare a new approval.')
        }
        throw error
      }
      const { artifactHash, files, drift } = bundle
      if (artifactHash !== approval.artifactHash || drift.length) {
        throw errorWithCode('APPROVAL_HASH_MISMATCH', 'Compiled output changed. Prepare a new approval.')
      }
      const truthGate = truthFor(ir, files, env)
      if (visibility !== 'local' && !truthGate.allowExternalPublish) return blocked('Truth Gate blocked external publishing.', truthGate.blockers)
      previous = manifest.lastDeploy
      if (previous?.status === 'pending') {
        if (active(previous.pid)) throw errorWithCode('DEPLOY_IN_PROGRESS', 'A deployment is running.')
        if (previous.artifactHash !== artifactHash || previous.visibility !== visibility ||
            (previous.target ?? manifest.adapterId ?? target) !== target) {
          const original = adapters[previous.target ?? manifest.adapterId ?? target]
          if (!(retryUnresolved || !previous.remoteStarted || original?.redeploySafe)) throw errorWithCode('DEPLOY_RECOVERY_REQUIRED', RECOVERY_HELP(previous))
          previous = undefined
        }
      } else previous = undefined
      const adapter = Object.hasOwn(adapters, target) && adapters[target]
      if (!adapter?.deploy) throw errorWithCode('DEPLOY_ADAPTER_MISSING', 'No adapter is available for this target.')

      const id = previous?.deployId ?? randomUUID()
      const pending = { ...previous, deployId: id, target, status: 'pending', visibility, artifactHash, expectedRevision,
        pid: process.pid, updatedAt: now() }
      const deployments = manifest.deployments ?? (completedStatuses.includes(manifest.lastDeploy?.status) ? [manifest.lastDeploy] : [])
      approval.used = true
      approval.consumedAt = now()
      save({ manifest: { ...manifest, deployments, lastDeploy: pending }, approvals })
      deployId = id
      return { adapter, files, ir, truthGate, outputMode: manifest.outputMode,
        siteUrl: manifest.compilation?.siteUrl, exportOwners: manifest.deployExports ?? {} }
    })
    if (start.ok === false) return start
    stage = mkdtempSync(join(realpathSync.native(tmpdir()), 'sitebrew-deploy-'))
    disposeStage = () => rmSync(stage, { recursive: true, force: true, maxRetries: 3 })
    for (const [path, bytes] of start.files) atomicWriteFileSafe(stage, path, bytes)
    const writeExport = (files) => {
      const paths = Object.keys(files)
      for (const path of paths) {
        const local = resolveSafeWritePath(projectRoot, path)
        if (!lstatIfPresent(local)) continue
        const existing = sha(readLocalInputFile(local, { root: projectRoot }))
        if (existing !== sha(files[path]) && existing !== start.exportOwners[path]) {
          throw errorWithCode('FILE_OWNERSHIP_CONFLICT', 'A deployment recipe would overwrite a local file.', { path })
        }
      }
      for (const [path, content] of Object.entries(files)) {
        atomicWriteFileSafe(projectRoot, path, content, 'utf8')
        exportHashes[path] = sha(content)
      }
      return paths
    }
    const options = { projectRoot, cwd: stage, ir: start.ir, files: start.files, siteUrl: start.siteUrl,
      env, runner, dryRun, writeExport, deployId, startTunnel, fastStaticBuild: contextFastStatic(runner),
      target: approval.target, visibility: approval.visibility, outputMode: start.outputMode,
      markRemoteStarted: (id) => {
        registry.mutateDeployment(projectRoot, ({ manifest, save }) => {
          if (manifest.lastDeploy?.deployId !== deployId) throw errorWithCode('PROJECT_BUSY', 'Deployment state changed during execution.')
          manifest.lastDeploy.remoteProjectId = id
          manifest.lastDeploy.remoteStarted = true
          save({ manifest })
        })
        remoteStarted = true
        remoteProjectId = id
      },
      inspectOutput: (root) => inspectExport(root, start.ir, env),
      keepOpen: session && ((cleanup, expired) => {
        const dispose = disposeStage
        closeShare = session.track(async () => {
          try { await cleanup() } finally { dispose() }
        }, expired)
        disposeStage = undefined
      }),
    }
    let outcome
    if (previous?.status === 'pending') {
      outcome = await start.adapter.checkRemoteStatus?.(previous, options)
      if (outcome) outcome = { ...outcome, recovered: true }
      else if (retryUnresolved || !previous.remoteStarted || start.adapter.redeploySafe) outcome = await start.adapter.deploy(options)
      else throw errorWithCode('DEPLOY_RECOVERY_REQUIRED', RECOVERY_HELP(previous))
    } else outcome = await start.adapter.deploy(options)
    if (!completedStatuses.includes(outcome?.status)) throw errorWithCode('DEPLOY_FAILED', 'The adapter did not complete.')
    const receipt = finish(outcome.status, { ...outcome, truthPassed: start.truthGate.allowExternalPublish })
    return success('Deployment completed.', 'review_delivery', { ...receipt, dryRun,
      ...(start.truthGate.allowExternalPublish ? { optbrewHint: 'Optional: run optbrew for search and AI discovery.' } : {}) })
  } catch (error) {
    try {
      await closeShare?.()
    } finally {
      if (deployId) {
        if (previous || remoteStarted) {
          registry.mutateDeployment(projectRoot, ({ manifest, save }) => {
            if (manifest?.lastDeploy?.deployId === deployId) {
              delete manifest.lastDeploy.pid
              if (remoteProjectId) manifest.lastDeploy.remoteProjectId = remoteProjectId
              save({ manifest })
            }
          })
        } else finish('failed')
      }
    }
    return errorResult(error, deployId && approval ? afterFailure({ remoteStarted: remoteStarted || Boolean(previous?.remoteStarted), deployId, target: approval.target,
      redeploySafe: Object.hasOwn(adapters, approval.target) && adapters[approval.target]?.redeploySafe === true }) : undefined)
  } finally {
    disposeStage?.()
  }
}

const contextFastStatic = (runner) => runner === runCommand

export class DeploySession {
  #shares = new Set()
  #closed = false

  track(cleanup, expired) {
    let closing
    const close = () => {
      closing ??= Promise.resolve().then(cleanup).finally(() => { this.#shares.delete(close); if (!this.#shares.size) this.#onEmpty?.() })
      return closing
    }
    this.#shares.add(close)
    expired.then(close).catch(() => {})
    if (this.#closed) close().catch(() => {})
    return close
  }

  wait() {
    return new Promise((resolve) => {
      if (!this.#shares.size) return resolve()
      this.#onEmpty = resolve
    })
  }

  #onEmpty

  async closeAll() {
    this.#closed = true
    try {
      await Promise.all([...this.#shares].map((close) => close()))
    } finally {
      this.#onEmpty?.()
    }
  }
}
