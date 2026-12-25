import { errorWithCode } from '../core/project.mjs'
import { atomicWriteFileSafe } from '../core/safe-path.mjs'
import { publicUrl } from './runner.mjs'

function linkProject(options) {
  const { cwd, env } = options
  const orgId = env.VERCEL_ORG_ID
  const projectId = env.VERCEL_PROJECT_ID
  if (![orgId, projectId].every((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id ?? ''))) {
    throw errorWithCode('VERCEL_PROJECT_REQUIRED', 'Run vercel login, then vercel link once in any folder: the two ids are in its .vercel/project.json (orgId, projectId). Set them as the environment variables VERCEL_ORG_ID and VERCEL_PROJECT_ID, restart this session, and prepare a fresh approval.')
  }
  atomicWriteFileSafe(cwd, '.vercel/project.json', JSON.stringify({ orgId, projectId }), 'utf8')
  return projectId
}

export const vercel = {
  async deploy(options) {
    const { cwd, env, runner, visibility, deployId, dryRun } = options
    if (dryRun) return { status: 'deployed' }
    const remoteProjectId = linkProject(options)
    try {
      await runner('vercel', ['whoami'], { cwd, env })
    } catch (error) {
      if (error.code === 'DEPLOY_CLI_MISSING') throw error
      throw errorWithCode('VERCEL_LOGIN_REQUIRED', 'Run vercel login in your terminal, then prepare a fresh approval.')
    }
    const args = ['deploy', '--yes', '--meta', 'sitebrewDeployId=' + deployId]
    if (visibility === 'production') args.push('--prod')
    options.markRemoteStarted(remoteProjectId)
    const { stdout } = await runner('vercel', args, { cwd, env })
    return { status: 'deployed', remoteProjectId, url: publicUrl(stdout, '.vercel.app') }
  },
  async checkRemoteStatus(pending, options) {
    if (options.dryRun) return null
    const remoteProjectId = linkProject(options)
    if (pending.remoteProjectId && pending.remoteProjectId !== remoteProjectId) {
      throw errorWithCode('DEPLOY_RECOVERY_REQUIRED', 'Select the original Vercel project to recover this deployment.')
    }
    const { stdout, stderr } = await options.runner('vercel', [
      'list', '--yes', '--meta', 'sitebrewDeployId=' + pending.deployId, '--status', 'READY',
      ...(pending.visibility === 'production' ? ['--prod'] : []),
    ], { cwd: options.cwd, env: options.env })
    try {
      return { status: 'deployed', remoteProjectId, url: publicUrl(stdout + '\n' + stderr, '.vercel.app') }
    } catch {
      return null
    }
  },
}
