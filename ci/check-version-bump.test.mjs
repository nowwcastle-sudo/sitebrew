import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { check, judge, MANIFEST } from '../.github/check-version-bump.mjs'

const plugin = 'plugins/sitebrew'
const version = '1.0.0'
const compatPath = plugin + '/compat.json'
const baseCompat = {
  schema: 1, engines: { node: '>=24' }, kitIntegrity: { packages: 'a'.repeat(64) },
  guides: {
    [version]: { sitebrew: { tag: 'v' + version, commit: 'pending-release' } },
    '0.9.0': { sitebrew: { commit: 'b'.repeat(40) } },
  },
}
const pinned = (commit) => ({
  ...structuredClone(baseCompat), kitIntegrity: { packages: 'c'.repeat(64) },
  guides: { ...structuredClone(baseCompat.guides),
    [version]: { sitebrew: { tag: 'v' + version, commit } } },
})

const cases = [
  ['Step 7b pin', () => {}, true],
  ['engines.node change', (compat) => { compat.engines.node = '>=20' }, false],
  ['other plugin file', (compat, files) => { files.push(plugin + '/extra.md') }, false],
  ['pending-release pin', (compat) => { compat.guides[version].sitebrew.commit = 'pending-release' }, false],
  ['different commit from tag', (compat) => {
    const pin = compat.guides[version].sitebrew
    pin.commit = (pin.commit[0] === 'a' ? 'b' : 'a') + pin.commit.slice(1)
  }, false],
  ['other guide version', (compat) => { compat.guides['0.9.0'].sitebrew.commit = 'c'.repeat(40) }, false],
  ['current guide tag change', (compat) => { compat.guides[version].sitebrew.tag = 'v9.9.9' }, false],
  ['additional top-level field', (compat) => { compat.extra = {} }, false],
]

test('judge limits the unchanged-version exception to valid release pins', () => {
  const tagCommit = 'd'.repeat(40)
  const input = { plugin, baseVersion: version, headVersion: version, baseCompat, tagCommit }
  for (const [name, edit, ok] of cases) {
    const headCompat = pinned(tagCommit.toUpperCase())
    const changedFiles = [compatPath, 'README.md', plugin + '/.github/notes.md']
    edit(headCompat, changedFiles)
    assert.equal(judge({ ...input, changedFiles, headCompat }).ok, ok, name)
  }
  const valid = { ...input, changedFiles: [compatPath], headCompat: pinned(tagCommit) }
  assert.equal(judge({ ...valid, baseCompat: null }).ok, false)
  assert.equal(judge({ ...valid, headCompat: ['invalid shape'] }).ok, false)
  assert.equal(judge({ ...valid, tagCommit: null }).ok, true)
})

test('check reads the merge base and verifies the annotated release tag', (t) => {
  const repo = mkdtempSync(join(tmpdir(), 'sitebrew-version-'))
  t.after(() => rmSync(repo, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim()
  const write = (file, contents) => writeFileSync(join(repo, file), contents)
  const save = () => {
    git('add', '.')
    git('-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'fixture')
    return git('rev-parse', 'HEAD')
  }
  git('init', '--quiet')
  git('config', 'user.name', 'Fixture')
  git('config', 'user.email', 'fixture@example.invalid')
  mkdirSync(join(repo, plugin, dirname(MANIFEST)), { recursive: true })
  write(plugin + '/' + MANIFEST, JSON.stringify({ name: 'sitebrew', version }))
  write(compatPath, JSON.stringify(baseCompat))
  const tagCommit = save()
  git('-c', 'tag.gpgSign=false', 'tag', '-am', 'Release', 'v' + version, tagCommit)
  const advancedCompat = structuredClone(baseCompat)
  advancedCompat.engines.node = '>=25'
  write(compatPath, JSON.stringify(advancedCompat))
  const base = save()
  git('checkout', '--quiet', '--detach', tagCommit)

  for (const [name, edit, ok] of cases) {
    git('reset', '--hard', '--quiet', tagCommit)
    const headCompat = pinned(tagCommit)
    const extraFiles = []
    edit(headCompat, extraFiles)
    write(compatPath, JSON.stringify(headCompat))
    for (const file of extraFiles) write(file, 'additional plugin change')
    const head = save()
    assert.equal(check({ repo, plugin, base, head }).ok, ok, name)
  }
  git('reset', '--hard', '--quiet', tagCommit)
  write(compatPath, '{ invalid json')
  assert.equal(check({ repo, plugin, base, head: save() }).ok, false)
})
