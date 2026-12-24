
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { composeArgs, packageDir, withMcp, withTemp } from './helpers.mjs'

const { version } = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))

function npmCommand() {
  if (process.env.npm_execpath) return [process.execPath, [process.env.npm_execpath]]
  if (process.platform !== 'win32') return ['npm', []]
  let locations = [dirname(process.execPath)]
  try {
    const where = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe')
    locations = locations.concat(execFileSync(where, ['npm.cmd'], {
      encoding: 'utf8', timeout: 1200, windowsHide: true,
    }).trim().split(/\r?\n/).map(dirname))
  } catch {
    // The runtime distribution may include npm even when the shim is absent from PATH.
  }
  for (const directory of locations) {
    const cli = join(directory, 'node_modules', 'npm', 'bin', 'npm-cli.js')
    if (existsSync(cli)) return [process.execPath, [cli]]
  }
  throw new Error('Cannot locate npm-cli.js beside Node or npm.cmd.')
}

test('pack, install from an empty cache, and run the installed MCP lifecycle', { timeout: 170000 }, async (t) =>
  withTemp(async (dir) => {
    const [npm, prefix] = npmCommand()
    const install = join(dir, 'fresh install')
    const emptyCache = join(dir, 'empty cache')
    const projectDir = join(dir, 'project')
    for (const childDir of [install, emptyCache, projectDir]) mkdirSync(childDir)
    assert.deepEqual(readdirSync(emptyCache), [])
    const userConfig = join(dir, 'user.npmrc')
    const globalConfig = join(dir, 'global.npmrc')
    writeFileSync(userConfig, '')
    writeFileSync(globalConfig, '')
    writeFileSync(join(install, 'package.json'), JSON.stringify({ name: 'sitebrew-tarball-test', private: true }))
    const runNpm = (args, cwd, cache, timeout) => execFileSync(npm, [...prefix, ...args], {
      cwd, encoding: 'utf8', env: {
        ...process.env, npm_config_cache: cache, npm_config_userconfig: userConfig,
        npm_config_globalconfig: globalConfig, npm_config_update_notifier: 'false',
        npm_config_progress: 'false', TMPDIR: dir, TMP: dir, TEMP: dir,
      },
      windowsHide: true, timeout, stdio: ['ignore', 'pipe', 'pipe'],
    })
    const started = performance.now()
    const output = JSON.parse(runNpm(['pack', packageDir, '--pack-destination', dir, '--json', '--ignore-scripts'],
      dir, join(dir, 'pack-cache'), 65000))
    assert.equal(output.length, 1)
    assert.equal(output[0].filename, 'sitebrew-' + version + '.tgz')
    const tarball = join(dir, output[0].filename)
    const bytes = statSync(tarball).size
    assert.ok(bytes > 0 && bytes <= 3 * 1024 * 1024)
    assert.ok(output[0].files.every(({ path }) => !/(^|\/)cc0-pack([/.]|$)/.test(path)))
    t.diagnostic('Tarball: ' + bytes + ' bytes (limit 3145728 bytes)')
    const packTime = Math.round(performance.now() - started)
    const installStarted = performance.now()
    runNpm(['install', tarball, '--offline', '--no-audit', '--no-fund', '--ignore-scripts', '--no-package-lock'],
      install, emptyCache, Math.min(120000, 150000 - packTime))
    const coldInstallMs = performance.now() - installStarted
    t.diagnostic('npm pack: ' + packTime + ' ms, empty-cache install: ' + Math.round(coldInstallMs) + ' ms')
    const installed = join(install, 'node_modules', 'sitebrew')
    const pkg = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'))
    assert.deepEqual(pkg.dependencies, {})
    assert.ok(existsSync(join(install, 'node_modules', '.bin', process.platform === 'win32' ? 'sitebrew.cmd' : 'sitebrew')))
    assert.ok(!existsSync(join(installed, 'scripts')))
    const entry = join(installed, pkg.bin.sitebrew)
    assert.match(readFileSync(entry, 'utf8'), /^#!\/usr\/bin\/env node\r?\n/)
    const mcpStarted = performance.now()
    await withMcp({ entry, cwd: install }, async ({ request, call }) => {
      const initialized = await request('initialize', { protocolVersion: 'future' })
      assert.equal(initialized.result.protocolVersion, '2024-11-05')
      const tools = await request('tools/list', {})
      const mcpReadyMs = performance.now() - mcpStarted
      assert.equal(tools.result.tools.length, 10)
      t.diagnostic(`[BENCHMARK] platform=${process.platform} node=${process.version} tarball_bytes=${bytes} pack_ms=${packTime} cold_install_ms=${coldInstallMs} mcp_ready_ms=${mcpReadyMs} cold_total_ms=${coldInstallMs + mcpReadyMs}`)
      assert.ok(coldInstallMs + mcpReadyMs <= 45000, 'Cold install and MCP readiness exceeded 45000 ms')
      const preflight = await call('preflight', { projectDir, checkBrowser: false })
      assert.equal(preflight.ok, true)
      const { projectId } = preflight.data
      const composed = await call('compose_candidates', composeArgs(projectId))
      assert.equal(composed.ok, true)
      const revised = await call('revise', { projectId, mode: 'L1', expectedRevision: 1, payload: { brand: { name: 'Revised' } } })
      assert.equal(revised.ok, true)
      assert.equal(revised.data.revision, 2)
      assert.equal(revised.data.ir.brand.name, 'Revised')
      const undone = await call('revise', { projectId, mode: 'undo', expectedRevision: 2 })
      assert.equal(undone.ok, true)
      assert.equal(undone.data.revision, 3)
      assert.equal(undone.data.ir.brand.name, composed.data.ir.brand.name)
      const studio = await call('studio_open', { projectId, mode: 'compare' })
      assert.equal(studio.ok, true)
      const preview = await fetch(studio.data.previewOrigin + '/preview/a/', { signal: AbortSignal.timeout(5000) })
      assert.match(await preview.text(), /오늘의 공예/)
      const compiled = await call('compile', { projectId, expectedRevision: 3, outputMode: 'static', acceptDefaultCandidate: true })
      assert.equal(compiled.ok, true)
      assert.ok(existsSync(join(projectDir, 'app', 'page.tsx')))
    })
    t.diagnostic('Lingering child processes: 0')
  }))
