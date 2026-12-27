import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { withTemp } from '../packages/sitebrew/test/helpers.mjs'
import { launcher } from './plugin-launcher.mjs'

test('a host update selects its own release, never the project, latest, or the previous pin', () =>
  withTemp((root) => {
    const home = join(root, 'user home')
    const cwd = join(root, '프로젝트')
    const make = (base, version) => {
      const pkg = join(base, 'node_modules', 'sitebrew')
      mkdirSync(join(pkg, 'bin'), { recursive: true })
      writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'sitebrew', version, bin: { sitebrew: 'bin/sitebrew.mjs' } }))
      writeFileSync(join(pkg, 'bin', 'sitebrew.mjs'),
        'console.log(JSON.stringify([' + JSON.stringify(version) + ',process.argv.slice(2),process.cwd(),process.env.CUSTOM_MEDIA_DIR]))')
    }
    make(cwd, '99.0.0')
    const cache = join(home, '.cache', 'sitebrew', 'mcp-v1')
    make(join(cache, '1.0.0'), '1.0.0')
    make(join(cache, '1.0.1'), '1.0.1')
    make(join(cache, '1.0.2'), '1.0.1')
    const run = (version) => spawnSync(process.execPath, launcher(version).args, {
      cwd, encoding: 'utf8', windowsHide: true, timeout: 15000,
      env: { ...process.env, PATH: '', HOME: home, USERPROFILE: home, CUSTOM_MEDIA_DIR: 'local photos' },
    })
    for (const version of ['1.0.0', '1.0.1', '1.0.0']) {
      const result = run(version)
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(JSON.parse(result.stdout), [version, ['mcp'], cwd, 'local photos'])
    }
    for (const version of ['1.0.2', 'latest', '2.0.0 --dry-run']) {
      const result = run(version)
      assert.equal(result.status, 1)
      assert.equal(result.stdout, '')
      assert.match(result.stderr, /Invalid (cached Sitebrew runtime|Sitebrew MCP pin)/)
    }
  }))
