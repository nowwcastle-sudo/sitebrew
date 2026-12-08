import { join } from 'node:path'
import { errorWithCode } from '../core/project.mjs'
import { buildNext, publicUrl } from './runner.mjs'

export const cloudflare = {
  async deploy(options) {
    const { cwd, env, runner, visibility, dryRun } = options
    if (dryRun) return { status: 'deployed' }
    const name = env.SITEBREW_CLOUDFLARE_PROJECT
    const production = env.SITEBREW_CLOUDFLARE_PRODUCTION_BRANCH
    if (!/^[a-z0-9][a-z0-9-]{0,57}$/.test(name ?? '') || !/^[a-zA-Z0-9][\w./-]*$/.test(production ?? '') ||
        (visibility === 'shared-preview' && production === 'sitebrew-preview')) {
      throw errorWithCode('CLOUDFLARE_PROJECT_REQUIRED',
        'Set SITEBREW_CLOUDFLARE_PROJECT and its actual SITEBREW_CLOUDFLARE_PRODUCTION_BRANCH.')
    }
    await buildNext(options)
    const branch = visibility === 'production' ? production : 'sitebrew-preview'
    options.markRemoteStarted(name)
    const { stdout, stderr } = await runner('wrangler', [
      'pages', 'deploy', join(cwd, 'out'), '--project-name', name, '--branch', branch,
    ], { cwd, env })
    return { status: 'deployed', remoteProjectId: name, url: publicUrl(stdout + '\n' + stderr, '.pages.dev') }
  },
}
