import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from 'node:fs'
import { join, relative, resolve, isAbsolute, sep } from 'node:path'

export const KEY_NAMES = ['PEXELS_API_KEY', 'LAW_API_OC', 'VERCEL_TOKEN', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'XAI_API_KEY']
export const OPTION_NAMES = ['CUSTOM_MEDIA_DIR']
export const PLUGIN_OPTION_PREFIX = 'CLAUDE_PLUGIN_OPTION_'

export function customMediaValue(env) {
  return [env.CUSTOM_MEDIA_DIR, env.CLAUDE_PLUGIN_OPTION_CUSTOM_MEDIA_DIR,
    env.HIGGSFIELD_DIR, env.CLAUDE_PLUGIN_OPTION_HIGGSFIELD_DIR].find((value) => typeof value === 'string' && value.trim())
}

export const KIT = { name: 'sitebrew', packageNames: ['sitebrew'], marker: ['packages', 'sitebrew', 'package.json'], flag: '--kit', env: 'SITEBREW_DIR' }

export function safeEnv(env = process.env) {
  const out = {}
  const keys = KEY_NAMES.map((n) => n.toUpperCase())
  for (const [k, v] of Object.entries(env)) {
    if (keys.includes(k.toUpperCase()) || k.toUpperCase().startsWith(PLUGIN_OPTION_PREFIX)) continue
    out[k] = v
  }
  return out
}

export function clearSensitiveEnv(env = process.env) {
  const keys = KEY_NAMES.map((n) => n.toUpperCase())
  for (const k of Object.keys(env)) {
    const upper = k.toUpperCase()
    if (keys.includes(upper) || upper.startsWith(PLUGIN_OPTION_PREFIX)) delete env[k]
  }
  return env
}

const isKit = (dir) => existsSync(join(dir, ...KIT.marker))

const parseVer = (v) => {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(v ?? ''))
  return m ? m.slice(1, 4).map(Number) : null
}
const cmp = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}

export function inKitRange(version, range) {
  const have = parseVer(version)
  if (!have || typeof range !== 'string') return false
  const low = /(?:^|\s)>=\s*v?(\d+\.\d+\.\d+)/.exec(range)?.[1]
  const high = /(?:^|\s)<\s*v?(\d+\.\d+\.\d+)/.exec(range)?.[1]
  if (!low) return false
  if (cmp(have, parseVer(low)) < 0) return false
  if (high && cmp(have, parseVer(high)) >= 0) return false
  return true
}

export function tagsAt(dir) {
  try {
    const out = execFileSync('git', ['-C', dir, 'tag', '--points-at', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: safeEnv(), timeout: 15_000 })
    return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
  } catch {
    return null
  }
}

export function commitAt(dir) {
  try {
    const out = execFileSync('git', ['-C', dir, 'rev-parse', '--verify', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: safeEnv(), timeout: 15_000 }).trim().toLowerCase()
    return /^[0-9a-f]{40}$/.test(out) ? out : null
  } catch {
    return null
  }
}

const gitText = (dir, args) => {
  try {
    return execFileSync('git', ['-C', dir, '-c', 'core.fsmonitor=false', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: safeEnv(), timeout: 15_000 }).trim()
  } catch {
    return null
  }
}

export function releaseCheckoutMatches(dir, { commit, repository }) {
  if (!dir || commitAt(dir) !== commit) return false
  if (gitText(dir, ['remote', 'get-url', 'origin']) !== repository) return false
  const keys = gitText(dir, ['config', '--null', '--name-only', '--list'])
  if (keys === null) return false
  const filters = keys.split('\0').map((key) => /^filter\.(.+)\.(?:clean|smudge|process|required)$/.exec(key)?.[1]).filter(Boolean)
  const overrides = [...new Set(filters)].flatMap((name) =>
    ['clean=', 'smudge=', 'process=', 'required=false'].flatMap((setting) => ['-c', 'filter.' + name + '.' + setting]))
  return gitText(dir, [...overrides, 'status', '--porcelain=v1', '--untracked-files=no']) === ''
}

export function packageJson(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  } catch {
    return null
  }
}

export function packageVersion(dir) {
  return packageJson(dir)?.version ?? null
}

export function looksLikeRelease(dir, range) {
  const pkg = packageJson(dir)
  if (!pkg || !KIT.packageNames.includes(pkg.name)) return false
  if (inKitRange(pkg.version, range)) return true
  return (tagsAt(dir) ?? []).some((t) => inKitRange(t, range))
}

const TEXT_FILE = /(?:\.(?:cjs|css|csv|html|js|json|jsonl|jsx|md|mjs|mts|scss|svg|ts|tsx|txt|yaml|yml)|(?:^|\/)\.git(?:attributes|ignore))$/i
const normalized = (bytes, path) => TEXT_FILE.test(path) ? Buffer.from(bytes.toString('binary').replace(/\r\n/g, '\n'), 'binary') : bytes

function diskFiles(root, prefix = '') {
  const out = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue
    const path = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...diskFiles(join(root, entry.name), path))
    else out.push(path)
  }
  return out
}

export function digestTree(entries) {
  const hash = createHash('sha256')
  for (const { path, mode, bytes } of entries) {
    const body = normalized(bytes, path)
    hash.update(mode).update('\0').update(path).update('\0').update(String(body.length)).update('\0').update(body)
  }
  return hash.digest('hex')
}

function* packageEntries(packagesRoot) {
  const paths = []
  for (const pkg of ['create-sitebrew', 'sitebrew']) {
    const dir = join(packagesRoot, pkg)
    if (existsSync(dir)) paths.push(...diskFiles(dir, pkg))
  }
  for (const path of paths.sort()) {
    if (path.startsWith('/') || path.split('/').includes('..')) throw new Error('unsafe tree path')
    const file = join(packagesRoot, ...path.split('/'))
    const stat = lstatSync(file)
    if (stat.isSymbolicLink()) yield { path, mode: '120000', bytes: Buffer.from(readlinkSync(file)) }
    else if (stat.isFile()) yield { path, mode: '100644', bytes: readFileSync(file) }
    else throw new Error('unsupported tree entry')
  }
}

export const digestManifest = (bytes, path) => createHash('sha256').update(normalized(bytes, path)).digest('hex')

export function verifiesRelease(dir, integrity) {
  if (!integrity || integrity.algorithm !== 'sha256-tree-v1') return false
  try {
    const canonical = realpathSync(dir)
    if ([integrity.packages, integrity.packageJson, integrity.packageLock].some((digest) => !/^[0-9a-f]{64}$/.test(digest ?? ''))) return false
    return digestTree(packageEntries(join(canonical, 'packages'))) === integrity.packages
      && digestManifest(readFileSync(join(canonical, 'package.json')), 'package.json') === integrity.packageJson
      && digestManifest(readFileSync(join(canonical, 'package-lock.json')), 'package-lock.json') === integrity.packageLock
      && isKit(canonical)
  } catch {
    return false
  }
}

function bundledKit(pluginRoot) {
  if (!pluginRoot) return null
  try {
    const root = realpathSync(resolve(pluginRoot, '..', '..'))
    const plugin = relative(root, realpathSync(pluginRoot)).split(sep).join('/')
    return plugin === 'plugins/sitebrew' && isKit(root) ? root : null
  } catch {
    return null
  }
}

/**
 * Where is the clone? Explicit flag and environment values must match the immutable release objects in `integrity`. The repository containing
 * this plugin source is the only bundled candidate. Read-only setup/doctor callers may request default-folder discovery, but those candidates pass
 * the same release verification. Intake does not request discovery: a directory the user merely opened is never selected for executable imports.
 * @returns {{ dir: string } | { missing: true, explicit: boolean, rejected?: string[] }}
 */
export function findKit({ arg, env = process.env, cwd = process.cwd(), pluginRoot, integrity, commit, repository, discover = false } = {}) {
  const matches = (dir) => verifiesRelease(dir, integrity) && releaseCheckoutMatches(dir, { commit, repository })
  const inRepo = bundledKit(pluginRoot)
  const external = (value) => {
    const candidate = resolve(cwd, value)
    if (inRepo) {
      try { if (realpathSync(candidate) === inRepo) return { dir: inRepo } } catch {}
    }
    if (!matches(candidate)) return { missing: true, explicit: true, rejected: [candidate] }
    return { dir: realpathSync(candidate) }
  }
  if (arg) return external(arg)
  const fromEnv = env[KIT.env]?.trim()
  if (fromEnv) return external(fromEnv)
  if (inRepo) return { dir: inRepo }
  const rejected = []
  if (discover) {
    for (const candidate of [join(cwd, KIT.name), cwd]) {
      if (matches(candidate)) return { dir: realpathSync(candidate) }
      if (isKit(candidate)) rejected.push(candidate)
    }
  }
  return { missing: true, explicit: false, ...(rejected.length ? { rejected } : {}) }
}

export function shownFolder(dir, cwd = process.cwd()) {
  const rel = relative(cwd, dir)
  if (rel === '') return '.'
  if (!rel.startsWith('..') && !isAbsolute(rel)) return `.${sep}${rel}`
  return 'the folder you pointed at (--kit or SITEBREW_DIR) / 지정한 폴더'
}

export function kitRange(pluginRoot) {
  try {
    const compat = JSON.parse(readFileSync(join(pluginRoot, 'compat.json'), 'utf8'))
    const manifest = JSON.parse(readFileSync(join(pluginRoot, '.claude-plugin', 'plugin.json'), 'utf8'))
    return compat.guides?.[manifest.version]?.sitebrew?.range ?? null
  } catch {
    return null
  }
}

export function kitIntegrity(pluginRoot) {
  try {
    const compat = JSON.parse(readFileSync(join(pluginRoot, 'compat.json'), 'utf8'))
    const i = compat.kitIntegrity
    return i?.algorithm && i?.packages && i?.packageJson && i?.packageLock ? i : null
  } catch {
    return null
  }
}
