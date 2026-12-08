#!/usr/bin/env node
// Sets the one release number everywhere (the same places ci/check-single-version.mjs reads), then runs that check.
//   node ci/bump-version.mjs X.Y.Z [--root <repository folder>]
// It does not touch the READMEs: add the release row to the root README and launch-factory/README in all five languages by hand (see docs/RELEASING.md).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { COMPAT, SITES, check, kitRangeOf } from './check-single-version.mjs'

/**
 * A new guides["X.Y.Z"] entry in the compat table (old plugin versions keep their rows).
 * "status" says the row was written before its tag existed; the release steps never change it (nothing reads it).
 */
export function addCompatEntry(text, version) {
  const parsed = JSON.parse(text)
  if (parsed.guides?.[version]) return text
  // plugins/ has no .gitattributes (the plugin directory refuses them), so a Windows checkout can give this file CRLF: keep its line ending.
  const re = /("guides":[ \t]*\{(\r?\n))/
  const m = re.exec(text)
  if (!m) throw new Error(`${COMPAT}: "guides" object not found`)
  const eol = m[2]
  // Until the new tag exists, keep every public installer on the preceding immutable release. fill-install-commit replaces it after tagging.
  const priorCommit = Object.values(parsed.guides ?? {}).map((g) => g.sitebrew?.commit).find((c) => /^[0-9a-f]{40}$/.test(c ?? ''))
  const row = `{ "tag": "v${version}"${priorCommit ? `, "commit": "${priorCommit}"` : ''}, "status": "pending-release", "range": "${kitRangeOf(version)}" }`
  return text.replace(re, `$1    "${version}": {${eol}      "sitebrew": ${row}${eol}    },${eol}`)
}

export function bump(root, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('usage: node ci/bump-version.mjs X.Y.Z')
  const changed = []
  for (const s of SITES) {
    const file = path.join(root, s.file)
    const text = fs.readFileSync(file, 'utf8')
    if (s.optional && s.actual(text) === undefined) continue
    const next = s.write(text, version)
    if (next !== text) { fs.writeFileSync(file, next); changed.push(s.file) }
  }
  const installer = path.join(root, 'install.ps1')
  const installText = fs.readFileSync(installer, 'utf8')
  const installLf = installText.replace(/\r\n/g, '\n')
  if (installText !== installLf) fs.writeFileSync(installer, installLf)

  const bootstrap = path.join(root, 'get.ps1')
  const bootstrapText = fs.readFileSync(bootstrap, 'utf8')
  const digest = createHash('sha256').update(installLf).digest('hex')
  const bootstrapLf = bootstrapText.replace(/\r\n/g, '\n')
    .replace(/(\$installerSha256\s*=\s*')[0-9a-f]{64}(')/, (_m, start, end) => start + digest + end)
  if (bootstrapText !== bootstrapLf) {
    fs.writeFileSync(bootstrap, bootstrapLf)
    if (!changed.includes('get.ps1')) changed.push('get.ps1')
  }
  const compat = path.join(root, COMPAT)
  const text = fs.readFileSync(compat, 'utf8')
  const next = addCompatEntry(text, version)
  if (next !== text) { fs.writeFileSync(compat, next); changed.push(COMPAT) }
  return changed
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d }
  const root = path.resolve(arg('--root', path.join(path.dirname(fileURLToPath(import.meta.url)), '..')))
  const version = process.argv.slice(2).find((a) => /^\d+\.\d+\.\d+$/.test(a))
  try {
    const changed = bump(root, version)
    console.log(`version ${version} written to ${changed.length} file(s):\n- ${changed.join('\n- ')}`)
  } catch (e) { console.error(e.message); process.exit(2) }
  const problems = check(root, { tag: `v${version}` })
  if (problems.length) { console.error(`still different:\n- ${problems.join('\n- ')}`); process.exit(1) }
  console.log('single-version check: ok. Next: the README rows, regenerate with the tag pinned, the gates, then the tag (docs/RELEASING.md).')
}
