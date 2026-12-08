// fill-install-commit: the README install lines become the commit-pinned form get.ps1 checks (daybreak 4 — a moved tag must not install other code).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { COMMIT_FILES, COMPAT, CONSTANTS, FILES, fill, fillCommitCommands, fillCompatCommit, fillReleaseCommit, fillText, pinLine } from './fill-install-commit.mjs'

const SHA = 'a'.repeat(40)
const OLD_SHA = 'b'.repeat(40)
const TAG_LINE = 'irm https://raw.githubusercontent.com/someone/sitebrew/v9.9.9/get.ps1 | iex'
const doc = (eol = '\n') => ['```powershell', TAG_LINE, '```', '', '```powershell', "$env:SITEBREW_WHATIF = '1'", TAG_LINE, '```', pinLine('someone', OLD_SHA), 'irm https://raw.githubusercontent.com/someone/sitebrew/v9.9.8/get.ps1 | iex'].join(eol)

test('current tag and prior pinned lines become the new immutable line; other tag lines stay', () => {
  const r = fillText(doc(), 'v9.9.9', SHA)
  assert.equal(r.changed, 3)
  const lines = r.text.split('\n')
  assert.equal(lines[1], pinLine('someone', SHA))
  assert.match(lines[1], /^\$env:SITEBREW_COMMIT = 'a{40}'; irm https:\/\/raw\.githubusercontent\.com\/someone\/sitebrew\/a{40}\/get\.ps1 \| iex; Remove-Item Env:SITEBREW_COMMIT$/)
  assert.equal(lines[6], pinLine('someone', SHA))
  assert.equal(lines[8], pinLine('someone', SHA))
  assert.equal(lines[9], 'irm https://raw.githubusercontent.com/someone/sitebrew/v9.9.8/get.ps1 | iex')
})

test('a second run changes nothing and counts the lines as already pinned; CRLF files keep CRLF', () => {
  const once = fillText(doc('\r\n'), 'v9.9.9', SHA)
  assert.ok(once.text.split('\r\n')[1].startsWith('$env:SITEBREW_COMMIT'))
  const twice = fillText(once.text, 'v9.9.9', SHA)
  assert.equal(twice.text, once.text)
  assert.deepEqual([twice.changed, twice.pinned], [0, 3])
})

test('fill: every README and AGENT_INSTALL get the same line; a bad SHA is code 2, no line for the tag is code 1', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fill-commit-'))
  try {
    for (const f of FILES) fs.writeFileSync(path.join(root, f), doc())
    fs.mkdirSync(path.dirname(path.join(root, CONSTANTS)), { recursive: true })
    fs.writeFileSync(path.join(root, CONSTANTS), `export const TAG = 'v9.9.9'\nexport const COMMIT = '${OLD_SHA}'\n`)
    fs.mkdirSync(path.dirname(path.join(root, COMPAT)), { recursive: true })
    fs.writeFileSync(path.join(root, COMPAT), `{"kitIntegrity":{},"guides":{"9.9.9":{"sitebrew":{"tag": "v9.9.9", "commit": "${OLD_SHA}"}}}}`)
    for (const file of COMMIT_FILES) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      fs.writeFileSync(path.join(root, file), `git -C sitebrew fetch --quiet --depth 1 origin ${OLD_SHA}\n`)
    }
    assert.throws(() => fill(root, 'v9.9.9', 'abc'), (e) => e.code === 2)
    assert.throws(() => fill(root, '9.9.9', SHA), (e) => e.code === 2)
    assert.throws(() => fill(root, 'v1.0.0', SHA), (e) => e.code === 1)
    const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
    fs.mkdirSync(path.join(root, 'factory'))
    fs.writeFileSync(path.join(root, 'factory/doctor.mjs'), '// factory fixture\n')
    fs.writeFileSync(path.join(root, 'package.json'), '{}\n')
    fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n')
    git('init', '--quiet')
    git('add', 'factory', 'package.json', 'package-lock.json')
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'fixture')
    const commit = git('rev-parse', 'HEAD')
    fs.writeFileSync(path.join(root, 'package-lock.json'), 'uncommitted\n')
    const report = fill(root, 'v9.9.9', commit)
    assert.deepEqual(report.map((r) => r.changed), [...FILES.map(() => 3), 1, 2, ...COMMIT_FILES.map(() => 1)])
    const texts = new Set(FILES.map((f) => fs.readFileSync(path.join(root, f), 'utf8')))
    assert.equal(texts.size, 1, 'the code blocks stay byte-identical across the languages')
    assert.match(fs.readFileSync(path.join(root, CONSTANTS), 'utf8'), new RegExp(`COMMIT = '${commit}'`))
    assert.match(fs.readFileSync(path.join(root, COMPAT), 'utf8'), new RegExp(`"commit": "${commit}"`))
    const { kitIntegrity } = JSON.parse(fs.readFileSync(path.join(root, COMPAT), 'utf8'))
    assert.equal(kitIntegrity.algorithm, 'sha256-tree-v1')
    assert.match(kitIntegrity.factory, /^[0-9a-f]{64}$/)
    assert.equal(kitIntegrity.packageJson, kitIntegrity.packageLock, 'hashes the committed package-lock, not the working copy')
    for (const file of COMMIT_FILES) assert.ok(fs.readFileSync(path.join(root, file), 'utf8').includes(`origin ${commit}`))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('the npm release commit is replaced once and then remains stable', () => {
  const before = `export const TAG = 'v9.9.9'\nexport const COMMIT = '${OLD_SHA}'\n`
  const once = fillReleaseCommit(before, SHA)
  assert.deepEqual([once.changed, once.pinned], [1, 0])
  const twice = fillReleaseCommit(once.text, SHA)
  assert.deepEqual([twice.changed, twice.pinned, twice.text], [0, 1, once.text])
})

test('plugin metadata and install commands receive the same immutable commit', () => {
  const compat = fillCompatCommit(`{"tag": "v9.9.9", "commit": "${OLD_SHA}"}`, 'v9.9.9', SHA)
  assert.deepEqual([compat.changed, compat.pinned], [1, 0])
  const commands = fillCommitCommands(`git -C sitebrew fetch --quiet --depth 1 origin ${OLD_SHA}\n`, SHA)
  assert.deepEqual([commands.changed, commands.pinned], [1, 0])
  assert.ok(commands.text.includes(`origin ${SHA}`))
})
