import { join } from 'node:path'
import { errorWithCode } from '../core/project.mjs'
import { readLocalInputFile } from '../core/safe-path.mjs'
import { buildNext, publicUrl } from './runner.mjs'

function pagesReceipt(path, cwd, name) {
  try {
    return readLocalInputFile(path, { root: cwd, maxBytes: 64 * 1024 }).toString('utf8').trim().split(/\r?\n/)
      .map((line) => JSON.parse(line)).find((entry) => entry?.type === 'pages-deploy' && entry.pages_project === name)
  } catch {
    // Older Wrangler versions only report the URL in their terminal output.
    return undefined
  }
}

export const cloudflare = {
  // One upload makes one deployment of identical content, so a retry after an interruption cannot publish anything new.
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
