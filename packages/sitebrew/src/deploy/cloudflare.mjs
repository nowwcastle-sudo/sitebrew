import { join } from 'node:path'
import { errorWithCode } from '../core/project.mjs'
import { atomicWriteFileSafe, readLocalInputFile } from '../core/safe-path.mjs'
import { buildNext, publicUrl } from './runner.mjs'

function readWranglerEntries(path, cwd) {
  try {
    return readLocalInputFile(path, { root: cwd, maxBytes: 64 * 1024 }).toString('utf8').trim().split(/\r?\n/)
      .filter(Boolean).map((line) => JSON.parse(line))
  } catch {
    return []
  }
}

function pagesReceipt(path, cwd, name) {
  return readWranglerEntries(path, cwd).find((entry) => entry?.type === 'pages-deploy' && entry.pages_project === name)
}

function workersReceipt(path, cwd) {
  return readWranglerEntries(path, cwd).find((entry) => ['deploy', 'version-upload'].includes(entry?.type))
}

export function wranglerStaticAssetsConfig(name) {
  return JSON.stringify({
    name,
    compatibility_date: '2026-12-01',
    assets: {
      directory: './out',
      not_found_handling: '404-page',
    },
  }, null, 2) + '\n'
}

export const cloudflare = {
  redeploySafe: true,
  async deploy(options) {
    const { cwd, env, runner, visibility, dryRun } = options
    if (dryRun) return { status: 'deployed' }
    const name = env.SITEBREW_CLOUDFLARE_PROJECT
    const production = env.SITEBREW_CLOUDFLARE_PRODUCTION_BRANCH
    if (!/^[a-z0-9][a-z0-9-]{0,57}$/.test(name ?? '') || !/^[a-zA-Z0-9][\w./-]*$/.test(production ?? '') ||
        (visibility === 'shared-preview' && production === 'sitebrew-preview')) {
      throw errorWithCode('CLOUDFLARE_PROJECT_REQUIRED',
        'Set SITEBREW_CLOUDFLARE_PROJECT to your Pages project name and SITEBREW_CLOUDFLARE_PRODUCTION_BRANCH to the branch Cloudflare treats as production (Pages project, Settings, Builds, Production branch). Run wrangler login, restart this session, and prepare a fresh approval.')
    }
    await buildNext(options)
    const branch = visibility === 'production' ? production : 'sitebrew-preview'
    const outputPath = join(cwd, '.sitebrew-wrangler.ndjson')
    options.markRemoteStarted(name)
    const { stdout, stderr } = await runner('wrangler', [
      'pages', 'deploy', join(cwd, 'out'), '--project-name', name, '--branch', branch,
    ], { cwd, env: { ...env, WRANGLER_OUTPUT_FILE_PATH: outputPath } })
    const receipt = pagesReceipt(outputPath, cwd, name)
    const url = publicUrl([receipt?.url, stdout, stderr].join('\n'), '.pages.dev')
    const deploymentId = receipt?.deployment_id
    return { status: 'deployed', remoteProjectId: name, url,
      ...(typeof deploymentId === 'string' && deploymentId ? { deploymentId } : {}) }
  },
}

export const cloudflareWorkers = {
  redeploySafe: true,
  async deploy(options) {
    const { cwd, env, runner, visibility, dryRun, writeExport, siteUrl } = options
    const rawName = env.SITEBREW_CLOUDFLARE_WORKER ?? env.SITEBREW_CLOUDFLARE_PROJECT
    const name = dryRun && !rawName ? 'sitebrew-site' : rawName
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(name ?? '')) {
      throw errorWithCode('CLOUDFLARE_WORKER_REQUIRED',
        'Set SITEBREW_CLOUDFLARE_WORKER (or SITEBREW_CLOUDFLARE_PROJECT) to a lowercase Worker name. Run wrangler login, restart this session, and prepare a fresh approval.')
    }
    const configText = wranglerStaticAssetsConfig(name)
    const files = writeExport({ 'wrangler.jsonc': configText })
    if (dryRun) return { status: 'deployed', files }
    await buildNext(options)
    atomicWriteFileSafe(cwd, 'wrangler.jsonc', configText, 'utf8')
    const outputPath = join(cwd, '.sitebrew-wrangler.ndjson')
    options.markRemoteStarted(name)
    const args = visibility === 'production'
      ? ['deploy', '--config', 'wrangler.jsonc']
      : ['versions', 'upload', '--config', 'wrangler.jsonc']
    const { stdout, stderr } = await runner('wrangler', args, {
      cwd,
      env: { ...env, WRANGLER_OUTPUT_FILE_PATH: outputPath },
    })
    const receipt = workersReceipt(outputPath, cwd)
    const combined = [receipt?.preview_url, receipt?.url, ...(Array.isArray(receipt?.targets) ? receipt.targets : []), stdout, stderr].filter(Boolean).join('\n')
    const customDomain = env.SITEBREW_CLOUDFLARE_CUSTOM_DOMAIN ?? siteUrl
    const url = publicUrl(combined, '.workers.dev', customDomain)
    const deploymentId = receipt?.version_id ?? receipt?.deployment_id
    return {
      status: 'deployed',
      remoteProjectId: name,
      url,
      files,
      ...(typeof deploymentId === 'string' && deploymentId ? { deploymentId } : {}),
    }
  },
}
