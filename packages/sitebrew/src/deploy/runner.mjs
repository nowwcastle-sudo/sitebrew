import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { errorWithCode } from '../core/project.mjs'
import { isNetworkOrDevicePath, isSafeRelativePath } from '../core/safe-path.mjs'

const exec = promisify(execFile)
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
    // npm's Windows launchers are shell scripts. Read the installed package's bin entry and invoke Node directly.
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
  throw errorWithCode('DEPLOY_CLI_MISSING', 'Install the required CLI before deploying.', { command })
}

export async function runCommand(command, args, { cwd, env, timeout = 180000 } = {}) {
  const [file, parameters] = executable(command, args, env)
  try {
    return await exec(file, parameters, { cwd, env, windowsHide: true, encoding: 'utf8', timeout, maxBuffer: 2 * 1024 * 1024 })
  } catch {
    // Child diagnostics may contain provider secrets.
    throw errorWithCode('DEPLOY_COMMAND_FAILED', 'The deployment command failed.', { command })
  }
}

export async function buildNext({ cwd, env, runner, inspectOutput, outputMode }) {
  const allowed = /^(?:path|systemroot|windir|home|userprofile|appdata|localappdata|temp|tmp|tmpdir|npm_config_cache)$/i
  const buildEnv = Object.fromEntries(Object.entries(env).filter(([name]) => allowed.test(name)))
  buildEnv.NEXT_TELEMETRY_DISABLED = '1'
  await runner('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd, env: buildEnv })
  await runner('npm', ['run', 'build'], { cwd, env: buildEnv })
  if (outputMode === 'static') inspectOutput(join(cwd, 'out'))
  return buildEnv
}

export function publicUrl(output, suffix) {
  const candidates = String(output ?? '').match(/https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^\s"'<>]*)?/gi) ?? []
  for (const candidate of candidates) {
    const url = new URL(candidate)
    if (url.hostname.endsWith(suffix) && url.hostname.length > suffix.length && !url.port) return url.origin
  }
  throw errorWithCode('DEPLOY_URL_MISSING', 'The provider did not return a public deployment URL.')
}
