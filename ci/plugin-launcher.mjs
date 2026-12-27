// The installed Codex MCP host does not expand plugin-root variables. Embed
// this same reviewable function in both manifests. Never resolve from the project.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

async function start() {
  const fs = await import('node:fs')
  const { homedir } = await import('node:os')
  const { join, isAbsolute } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const [, pin, mode] = process.argv
  if (!/^sitebrew@\d+\.\d+\.\d+$/.test(pin) || mode !== 'mcp') throw Error('Invalid Sitebrew MCP pin')
  const version = pin.slice('sitebrew@'.length)
  const home = homedir()
  if (!isAbsolute(home)) throw Error('Sitebrew needs a user home directory')
  const base = join(fs.realpathSync(home), '.cache', 'sitebrew', 'mcp-v1')
  const dest = join(base, version)
  function entry(root) {
    const pkg = join(root, 'node_modules', 'sitebrew')
    const meta = JSON.parse(fs.readFileSync(join(pkg, 'package.json'), 'utf8'))
    const bin = join(pkg, 'bin', 'sitebrew.mjs')
    if (meta.name !== 'sitebrew' || meta.version !== version || meta.bin?.sitebrew !== 'bin/sitebrew.mjs' ||
        [root, join(root, 'node_modules'), pkg, join(pkg, 'bin')].some(dir => !fs.lstatSync(dir).isDirectory()) ||
        !fs.lstatSync(bin).isFile()) {
      throw Error('Invalid cached Sitebrew runtime for ' + pin)
    }
    return bin
  }
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(base, { recursive: true, mode: 0o700 })
    const temp = fs.mkdtempSync(join(base, 'install-'))
    try {
      const { execFileSync } = await import('node:child_process')
      const args = ['install', '--prefix', '.', '--ignore-scripts', '--no-audit', '--no-fund',
        '--no-package-lock', '--no-save', '--prefer-offline', '--no-bin-links', pin]
      const win = process.platform === 'win32'
      execFileSync(win ? join(process.env.SystemRoot, 'System32', 'cmd.exe') : 'npm', win ? ['/d', '/c', 'npm.cmd', ...args] : args,
        { cwd: temp, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'] })
      entry(temp)
      // Two hosts can install the same release at once. Only publish complete trees.
      try { fs.renameSync(temp, dest) } catch (error) { if (!fs.existsSync(dest)) throw error }
    } finally {
      fs.rmSync(temp, { recursive: true, force: true })
    }
  }
  const bin = entry(dest)
  process.argv[1] = bin
  await import(pathToFileURL(bin).href)
}

export function launcher(version) {
  const source = '(' + start.toString().replaceAll('\r\n', '\n') + ')()'
  return { command: 'node', args: ['--input-type=module', '--eval', 'await ' + source, 'sitebrew@' + version, 'mcp'] }
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--write') {
  const root = new URL('../plugins/sitebrew/', import.meta.url)
  const file = new URL('.claude-plugin/plugin.json', root)
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  const mcpServers = { sitebrew: launcher(manifest.version) }
  const line = '  "mcpServers": ' + JSON.stringify(mcpServers) + ','
  const json = JSON.stringify({ ...manifest, mcpServers: null }, null, 2)
  writeFileSync(file, json.replace('  "mcpServers": null,', () => line) + '\n')
  const codex = { mcpServers: { sitebrew: { ...mcpServers.sitebrew, startup_timeout_sec: 60 } } }
  writeFileSync(new URL('.mcp.json', root), JSON.stringify(codex, null, 2) + '\n')
}
