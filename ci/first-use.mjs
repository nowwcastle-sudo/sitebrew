#!/usr/bin/env node
// First-use journey from a packed install: pack, install into a path with spaces and Korean, three agent-written
// concepts, Studio, the owner's decisions, revise, compile, then a real build of the exported site.
// Usage: node ci/first-use.mjs [--root <dir>] [--no-chrome] [--skip-build] [--out <json>]
// Times and findings are printed as one JSON document. Exit 1 when a step fails.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brief, writeDesigns } from './first-use/designs.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const keep = value('--root') !== undefined
const base = value('--root') ?? mkdtempSync(join(tmpdir(), 'sb-first-'))
const root = join(base, '첫 사이트 테스트')
const install = join(root, '설치 폴더')
const project = join(root, '하늘 빵집 project')
for (const dir of [install, project]) mkdirSync(dir, { recursive: true })

// Find npm without a shell, so paths with spaces and Korean reach it unchanged (also on Windows).
function npmInvocation() {
  if (process.env.npm_execpath?.endsWith('.js')) return [process.execPath, [process.env.npm_execpath]]
  if (process.platform !== 'win32') return ['npm', []]
  const places = [dirname(process.execPath)]
  const where = spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe'), ['npm.cmd'], { encoding: 'utf8', windowsHide: true })
  if (where.status === 0) places.push(...where.stdout.trim().split(/\r?\n/).map((line) => dirname(line)))
  for (const place of places) {
    const cli = join(place, 'node_modules', 'npm', 'bin', 'npm-cli.js')
    if (existsSync(cli)) return [process.execPath, [cli]]
  }
  throw new Error('Cannot find npm-cli.js beside node.exe or npm.cmd.')
}
const [npmFile, npmPrefix] = npmInvocation()
const npm = (cmdArgs, cwd, extra = {}) => spawnSync(npmFile, [...npmPrefix, ...cmdArgs], { cwd, encoding: 'utf8',
  env: { ...process.env, npm_config_update_notifier: 'false', npm_config_progress: 'false', ...extra }, windowsHide: true })
const steps = []
const findings = []
const timed = async (label, work) => {
  const started = performance.now()
  let result
  try { result = await work() } catch (error) { result = { ok: false, note: String(error.message ?? error) } }
  const step = { label, ms: Math.round(performance.now() - started), ok: result?.ok !== false, ...(result?.note ? { note: result.note } : {}) }
  steps.push(step)
  if (!step.ok) findings.push(`${label}: ${step.note ?? 'failed'}`)
  return result
}

const env = { ...process.env, ...(flag('--no-chrome') ? { SITEBREW_NO_BROWSER: '1' } : {}) }
let bin
const cli = (command, extra = [], input) => {
  const argv = [bin, command, '--project', project, ...extra, '--json']
  if (input !== undefined) {
    const file = join(root, 'input-' + steps.length + '.json')
    writeFileSync(file, JSON.stringify(input))
    argv.splice(4, 0, '--input', file)
  }
  const run = spawnSync(process.execPath, argv, { encoding: 'utf8', env, windowsHide: true, timeout: 180000 })
  let json
  try { json = JSON.parse(run.stdout) } catch { json = { ok: false, summary: 'no JSON: ' + (run.stderr || run.stdout).slice(0, 300), blockers: [] } }
  return json
}
const note = (json) => (json.ok === false ? `${json.summary} ${JSON.stringify((json.blockers ?? []).map(({ code }) => code))}` : undefined)

await timed('npm pack', async () => {
  const run = npm(['pack', join(repo, 'packages/sitebrew'), '--pack-destination', root, '--json', '--ignore-scripts'], root)
  if (run.status !== 0) return { ok: false, note: run.stderr.slice(0, 300) }
  const tarball = JSON.parse(run.stdout)[0]
  steps.at(-1)
  globalThis.tarball = join(root, tarball.filename)
  return { ok: true }
})
await timed('npm install (empty cache, installed into a path with spaces and Korean)', async () => {
  writeFileSync(join(install, 'package.json'), JSON.stringify({ name: 'first-use', private: true }))
  const run = npm(['install', globalThis.tarball, '--no-audit', '--no-fund'], install, { npm_config_cache: join(root, 'cache') })
  bin = join(install, 'node_modules', 'sitebrew', 'bin', 'sitebrew.mjs')
  return run.status === 0 && existsSync(bin) ? { ok: true } : { ok: false, note: (run.stderr || run.stdout).slice(0, 300) }
})
if (!bin || !existsSync(bin)) { console.log(JSON.stringify({ steps, findings }, null, 1)); process.exit(1) }

const preflight = await timed('preflight (creates the folder)', async () => {
  const json = cli('preflight', ['--create', 'true'])
  globalThis.browser = json.data?.browser
  return { ok: json.ok, note: note(json) }
})
writeDesigns(project)
const dry = await timed('dry run of the three concepts', async () => {
  const json = cli('new', [], { dryRun: true, designFolder: 'design', brief, contentCore: {} })
  globalThis.dry = json
  const blockers = Object.entries(json.data?.designBlockers ?? {}).flatMap(([id, list]) => list.filter(({ code }) => code !== 'DESIGN_ADDED_TEXT_UNREVIEWED').map(({ code }) => id + ':' + code))
  return { ok: json.ok && blockers.length === 0, note: blockers.length ? blockers.join(', ') : note(json) }
})
const composed = await timed('compose three candidates', async () => {
  const json = cli('new', [], { designFolder: 'design', brief, contentCore: {} })
  globalThis.composed = json
  return { ok: json.ok, note: note(json) }
})
const time = (label) => steps.find((step) => step.label === label)?.ms ?? 0
const toFirstCandidatesMs = ['npm install (empty cache, installed into a path with spaces and Korean)', 'preflight (creates the folder)', 'dry run of the three concepts', 'compose three candidates']
  .reduce((sum, label) => sum + time(label), 0)
let revision = globalThis.composed?.data?.revision ?? 1
const screenshots = globalThis.composed?.data?.screenshots

await timed('Studio opens on loopback and serves every candidate page', async () => {
  const child = spawn(process.execPath, [bin, 'studio', '--project', project, '--json'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  try {
    const line = await new Promise((done, fail) => {
      let buffer = ''
      const timer = setTimeout(() => fail(new Error('Studio did not answer in 30 s')), 30000)
      child.stdout.on('data', (chunk) => { buffer += chunk; if (buffer.includes('\n')) { clearTimeout(timer); done(buffer.split('\n')[0]) } })
      child.on('exit', () => fail(new Error('Studio exited: ' + buffer.slice(0, 200))))
    })
    const result = JSON.parse(line)
    if (!result.ok) return { ok: false, note: note(result) }
    const page = await fetch(result.data.launchUrl, { redirect: 'follow' })
    const preview = result.data.previewOrigin ? await fetch(result.data.previewOrigin + '/preview/a/') : null
    return { ok: page.ok && (!preview || preview.ok), note: `launch ${page.status}${preview ? ', preview ' + preview.status : ''}` }
  } finally {
    child.kill('SIGTERM')
  }
})

await timed("owner's pick and a fact edit (revise)", async () => {
  const json = cli('revise', [], { expectedRevision: revision, payload: { selectedCandidate: 'b', verifiedFacts: { ...(globalThis.composed?.data?.ir?.verifiedFacts ?? {}), phone: '02-3141-5927' } } })
  if (json.ok) revision = json.data?.revision ?? json.data?.ir?.revision ?? revision + 1
  return { ok: json.ok, note: note(json) }
})
await timed('owner asks for a wording change; design file edited and re-read (revise)', async () => {
  const file = join(project, 'design', 'b', 'index.html')
  writeFileSync(file, readFileSync(file, 'utf8').replace('오늘 구운 것', '오늘의 진열대'))
  const json = cli('revise', [], { expectedRevision: revision, payload: { designFolder: 'design' } })
  if (json.ok) revision = json.data?.revision ?? json.data?.ir?.revision ?? revision + 1
  return { ok: json.ok, note: note(json) }
})
await timed("owner reads the added sentences and accepts them (revise, owner's own words quoted)", async () => {
  const json = cli('revise', [], { expectedRevision: revision, payload: { design: { b: { review: { action: 'accept-all', ownerQuote: '네, 이대로 좋아요' } } } } })
  if (json.ok) revision = json.data?.revision ?? json.data?.ir?.revision ?? revision + 1
  return { ok: json.ok, note: note(json) }
})
const delivered = await timed('deliver (compile static)', async () => {
  const json = cli('deliver', ['--output-mode', 'static'], { expectedRevision: revision })
  globalThis.delivered = json
  return { ok: json.ok, note: note(json) ?? (json.data?.truthGate?.blockers?.length ? 'publish blockers: ' + json.data.truthGate.blockers.map(({ code }) => code).join(', ') : undefined) }
})

if (!flag('--skip-build')) {
  await timed('exported site: npm install', async () => {
    const run = npm(['install', '--no-audit', '--no-fund'], project, { npm_config_cache: join(root, 'cache') })
    return run.status === 0 ? { ok: true } : { ok: false, note: (run.stderr || run.stdout).slice(-300) }
  })
  await timed('exported site: npm run build', async () => {
    const run = npm(['run', 'build'], project)
    const home = join(project, 'out', 'index.html')
    if (run.status !== 0 || !existsSync(home)) return { ok: false, note: (run.stderr || run.stdout).slice(-400) }
    const html = readFileSync(home, 'utf8')
    const missing = ['하늘빵집', '02-3141-5927', '일요일', '소금빵', '오늘의 진열대'].filter((text) => !html.includes(text))
    return { ok: missing.length === 0, note: missing.length ? 'built page lacks: ' + missing.join(', ') : undefined }
  })
}

const report = { node: process.versions.node, platform: process.platform, chrome: flag('--no-chrome') ? 'disabled' : (globalThis.browser?.installed ? 'found' : 'not found'),
  toFirstCandidatesMs, screenshots: screenshots?.status ?? 'none', steps, findings,
  compose: { qaStatus: globalThis.composed?.data?.qaReport?.status, blockers: (globalThis.composed?.blockers ?? []).map(({ code }) => code) },
  deliver: { nextAction: globalThis.delivered?.nextAction, publishBlockers: (globalThis.delivered?.data?.truthGate?.blockers ?? []).map(({ code }) => code) },
  ok: steps.every((step) => step.ok) }
if (value('--out')) writeFileSync(value('--out'), JSON.stringify(report, null, 1))
console.log(JSON.stringify(report, null, 1))
if (!keep) rmSync(base, { recursive: true, force: true, maxRetries: 3 })
process.exit(report.ok ? 0 : 1)
