#!/usr/bin/env node
// 새 사용자가 거치는 v2 경로를 스크립트로 한 번에 돈다: 프로젝트 등록 → 후보 만들기 → 미리보기 열기
// → 컴파일 → (선택) 만든 사이트 npm install · npm run build. 단계마다 걸린 시간(ms)을 JSON 한 줄로 낸다.
// 에이전트가 쓰는 시간·사용자에게 묻는 질문은 이 스크립트가 재지 못한다. 도구가 멈추거나 실패하는 곳을 잰다.
// 사용: node ci/v2-journey.mjs [--build] [--brief minimal,multipage,english,mediaGap] [--npm-args "<npm install 인자>"] [--out <json>]
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const sb = (rel) => pathToFileURL(join(here, '..', 'packages', 'sitebrew', rel)).href
const [{ callTool }, { ProjectRegistry }, { StudioManager }, { composeArgs, multiPageArgs }] = await Promise.all([
  import(sb('src/cli/facade.mjs')), import(sb('src/core/project.mjs')),
  import(sb('src/studio/server.mjs')), import(sb('test/helpers.mjs')),
])

const argv = process.argv.slice(2)
const flag = (name) => argv.includes(name)
const value = (name) => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1] }

const english = (projectId) => ({ projectId, brief: { brand: { name: 'Harbor Dental' } },
  contentCore: { locale: 'en', headline: 'Gentle dentistry' } })
const BRIEFS = {
  minimal: (projectId) => ({ projectId, brief: { brand: { name: 'Minimal Cafe' } }, contentCore: {} }),
  korean: composeArgs,
  multipage: multiPageArgs,
  english,
}
const names = (value('--brief') ?? Object.keys(BRIEFS).join(',')).split(',')
const unknown = names.filter((name) => !BRIEFS[name])
if (unknown.length) { console.error('알 수 없는 brief: ' + unknown.join(',')); process.exit(2) }

const run = (cmd, args, cwd) => {
  const started = performance.now()
  const result = spawnSync(cmd, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 1 << 26 })
  return { ms: Math.round(performance.now() - started), code: result.status, tail: (result.stderr || result.stdout || '').slice(-600) }
}
const timed = async (label, fn) => {
  const started = performance.now()
  const result = await fn()
  return { label, ms: Math.round(performance.now() - started), ok: result?.ok !== false, blockers: (result?.blockers ?? []).map(({ code }) => code), result }
}

const report = { node: process.versions.node, platform: process.platform, cases: [] }
let failed = false
for (const name of names) {
  const root = mkdtempSync(join(tmpdir(), `sb-journey-${name}-`))
  const registry = new ProjectRegistry()
  const studioManager = new StudioManager()
  const steps = []
  try {
    const pre = await timed('preflight', () => callTool('sitebrew_preflight', { projectDir: root, create: true, checkBrowser: false }, registry, {}))
    steps.push(pre)
    const projectId = pre.result.data?.projectId
    if (!projectId) throw new Error('preflight: ' + JSON.stringify(pre.result.blockers))
    const composed = await timed('compose', () => callTool('sitebrew_compose_candidates', BRIEFS[name](projectId), registry, {}))
    steps.push(composed)
    const studio = await timed('studio_open', () => callTool('sitebrew_studio_open', { projectId, mode: 'compare' }, registry, { studioManager }))
    steps.push(studio)
    if (studio.ok) {
      const started = performance.now()
      const statuses = await Promise.all(['a', 'b', 'c'].map(async (key) =>
        (await fetch(`${studio.result.data.previewOrigin}/preview/${key}/`, { signal: AbortSignal.timeout(8000) })).status))
      steps.push({ label: 'preview_3', ms: Math.round(performance.now() - started), ok: statuses.every((s) => s === 200), blockers: [] })
    }
    const compiled = await timed('compile', () => callTool('sitebrew_compile',
      { projectId, outputMode: 'static', expectedRevision: composed.result.data.revision, acceptDefaultCandidate: true }, registry, { nodeVersion: process.versions.node }))
    steps.push(compiled)
    if (flag('--build') && compiled.ok) {
      const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
      const npmArgs = value('--npm-args') === undefined ? ['--no-audit', '--no-fund'] : value('--npm-args').split(' ').filter(Boolean)
      const install = run(npm, ['install', ...npmArgs], root)
      steps.push({ label: 'site_npm_install', ms: install.ms, ok: install.code === 0, blockers: [], tail: install.code === 0 ? undefined : install.tail })
      if (install.code === 0) {
        const build = run(npm, ['run', 'build'], root)
        steps.push({ label: 'site_next_build', ms: build.ms, ok: build.code === 0, blockers: [], tail: build.code === 0 ? undefined : build.tail })
      }
    }
  } catch (error) {
    steps.push({ label: 'exception', ms: 0, ok: false, blockers: [String(error?.message ?? error)] })
  } finally {
    await studioManager.closeAll()
    rmSync(root, { recursive: true, force: true })
  }
  const entry = { brief: name, steps: steps.map(({ label, ms, ok, blockers, tail }) => ({ label, ms, ok, blockers, ...(tail ? { tail } : {}) })) }
  entry.ok = entry.steps.every((step) => step.ok)
  entry.totalMs = entry.steps.reduce((sum, step) => sum + step.ms, 0)
  failed ||= !entry.ok
  report.cases.push(entry)
}
const out = value('--out')
if (out) writeFileSync(out, JSON.stringify(report, null, 2))
console.log(JSON.stringify(report))
process.exit(failed ? 1 : 0)
