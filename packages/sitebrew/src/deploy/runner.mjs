import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { writeStaticExport } from '../compiler/static-export.mjs'
import { errorWithCode } from '../core/project.mjs'
import { isNetworkOrDevicePath, isSafeRelativePath } from '../core/safe-path.mjs'

const exec = promisify(execFile)
const INSTALL = { vercel: 'Install it with npm install -g vercel, then run vercel login.', wrangler: 'Install it with npm install -g wrangler, then run wrangler login.',
  netlify: 'Install it with npm install -g netlify-cli, then run netlify login.', cloudflared: 'Install it from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/.',
  npm: 'It comes with Node.js: install Node.js from https://nodejs.org.' }
const packages = { npm: 'npm', netlify: 'netlify-cli', vercel: 'vercel', wrangler: 'wrangler' }

export function executable(command, args, env) {
  const windows = process.platform === 'win32'
  const path = Object.entries(env).find(([name]) => windows ? name.toLowerCase() === 'path' : name === 'PATH')?.[1]
  const dirs = (path ?? '').split(delimiter).map((dir) => dir.replace(/^"(.*)"$/, '$1'))
    .filter((dir) => isAbsolute(dir) && !isNetworkOrDevicePath(dir))
  if (command === 'npm') dirs.push(dirname(process.execPath))
  for (const dir of dirs) {
    const native = join(dir, command + (windows ? '.exe' : ''))
    if (existsSync(native)) return [native, args]
    if (!windows || !Object.hasOwn(packages, command)) continue
    const root = join(dir, 'node_modules', packages[command])
    const manifest = join(root, 'package.json')
    if (!existsSync(manifest)) continue
    const { bin } = JSON.parse(readFileSync(manifest, 'utf8'))
    const file = typeof bin === 'string' ? bin : bin?.[command]
    if (typeof file !== 'string') continue
    const script = file.replace(/^\.[\\/]/, '')
    if (isSafeRelativePath(script) && resolve(root, script).startsWith(root + sep) && existsSync(join(root, script))) {
      return [process.execPath, [join(root, script), ...args]]
    }
  }
  throw errorWithCode('DEPLOY_CLI_MISSING', `The ${command} command is not installed here. ${INSTALL[command] ?? 'Install it from the provider.'} Then restart this session and prepare a fresh approval.`, { command })
}

const AUTH = /not logged in|log ?in required|please log ?in|unauthori[sz]ed|\b40[13]\b|forbidden|invalid (?:api )?token|token (?:has )?(?:expired|been revoked)|expired token|authentication (?:failed|required)|bad credentials/i
const NETWORK = /ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|EHOSTUNREACH|socket hang up|getaddrinfo|network (?:error|is unreachable)|fetch failed/i
const LIMIT = /rate.?limit|too many requests|\b429\b|quota|limit (?:exceeded|reached)|usage limit/i
export function failureKind(error) {
  if (error?.killed === true || error?.code === 'ETIMEDOUT') return 'timeout'
  const text = String(error?.stderr ?? '') + '\n' + String(error?.stdout ?? '')
  if (AUTH.test(text)) return 'auth'
  if (LIMIT.test(text)) return 'limit'
  if (NETWORK.test(text)) return 'network'
  return 'failed'
}
const FAILURES = {
  timeout: ['DEPLOY_COMMAND_TIMEOUT', 'The command did not finish in time and was stopped.'],
  auth: ['DEPLOY_AUTH_FAILED', 'The provider refused the login or token (wrong, expired or not allowed for this project).'],
  limit: ['DEPLOY_LIMIT_REACHED', 'The provider says a limit or quota was reached.'],
  network: ['DEPLOY_NETWORK_FAILED', 'The command could not reach the network or the provider.'],
  failed: ['DEPLOY_COMMAND_FAILED', 'The deployment command failed.'],
}

export async function runCommand(command, args, { cwd, env, timeout = 180000 } = {}) {
  const [file, parameters] = executable(command, args, env)
  try {
    return await exec(file, parameters, { cwd, env, windowsHide: true, encoding: 'utf8', timeout, maxBuffer: 2 * 1024 * 1024 })
  } catch (error) {
    const reason = failureKind(error)
    throw errorWithCode(FAILURES[reason][0], FAILURES[reason][1], { command, reason })
  }
}

function canUseStaticFastPath({ cwd, projectRoot, ir, files, env, runner, outputMode, fastStaticBuild }) {
  if (outputMode !== 'static' || env?.SITEBREW_FORCE_NEXT_BUILD === '1') return false
  if (fastStaticBuild !== true && runner !== undefined && runner !== runCommand) return false
  if (ir?.customModules?.some(({ mode }) => mode === 'react-client')) return false
  if (files instanceof Map && files.has('components/sitebrew/custom-registry.tsx')) return false
  if (existsSync(join(cwd, 'components', 'sitebrew', 'custom-registry.tsx'))) return false
  return Boolean(ir || existsSync(join(projectRoot ?? cwd, '.sitebrew', 'site.ir.json')))
}

export async function buildNext(options) {
  const { cwd, projectRoot, ir, files, siteUrl, env = {}, runner = runCommand, inspectOutput, outputMode } = options
  const allowed = /^(?:path|systemroot|windir|home|userprofile|appdata|localappdata|temp|tmp|tmpdir|npm_config_cache)$/i
  const buildEnv = Object.fromEntries(Object.entries(env).filter(([name]) => allowed.test(name)))
  buildEnv.NEXT_TELEMETRY_DISABLED = '1'
  if (canUseStaticFastPath(options) && writeStaticExport({ cwd, projectRoot, ir, files, siteUrl })) {
    inspectOutput?.(join(cwd, 'out'))
    return buildEnv
  }
  const step = async (name, args) => {
    try {
      await runner('npm', args, { cwd, env: buildEnv })
    } catch (error) {
      if (error.code === 'DEPLOY_CLI_MISSING') throw error
      const details = { ...error.details, step: name }
      if (error.code === 'DEPLOY_COMMAND_FAILED' || !error.code) {
        throw errorWithCode('DEPLOY_BUILD_FAILED', name === 'install' ? 'Installing the site\'s packages failed, so nothing was uploaded.' : 'The site did not build, so nothing was uploaded.', details)
      }
      throw errorWithCode(error.code, error.message, details)
    }
  }
  await step('install', ['install', '--ignore-scripts', '--no-audit', '--no-fund'])
  await step('build', ['run', 'build'])
  if (outputMode === 'static') inspectOutput?.(join(cwd, 'out'))
  return buildEnv
}

export function publicUrl(output, suffix, customOrigin) {
  const candidates = String(output ?? '').match(/https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^\s"'<>]*)?/gi) ?? []
  for (const candidate of candidates) {
    let url
    try { url = new URL(candidate) } catch { continue }
    if (!url.port && url.hostname.endsWith(suffix) && url.hostname.length > suffix.length) return url.origin
  }
  if (customOrigin) {
    let customHost
    try { customHost = new URL(/^https?:\/\//i.test(customOrigin) ? customOrigin : 'https://' + customOrigin).hostname.toLowerCase() } catch { customHost = '' }
    if (customHost) {
      for (const candidate of candidates) {
        let url
        try { url = new URL(candidate) } catch { continue }
        if (!url.port && url.hostname.toLowerCase() === customHost) return url.origin
      }
    }
  }
  throw errorWithCode('DEPLOY_URL_MISSING', 'The provider did not return a public deployment URL.')
}
