#!/usr/bin/env node
// After the release tag is pushed: bind every public installer to the tag's immutable commit.
//   node ci/fill-install-commit.mjs vX.Y.Z [--commit <40-hex SHA>] [--root <repository folder>]
// A tag can be moved by anyone with write access; a commit address cannot. The PowerShell line supplies SITEBREW_COMMIT, while the exact-version
// npm package records the same commit in constants.mjs. Both installers refuse content with another identity (docs/RELEASING.md step 7b).
// The SHA cannot be written inside the tagged commit itself (a commit cannot contain its own hash), so this runs on main after the tag.
// Exit: 0 = written (or already pinned to this commit) · 1 = no install line for this tag found · 2 = usage, bad SHA or tag not found.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { digestFactory, digestManifest } from '../plugins/sitebrew/scripts/lib/kit.mjs'

export const FILES = ['README.md', 'README.ko.md', 'README.zh-CN.md', 'README.es.md', 'README.ja.md', 'AGENT_INSTALL.md']
export const CONSTANTS = 'packages/create-sitebrew/lib/constants.mjs'
export const COMPAT = 'plugins/sitebrew/compat.json'
export const COMMIT_FILES = ['plugins/sitebrew/skills/setup/references/install-steps.md', 'plugins/sitebrew/skills/guide/references/launch-factory.md', 'plugins/sitebrew/skills/guide/references/web-factory.md']
const SHA = /^[0-9a-f]{40}$/

/** The tag form `irm …/sitebrew/vX.Y.Z/get.ps1 | iex` → the commit-pinned form; the variable is removed again after the run. */
export function pinLine(owner, sha) {
  return `$env:SITEBREW_COMMIT = '${sha}'; irm https://raw.githubusercontent.com/${owner}/sitebrew/${sha}/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT`
}

/** Rewrites one file's text. Returns { text, changed, pinned } — pinned counts lines already in the commit-pinned form for this SHA. */
export function fillText(text, tag, sha) {
  const tagLine = new RegExp(`^irm https://raw\\.githubusercontent\\.com/([A-Za-z0-9-]+)/sitebrew/${tag.replace(/\./g, '\\.')}/get\\.ps1 \\| iex$`)
  const pinnedLine = /^\$env:SITEBREW_COMMIT = '([0-9a-f]{40})'; irm https:\/\/raw\.githubusercontent\.com\/([A-Za-z0-9-]+)\/sitebrew\/([0-9a-f]{40})\/get\.ps1 \| iex; Remove-Item Env:SITEBREW_COMMIT$/
  let changed = 0
  let pinned = 0
  const lines = text.split('\n').map((raw) => {
    const cr = raw.endsWith('\r') ? '\r' : ''
    const line = cr ? raw.slice(0, -1) : raw
    const existing = pinnedLine.exec(line)
    if (existing && existing[1] === sha && existing[3] === sha) { pinned++; return raw }
    const tagged = tagLine.exec(line)
    const owner = tagged?.[1] ?? existing?.[2]
    if (!owner) return raw
    changed++
    return pinLine(owner, sha) + cr
  })
  return { text: lines.join('\n'), changed, pinned }
}

/** Replaces the immutable commit bundled in the exact-version npm installer. */
export function fillReleaseCommit(text, sha) {
  const re = /export const COMMIT = '([0-9a-f]{40})'/
  const m = re.exec(text)
  if (!m) throw Object.assign(new Error(`${CONSTANTS}: COMMIT not found`), { code: 1 })
  if (m[1] === sha) return { text, changed: 0, pinned: 1 }
  return { text: text.replace(re, `export const COMMIT = '${sha}'`), changed: 1, pinned: 0 }
}

/** Adds or replaces the current plugin guide's immutable release mapping. */
export function fillCompatCommit(text, tag, sha) {
  const escaped = tag.replace(/\./g, '\\.')
  const re = new RegExp(`("tag": "${escaped}")(?:, "commit": "([0-9a-f]{40})")?`)
  const m = re.exec(text)
  if (!m) throw Object.assign(new Error(`${COMPAT}: ${tag} not found`), { code: 1 })
  if (m[2] === sha) return { text, changed: 0, pinned: 1 }
  return { text: text.replace(re, `$1, "commit": "${sha}"`), changed: 1, pinned: 0 }
}

/** Replaces commit operands in generated/manual plugin install commands. */
export function fillCommitCommands(text, sha) {
  let changed = 0
  let pinned = 0
  const next = text.replace(/[0-9a-f]{40}/g, (before) => {
    if (before === sha) { pinned++; return before }
    changed++
    return sha
  })
  return { text: next, changed, pinned }
}

/** Hash committed inputs even when the release operator's working tree has other changes. */
export function releaseIntegrity(root, sha) {
  const git = (args, options = {}) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 128 * 1024 * 1024, ...options })
  const records = git(['ls-tree', '-r', '-z', sha, '--', 'factory', 'package.json', 'package-lock.json'], { encoding: 'utf8' })
    .split('\0').filter(Boolean).map((line) => {
      const tab = line.indexOf('\t')
      const [mode, type, oid] = line.slice(0, tab).split(' ')
      if (type !== 'blob') throw new Error('release integrity requires regular blobs or symlinks')
      return { path: line.slice(tab + 1), mode: mode === '120000' ? mode : '100644', oid }
    })
  const factory = records.filter((record) => record.path.startsWith('factory/'))
  const read = (file) => digestManifest(git(['show', sha + ':' + file]), file)
  if (!factory.length) throw new Error('release integrity requires a committed factory tree')
  factory.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
  const blobs = git(['cat-file', '--batch'], { input: factory.map((entry) => entry.oid).join('\n') + '\n' })
  let offset = 0
  const entries = factory.map(({ path, mode, oid }) => {
    const end = blobs.indexOf(10, offset)
    const [actual, type, size] = blobs.toString('ascii', offset, end).split(' ')
    const length = Number(size)
    if (actual !== oid || type !== 'blob' || !Number.isSafeInteger(length) || blobs[end + 1 + length] !== 10) {
      throw new Error('could not read committed factory blob: ' + path)
    }
    offset = end + length + 2
    return { path: path.slice('factory/'.length), mode, bytes: blobs.subarray(end + 1, offset - 1) }
  })
  return { algorithm: 'sha256-tree-v1', factory: digestFactory(entries), packageJson: read('package.json'), packageLock: read('package-lock.json') }
}

export function fill(root, tag, sha) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag ?? '')) throw Object.assign(new Error('usage: node ci/fill-install-commit.mjs vX.Y.Z [--commit <sha>]'), { code: 2 })
  if (!SHA.test(sha ?? '')) throw Object.assign(new Error(`not a full 40-character commit SHA: ${sha}`), { code: 2 })
  const constantsFile = path.join(root, CONSTANTS)
  const constantsBefore = fs.readFileSync(constantsFile, 'utf8')
  const constantsTag = constantsBefore.match(/export const TAG = '(v\d+\.\d+\.\d+)'/)?.[1]
  if (constantsTag !== tag) throw Object.assign(new Error(`${tag} is not the installer release ${constantsTag ?? '(missing TAG)'}`), { code: 1 })
  const integrity = releaseIntegrity(root, sha)
  const report = []
  for (const rel of FILES) {
    const file = path.join(root, rel)
    const before = fs.readFileSync(file, 'utf8')
    const r = fillText(before, tag, sha)
    if (r.text !== before) fs.writeFileSync(file, r.text)
    report.push({ file: rel, changed: r.changed, pinned: r.pinned })
  }
  if (report.every((r) => r.changed + r.pinned === 0)) throw Object.assign(new Error(`no install line for ${tag} found in ${FILES.join(', ')}`), { code: 1 })
  const constants = fillReleaseCommit(constantsBefore, sha)
  if (constants.text !== constantsBefore) fs.writeFileSync(constantsFile, constants.text)
  report.push({ file: CONSTANTS, changed: constants.changed, pinned: constants.pinned })
  const compatFile = path.join(root, COMPAT)
  const compatBefore = fs.readFileSync(compatFile, 'utf8')
  const compat = fillCompatCommit(compatBefore, tag, sha)
  const field = /("kitIntegrity":[ \t]*)\{[^}]*\}/
  if (!field.test(compat.text)) throw new Error(COMPAT + ': kitIntegrity not found')
  const eol = compatBefore.includes('\r\n') ? '\r\n' : '\n'
  const digest = JSON.stringify(integrity, null, 2).replace(/\n/g, eol + '  ')
  const nextCompat = compat.text.replace(field, '$1' + digest)
  if (nextCompat !== compatBefore) fs.writeFileSync(compatFile, nextCompat)
  const digestChanged = nextCompat !== compat.text
  report.push({ file: COMPAT, changed: compat.changed + Number(digestChanged), pinned: compat.pinned + Number(!digestChanged) })
  for (const rel of COMMIT_FILES) {
    const file = path.join(root, rel)
    const before = fs.readFileSync(file, 'utf8')
    const commands = fillCommitCommands(before, sha)
    if (commands.changed + commands.pinned === 0) throw Object.assign(new Error(`${rel}: immutable fetch command not found`), { code: 1 })
    if (commands.text !== before) fs.writeFileSync(file, commands.text)
    report.push({ file: rel, changed: commands.changed, pinned: commands.pinned })
  }
  return report
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : undefined }
  const root = path.resolve(arg('--root') ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'))
  const tag = process.argv.slice(2).find((a) => /^v\d+\.\d+\.\d+$/.test(a))
  let sha = arg('--commit')
  try {
    if (!sha && tag) {
      try { sha = execFileSync('git', ['-C', root, 'rev-parse', `${tag}^{commit}`], { encoding: 'utf8' }).trim() } catch { throw Object.assign(new Error(`tag ${tag} not found — push or fetch it first`), { code: 2 }) }
    }
    const report = fill(root, tag, sha?.toLowerCase())
    for (const r of report) console.log(`${r.file}: ${r.changed} line(s) pinned${r.pinned ? `, ${r.pinned} already pinned` : ''}`)
    console.log(`PowerShell and npm installers pinned to ${sha}. Next: npm run readme:check, then commit on main (docs/RELEASING.md step 7b).`)
  } catch (e) { console.error(e.message); process.exit(e.code ?? 1) }
}
