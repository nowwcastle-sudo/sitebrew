
import { execFileSync } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { join, win32 } from 'node:path'
import { isNetworkOrDevicePath } from './safe-path.mjs'
import { projectRegistry } from './project.mjs'

const DEPLOY_CLIS = ['vercel', 'wrangler', 'gh', 'netlify', 'aws', 'docker', 'cloudflared']

export function resolveCustomMedia(env = process.env) {
  for (const source of ['CUSTOM_MEDIA_DIR', 'HIGGSFIELD_DIR']) {
    if (typeof env[source] === 'string' && env[source].trim()) return { dir: env[source].trim(), source }
  }
  return { dir: null, source: 'none' }
}

function atLeast(version, required) {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[\da-z-]+(?:\.[\da-z-]+)*)?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?$/i.exec(version)
  if (!match || match[0] !== version) return false
  const core = match.slice(1, 4).map(Number)
  if (!core.every(Number.isSafeInteger)) return false
  for (const [index, part] of required.entries()) {
    if (core[index] !== part) return core[index] > part
  }
  return !match[4]
}

function executable(path, platform) {
  if (!path || isNetworkOrDevicePath(path) || path.includes('\0')) return false
  try {
    accessSync(path, platform === 'win32' ? constants.F_OK : constants.X_OK)
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function lookup(name, platform, env) {
  const where = win32.join(env.SystemRoot ?? env.SYSTEMROOT ?? 'C:\\Windows', 'System32', 'where.exe')
  const command = platform === 'win32' ? where : 'which'
  if (isNetworkOrDevicePath(command)) return undefined
  try {
    const result = execFileSync(command, [name], {
      env, encoding: 'utf8', timeout: 1200, windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024,
    })
    return result.split(/\r?\n/).map((line) => line.trim()).find((path) => executable(path, platform))
  } catch {
    return undefined
  }
}

function findBrowser(platform, env) {
  const candidates = [env.SITEBREW_CHROME_PATH]
  if (platform === 'win32') {
    for (const base of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]) {
      if (base) {
        candidates.push(win32.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'))
        candidates.push(win32.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
      }
    }
  } else if (platform === 'darwin') {
    candidates.push(join('/Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'))
    candidates.push(join('/Applications', 'Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge'))
  }
  const path = candidates.find((entry) => executable(entry, platform)) ??
    (platform === 'linux' ? ['google-chrome', 'chromium', 'chromium-browser'].map((name) => lookup(name, platform, env)).find(Boolean) : undefined)
  return path ? { installed: true, checked: true, path } : { installed: false, checked: true }
}

export function runPreflight({
  projectDir, mediaDir, checkBrowser = true, requireServer = false, create = false,
  platform = process.platform, nodeVersion = process.versions.node, env = process.env,
} = {}, registry = projectRegistry) {
  const minimum = requireServer ? [24, 13, 0] : [22, 12, 0]
  const supported = typeof nodeVersion === 'string' && atLeast(nodeVersion, minimum)
  const blockers = supported ? [] : [{ code: 'NODE_VERSION_UNSUPPORTED', minimum: minimum.join('.') }]
  const browser = checkBrowser ? findBrowser(platform, env) : { installed: false, checked: false }
  const customMedia = resolveCustomMedia(env)
  const deployClis = Object.fromEntries(DEPLOY_CLIS.map((name) => {
    const path = lookup(name, platform, env)
    return [name, path ? { installed: true, path } : { installed: false }]
  }))
  let registration
  if (projectDir !== undefined && supported) {
    try {
      registration = registry.registerProject({
        projectDir, mediaDir: mediaDir ?? customMedia.dir ?? undefined, requireServer, create,
      })
    } catch (error) {
      blockers.push({ code: error.code === 'UNSAFE_PATH' ? error.code : 'PROJECT_REGISTRATION_FAILED', reason: error.reason })
    }
  }
  const ok = blockers.length === 0
  return {
    ok, summary: ok ? 'Preflight completed.' : 'Preflight found blockers.',
    nextAction: ok ? (registration ? 'compose_candidates' : 'register_project') : 'resolve_blockers',
    data: {
      projectId: registration?.projectId ?? null, projectRoot: registration?.projectRoot ?? null,
      mediaRoot: registration?.mediaRoot ?? null, os: platform,
      node: { version: nodeVersion, minimum: minimum.join('.'), supported }, browser, customMedia, deployClis,
    },
    blockers,
  }
}
