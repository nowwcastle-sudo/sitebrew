import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const tag = `v${JSON.parse(read('package.json')).version}`

test('release installers share the current version and immutable commit', () => {
  const bootstrap = read('get.ps1')
  const installer = read('install.ps1')
  const constants = read('packages/create-sitebrew/lib/constants.mjs')
  const commit = constants.match(/export const COMMIT = '([0-9a-f]{40})'/)?.[1]
  const compat = JSON.parse(read('plugins/sitebrew/compat.json'))
  assert.equal(bootstrap.match(/\$tag\s*=\s*'([^']+)'/)?.[1], tag)
  assert.equal(installer.match(/\[string\]\$Tag\s*=\s*'([^']+)'/)?.[1], tag)
  assert.match(commit ?? '', /^[0-9a-f]{40}$/)
  assert.equal(compat.guides[tag.slice(1)].sitebrew.commit, commit)
  for (const file of ['README.md', 'README.ko.md', 'README.zh-CN.md', 'README.es.md', 'README.ja.md', 'AGENT_INSTALL.md']) {
    assert.ok(read(file).includes(`/sitebrew/${commit}/get.ps1`), `${file} must publish the npm package's immutable commit`)
  }
  const cli = spawnSync(process.execPath, ['packages/create-sitebrew/bin/create-sitebrew.mjs', '--help'], { cwd: root, encoding: 'utf8' })
  assert.equal(cli.status, 0, cli.stderr)
  assert.ok(cli.stdout.includes(`--ref ${commit}`), 'create-sitebrew help must name the immutable default')
  for (const file of ['plugins/sitebrew/skills/setup/references/install-steps.md', 'plugins/sitebrew/skills/guide/references/launch-factory.md', 'plugins/sitebrew/skills/guide/references/web-factory.md']) {
    const source = read(file)
    assert.ok(source.includes(`fetch --quiet --depth 1 origin ${commit}`), `${file} must fetch the immutable release commit`)
    assert.ok([...source.matchAll(/\b[0-9a-f]{40}\b/g)].every((m) => m[0] === commit), `${file} must not retain another release commit`)
    assert.doesNotMatch(source, /git clone --branch v\d/)
  }
})

test('bootstrap and installers enforce immutable release content before use', () => {
  const bootstrap = read('get.ps1')
  const installer = read('install.ps1')
  const cli = read('packages/create-sitebrew/lib/cli.mjs')
  const digest = createHash('sha256').update(readFileSync(new URL('../install.ps1', import.meta.url))).digest('hex')
  assert.equal(bootstrap.match(/\$installerSha256\s*=\s*'([0-9a-f]{64})'/)?.[1], digest)
  assert.match(bootstrap, /if \(-not \$env:SITEBREW_COMMIT\)/)
  assert.match(bootstrap, /\$actualSha256 -ne \$installerSha256/)
  assert.ok(bootstrap.indexOf('$actualSha256 -ne $installerSha256') < bootstrap.indexOf('[scriptblock]::Create($text)'))
  assert.match(installer, /fetch', '--quiet', '--depth', '1', 'origin', \$Commit/)
  assert.doesNotMatch(installer, /clone --quiet --branch \$Tag/)
  assert.match(installer, /remote', 'get-url', 'origin'/)
  assert.match(installer, /status', '--porcelain=v1', '--untracked-files=no'/)
  assert.match(cli, /fetch', '--quiet', '--depth', '1', 'origin', o\.ref/)
  assert.match(cli, /head\.stdout\.trim\(\) !== o\.ref/)
  assert.match(cli, /origin\.stdout\.trim\(\) !== url/)
  assert.match(cli, /tree\.stdout\.trim\(\)/)
  const pluginPlan = read('plugins/sitebrew/scripts/lib/install-items.json')
  const pluginDoctor = read('plugins/sitebrew/scripts/doctor.mjs')
  assert.match(pluginPlan, /"origin",\s*"\{commit\}"/)
  assert.doesNotMatch(pluginPlan, /"--branch"/)
  assert.match(pluginDoctor, /head === commit/)
  assert.match(pluginDoctor, /'moved-tag'/)
  const pluginKit = read('plugins/sitebrew/scripts/lib/kit.mjs')
  assert.match(pluginKit, /remote', 'get-url', 'origin'/)
  assert.match(pluginKit, /status', '--porcelain=v1', '--untracked-files=no'/)
  assert.match(pluginDoctor, /releaseCheckoutMatches/)
  assert.doesNotMatch(pluginDoctor, /return ok\('sitebrew'.*another release/)
  assert.doesNotMatch(pluginDoctor, /return ok\('sitebrew'.*no git metadata/)
  assert.match(pluginDoctor, /'unpinned-release'/)
})
