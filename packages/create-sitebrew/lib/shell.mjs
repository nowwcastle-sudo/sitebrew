import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const IS_WIN = process.platform === 'win32'

export function resolveCommand(name) {
  if (!IS_WIN || path.isAbsolute(name)) return name
  for (const dir of (process.env.PATH ?? '').split(';').filter(Boolean)) {
    for (const ext of ['.exe', '.com', '.cmd', '.bat']) {
      const file = path.join(dir, name + ext)
      if (fs.existsSync(file)) return file
    }
  }
  return null
}

const CMD_UNSAFE = /["%&|<>^\r\n]/

export function run(command, args, { inherit = false } = {}) {
  const file = resolveCommand(command)
  if (!file) return { status: null, stdout: '', stderr: '', missing: true }
  const stdio = inherit ? 'inherit' : ['ignore', 'pipe', 'pipe']
  if (IS_WIN && /\.(cmd|bat)$/i.test(file)) {
    const bad = args.find((a) => CMD_UNSAFE.test(a))
    if (bad !== undefined) throw new Error(`argument has a character that cmd.exe cannot take safely: ${bad}`)
    const line = [file, ...args].map((a) => `"${a}"`).join(' ')
    const comspec = process.env.ComSpec ?? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
    const r = spawnSync(comspec, ['/d', '/s', '/c', `"${line}"`], { stdio, encoding: 'utf8', windowsVerbatimArguments: true })
    return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
  }
  const r = spawnSync(file, args, { stdio, encoding: 'utf8' })
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
}

export const has = (command, args = ['--version']) => run(command, args).status === 0

export function compareVersions(a, b) {
  const parts = (v) => String(v).replace(/^v/, '').split('.').map((x) => Number.parseInt(x, 10) || 0)
  const [pa, pb] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

const under = (p, root) => {
  const a = path.resolve(p).toLowerCase()
  const b = path.resolve(root).toLowerCase()
  return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep)
}

export function isProtectedFolder(p, env = process.env) {
  if (!IS_WIN) return false
  return [env.windir ?? env.SystemRoot, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432].filter(Boolean).some((root) => under(p, root))
}

export function isOneDrivePath(p, env = process.env) {
  if (!IS_WIN) return false
  return /\\OneDrive/i.test(path.resolve(p)) || [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].filter(Boolean).some((root) => under(p, root))
}

export function saveUserEnv(name, value) {
  if (process.env.SITEBREW_TEST_USERENV) {
    fs.appendFileSync(process.env.SITEBREW_TEST_USERENV, `${name}=${value}\n`)
    return true
  }
  if (!IS_WIN) return false
  return run('setx', [name, value]).status === 0
}

function registryPath() {
  if (process.env.SITEBREW_REGISTRY_PATH !== undefined) return process.env.SITEBREW_REGISTRY_PATH
  const ps = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const read = (scope) => spawnSync(ps, ['-NoProfile', '-Command', `[Environment]::GetEnvironmentVariable('Path','${scope}')`], { encoding: 'utf8' }).stdout?.trim() ?? ''
  return [read('Machine'), read('User')].filter(Boolean).join(';')
}

export function refreshPath() {
  if (!IS_WIN) return
  const fresh = registryPath().split(';').filter(Boolean)
  const seen = new Set(fresh.map((p) => p.toLowerCase()))
  const old = (process.env.PATH ?? '').split(';').filter((p) => p && !seen.has(p.toLowerCase()))
  process.env.PATH = [...fresh, ...old].join(';')
}
