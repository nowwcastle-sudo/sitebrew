import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { TOOLS } from '../../../packages/sitebrew/src/cli/facade.mjs'
import { launcher } from '../../../ci/plugin-launcher.mjs'
import { plan, NAMES } from '../scripts/env-bridge.mjs'

const pluginDir = fileURLToPath(new URL('../', import.meta.url))
const repoDir = resolve(pluginDir, '..', '..')
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const json = (path) => JSON.parse(read(path))
const skills = ['deliver', 'new', 'revise']
const SKILL_BYTES_MAX = 18432
const SKILL_LINES_MAX = 180
const SKILL_DESC_MAX = 450
const REF_BYTES_MAX = 58 * 1024
const MAX_CELL_WORDS = 25

function measureMarkdownDensity(raw) {
  const text = raw.replaceAll('\r\n', '\n').replace(/^---\n[\s\S]*?\n---\n/, '')
  let inFence = false
  let fenceMarker = ''
  let machine = 0
  let content = 0
  let maxCellWords = 0
  let maxBulletChars = 0
  for (const line of text.split('\n')) {
    const fence = /^\s*(```|~~~)/.exec(line)
    if (fence) {
      if (!inFence) { inFence = true; fenceMarker = fence[1] }
      else if (line.trimStart().startsWith(fenceMarker)) { inFence = false; fenceMarker = '' }
      content++
      machine++
      continue
    }
    if (inFence) { content++; machine++; continue }
    if (!line.trim() || /^#{1,6}\s/.test(line) || /^\s*\|[\s:|-]+\|\s*$/.test(line)) continue
    content++
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = line.trim().slice(1, -1).split('|').map((cell) => cell.trim())
      const rowMax = Math.max(...cells.map((cell) => cell ? cell.split(/\s+/).length : 0))
      maxCellWords = Math.max(maxCellWords, rowMax)
      if (cells.length >= 2 && rowMax <= MAX_CELL_WORDS) machine++
      continue
    }
    if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
      const stops = (line.match(/[.!?。]\s/g) ?? []).length
      maxBulletChars = Math.max(maxBulletChars, line.length)
      if (line.length <= 240 && stops <= 2) machine++
    }
  }
  return { machine, content, ratio: content ? machine / content : 1, maxCellWords, maxBulletChars }
}

const REGEX_KEYWORDS = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof', 'instanceof',
  'in', 'of', 'new', 'yield', 'await', 'else', 'do',
])

function auditJsComments(source) {
  const src = source.replaceAll('\r\n', '\n')
  const nonBlankLines = src.split('\n').filter((line) => line.trim()).length
  const len = src.length
  let i = 0
  let narrativeLines = 0
  let historyCount = 0
  let bannerCount = 0
  let deadCodeCount = 0
  const templateBraceStack = []
  const parenStack = []
  let prevSigChar = ''
  let prevWord = ''
  let lastControlParen = false
  const HISTORY_RE = /\b(\d+(?:st|nd|rd|th)[- ]batch|wave\s+\d+|kept for compat|legacy shim)\b|구버전|레거시\s*호환/i
  const BANNER_RE = /^\/\/\s*[-=~*─━]{4,}/
  const DEAD_CODE_RE = /^\/\/\s*(?:const|let|var|function|return|import|export|if\s*\(|for\s*\(|while\s*\(|await\s+|throw\s+new\s+|console\.(?:log|error)\()/
  const isExempt = (raw, exportBefore) =>
    /\b(?:SPDX-License-Identifier|Copyright\s+\(c\)|MIT License|Apache-2\.0)\b/i.test(raw) ||
    /^\/\/\s*(?:@ts-(?:check|nocheck|ignore|expect-error)|eslint\b|eslint-(?:disable|enable)|v8\s+ignore|c8\s+ignore|istanbul\s+ignore|prettier-ignore|noinspection|shortcut:)/i.test(raw) ||
    /^\/\*+\s*(?:@ts-(?:check|nocheck|ignore|expect-error)|eslint\b|eslint-(?:disable|enable)|v8\s+ignore|c8\s+ignore|istanbul\s+ignore|prettier-ignore)\b/i.test(raw) ||
    (raw.startsWith('/**') && /@(?:param|returns?|typedef|type)\b/.test(raw) && exportBefore)
  const canRegex = () => !prevSigChar || '([{:;,?=!<>&|^~+-*%'.includes(prevSigChar) ||
    (prevSigChar === ')' && lastControlParen) || (prevWord && REGEX_KEYWORDS.has(prevWord))
  const scanRegex = (at) => {
    let pos = at + 1
    let inClass = false
    if (pos >= len || src[pos] === '\n') return -1
    while (pos < len) {
      const c = src[pos]
      if (c === '\n') return -1
      if (c === '\\') { pos += 2; continue }
      if (c === '[') inClass = true
      else if (c === ']') inClass = false
      else if (c === '/' && !inClass) {
        pos++
        while (pos < len && /[a-z]/i.test(src[pos])) pos++
        return pos
      }
      pos++
    }
    return -1
  }
  if (src.startsWith('#!')) {
    const nl = src.indexOf('\n')
    if (nl < 0) return { nonBlankLines, narrativeLines: 0, ratio: 0, historyCount: 0, bannerCount: 0, deadCodeCount: 0 }
    i = nl + 1
  }
  while (i < len) {
    const ch = src[i]
    if (/\s/.test(ch)) { i++; continue }
    if (ch === '/' && src[i + 1] === '/') {
      let end = src.indexOf('\n', i + 2)
      if (end < 0) end = len
      const raw = src.slice(i, end)
      if (!isExempt(raw, false)) {
        narrativeLines++
        if (HISTORY_RE.test(raw)) historyCount++
        if (BANNER_RE.test(raw.trim())) bannerCount++
        if (DEAD_CODE_RE.test(raw.trim())) deadCodeCount++
      }
      i = end
      continue
    }
    if (ch === '/' && src[i + 1] === '*') {
      let end = src.indexOf('*/', i + 2)
      end = end < 0 ? len : end + 2
      const raw = src.slice(i, end)
      if (!isExempt(raw, /^export\b/.test(src.slice(end).trimStart()))) {
        narrativeLines += raw.split('\n').length
        if (HISTORY_RE.test(raw)) historyCount++
      }
      i = end
      continue
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1
      while (j < len) { if (src[j] === '\\') { j += 2; continue } if (src[j] === ch) { j++; break } j++ }
      prevSigChar = ch; prevWord = ''; lastControlParen = false; i = j; continue
    }
    if (ch === '`') {
      let j = i + 1
      while (j < len) {
        if (src[j] === '\\') { j += 2; continue }
        if (src[j] === '`') { j++; prevSigChar = '`'; prevWord = ''; lastControlParen = false; i = j; break }
        if (src[j] === '$' && src[j + 1] === '{') { j += 2; templateBraceStack.push(0); prevSigChar = '{'; prevWord = ''; lastControlParen = false; i = j; break }
        j++
      }
      if (j >= len) i = len
      continue
    }
    if (ch === '{' && templateBraceStack.length > 0) { templateBraceStack[templateBraceStack.length - 1]++; prevSigChar = ch; prevWord = ''; lastControlParen = false; i++; continue }
    if (ch === '}' && templateBraceStack.length > 0) {
      if (templateBraceStack[templateBraceStack.length - 1] === 0) {
        templateBraceStack.pop()
        let j = i + 1
        while (j < len) {
          if (src[j] === '\\') { j += 2; continue }
          if (src[j] === '`') { j++; prevSigChar = '`'; prevWord = ''; lastControlParen = false; i = j; break }
          if (src[j] === '$' && src[j + 1] === '{') { j += 2; templateBraceStack.push(0); prevSigChar = '{'; prevWord = ''; lastControlParen = false; i = j; break }
          j++
        }
        if (j >= len) i = len
        continue
      }
      templateBraceStack[templateBraceStack.length - 1]--; prevSigChar = ch; prevWord = ''; lastControlParen = false; i++; continue
    }
    if (ch === '/' && canRegex()) {
      const end = scanRegex(i)
      if (end > i) { prevSigChar = '/'; prevWord = ''; lastControlParen = false; i = end; continue }
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1
      while (j < len && /[\w$]/.test(src[j])) j++
      prevWord = src.slice(i, j); prevSigChar = prevWord.at(-1); lastControlParen = false; i = j; continue
    }
    if (ch === '(') { parenStack.push(['if', 'while', 'for', 'with'].includes(prevWord)); prevSigChar = ch; prevWord = ''; lastControlParen = false; i++; continue }
    if (ch === ')') { lastControlParen = Boolean(parenStack.pop()); prevSigChar = ch; prevWord = ''; i++; continue }
    prevSigChar = ch; prevWord = ''; lastControlParen = false; i++
  }
  return { nonBlankLines, narrativeLines, ratio: nonBlankLines ? narrativeLines / nonBlankLines : 0, historyCount, bannerCount, deadCodeCount }
}

test('three compact skills use only implemented MCP tools and trigger-only descriptions', (t) => {
  assert.deepEqual(readdirSync(new URL('../skills/', import.meta.url)).sort(), skills)
  const tools = new Set(TOOLS.map(({ name }) => name))
  let size = 0
  for (const skill of skills) {
    const source = read('skills/' + skill + '/SKILL.md').replaceAll('\r\n', '\n')
    const lines = source.split('\n').length
    assert.ok(lines <= SKILL_LINES_MAX, `${skill} lines ${lines} > ${SKILL_LINES_MAX}`)
    size += Buffer.byteLength(source)
    const fm = new RegExp('^---\\nname: ' + skill + '\\ndescription: ([^\\n]+)\\n---\\n').exec(source)
    assert.ok(fm, `${skill} frontmatter`)
    assert.ok(fm[1].length <= SKILL_DESC_MAX, `${skill} description ${fm[1].length} > ${SKILL_DESC_MAX}`)
    assert.doesNotMatch(fm[1], /->|→|\b1\)\s.*\b2\)\s/, `${skill} description must stay trigger-only`)
    assert.doesNotMatch(source, /chatbot mode/i)
    const calls = source.match(/\bsitebrew_[a-z_]+/g) ?? []
    assert.ok(calls.length >= 3)
    for (const call of calls) assert.ok(tools.has(call), call)
    for (const [, refPath] of source.matchAll(/\b(references\/[a-z0-9-]+\.md)\b/g)) {
      assert.ok(existsSync(join(pluginDir, 'skills', skill, refPath)), `${skill}/${refPath} missing`)
    }
  }
  assert.ok(size <= SKILL_BYTES_MAX, 'SKILL.md total ' + size + ' > ' + SKILL_BYTES_MAX)
  t.diagnostic('SKILL.md total: ' + size + ' bytes')
})

test('references/*.md enforce >= 0.60 aggregate and >= 0.55 per-file machine_density within <= 58 KB', (t) => {
  let totalBytes = 0
  let totalMachine = 0
  let totalContent = 0
  for (const skill of skills) {
    const dir = join(pluginDir, 'skills', skill, 'references')
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.md')).sort()) {
      const text = readFileSync(join(dir, file), 'utf8').replaceAll('\r\n', '\n')
      totalBytes += Buffer.byteLength(text)
      const metrics = measureMarkdownDensity(text)
      totalMachine += metrics.machine
      totalContent += metrics.content
      assert.ok(metrics.ratio >= 0.55, `${skill}/${file} density ${metrics.ratio.toFixed(3)} < 0.55`)
      assert.ok(metrics.maxCellWords <= MAX_CELL_WORDS, `${skill}/${file} table cell words ${metrics.maxCellWords} > ${MAX_CELL_WORDS}`)
    }
  }
  const aggregate = totalMachine / totalContent
  assert.ok(totalBytes <= REF_BYTES_MAX, `references total ${totalBytes} > ${REF_BYTES_MAX}`)
  assert.ok(aggregate >= 0.60, `aggregate machine_density ${aggregate.toFixed(3)} < 0.60`)
  t.diagnostic(`references total: ${totalBytes} bytes, aggregate machine_density: ${aggregate.toFixed(3)}`)
})

test('the skill copies of the two agent guides equal docs/guides', () => {
  for (const [guide, copy] of [['brief.md', 'brief-fields.md'], ['agent-design.md', 'agent-design.md']]) {
    const source = readFileSync(new URL('../../../docs/guides/' + guide, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
    assert.equal(read('skills/new/references/' + copy).replaceAll('\r\n', '\n'), source, copy)
  }
})

test('Antigravity, Claude and Codex manifests start the matching pinned runtime', () => {
  const agy = json('plugin.json')
  const claude = json('.claude-plugin/plugin.json')
  const codex = json('.codex-plugin/plugin.json')
  const { version, dependencies, engines } = json('../../packages/sitebrew/package.json')
  assert.deepEqual(dependencies, {})
  assert.equal(engines.node, '>=22.12.0')
  assert.match(version, /^\d+\.\d+\.\d+$/)
  assert.equal(agy.name, 'sitebrew')
  assert.equal(agy.version, version)
  assert.equal(codex.skills, './skills/')
  assert.equal(codex.mcpServers, './.mcp.json')
  for (const [manifest, servers] of [[claude, claude.mcpServers], [codex, json(codex.mcpServers).mcpServers]]) {
    assert.equal(manifest.version, version)
    assert.deepEqual(servers.sitebrew, manifest === codex ? { ...launcher(version), startup_timeout_sec: 60 } : launcher(version))
  }
  const prompts = codex.interface.defaultPrompt
  assert.equal(prompts.length, 3)
  assert.doesNotMatch(prompts.join(' '), /\bdoctor\b/i)
  for (const skill of skills) assert.ok(prompts.some((prompt) => prompt.includes(skill)))
  for (const file of readdirSync(new URL('../', import.meta.url)).filter((name) => /^README.*\.md$/.test(name))) {
    const source = read(file)
    const launchers = [...source.matchAll(/\bnpx -y (\S+) mcp/g)]
    assert.ok(launchers.length > 0 && launchers.every((match) => match[1] === 'sitebrew@' + version))
    assert.ok(source.replace(/```[\s\S]*?```/g, ' ').split(/\s+/).filter((word) => /\p{L}/u.test(word)).length >= 40)
  }
})

test('SessionStart bridges only the non-secret media directory and normalizes Windows paths', () => {
  const claude = json('.claude-plugin/plugin.json')
  assert.deepEqual(Object.keys(claude.userConfig), ['CUSTOM_MEDIA_DIR'])
  assert.equal(claude.hooks, './hooks/claude-hooks.json')
  const hooks = read(claude.hooks)
  assert.match(hooks, /SessionStart/)
  assert.match(hooks, /scripts\/env-bridge\.mjs/)
  assert.deepEqual(NAMES, ['CUSTOM_MEDIA_DIR'])
  const env = { CLAUDE_PLUGIN_OPTION_CUSTOM_MEDIA_DIR: '/media/photos', CLAUDE_PLUGIN_OPTION_API_KEY: 'private fixture' }
  const expected = "export CUSTOM_MEDIA_DIR='/media/photos'\n"
  assert.deepEqual(plan(env).lines, [expected])
  assert.deepEqual(plan(env, expected).lines, [])
  assert.deepEqual(plan({ ...env, CUSTOM_MEDIA_DIR: '/user/photos' }).lines, [])
  assert.deepEqual(plan({ CLAUDE_PLUGIN_OPTION_CUSTOM_MEDIA_DIR: "invalid'\nvalue" }).lines, [])
  const winPlan = plan({ CLAUDE_PLUGIN_OPTION_CUSTOM_MEDIA_DIR: 'D:\\media\\photos' })
  assert.deepEqual(winPlan.lines, ["export CUSTOM_MEDIA_DIR='D:/media/photos'\n"])
  assert.deepEqual(winPlan.powershellBlocked, [])
  for (const source of [hooks, read('scripts/env-bridge.mjs')]) {
    assert.doesNotMatch(source, new RegExp(['s' + 'k-', 'gh' + 'p_', 'AI' + 'za', 'xo' + 'xb-', 'AK' + 'IA'].join('|')))
  }
})

test('3-host hooks schema, <80 LOC guard, PowerShell/cmd commandWindows replay, plugin-scoped MCP names, and read-only Stop fast-exit pass', async () => {
  const guardSource = read('scripts/hook-guard.mjs').replaceAll('\r\n', '\n')
  const guardLines = guardSource.replace(/\n$/, '').split('\n').length
  assert.ok(guardLines <= 78, `hook-guard.mjs lines ${guardLines} > 78 (< 80 LOC required)`)

  const agyHooks = json('hooks.json')
  assert.equal(agyHooks['sitebrew-guard'].enabled, true)
  assert.ok(Array.isArray(agyHooks['sitebrew-guard'].PreToolUse[0].hooks))
  assert.ok(Array.isArray(agyHooks['sitebrew-guard'].PostToolUse[0].hooks))
  assert.equal(agyHooks['sitebrew-guard'].Stop[0].type, 'command')
  assert.equal(agyHooks['sitebrew-guard'].Stop[0].hooks, undefined)

  const codexHooks = json('hooks/hooks.json')
  const claudeHooks = json('hooks/claude-hooks.json')
  for (const [label, preRe, postRe] of [
    ['hooks.json', new RegExp(agyHooks['sitebrew-guard'].PreToolUse[0].matcher), new RegExp(agyHooks['sitebrew-guard'].PostToolUse[0].matcher)],
    ['hooks/hooks.json', new RegExp(codexHooks.hooks.PreToolUse[0].matcher), new RegExp(codexHooks.hooks.PostToolUse[0].matcher)],
    ['hooks/claude-hooks.json', new RegExp(claudeHooks.hooks.PreToolUse[0].matcher), new RegExp(claudeHooks.hooks.PostToolUse[0].matcher)],
  ]) {
    for (const deployName of [
      'sitebrew_deploy_execute',
      'mcp__sitebrew__sitebrew_deploy_execute',
      'mcp__plugin_sitebrew_sitebrew__sitebrew_deploy_execute',
      'call_mcp_tool',
    ]) {
      assert.ok(preRe.test(deployName), `${label} PreToolUse matcher missed ${deployName}`)
    }
    assert.equal(preRe.test('mcp__plugin_sitebrew_sitebrew__sitebrew_pins_list'), false, label)
    for (const mutName of [
      'sitebrew_compose_candidates',
      'mcp__sitebrew__sitebrew_revise',
      'mcp__plugin_sitebrew_sitebrew__sitebrew_compile',
      'mcp__plugin_sitebrew_sitebrew__sitebrew_deploy_prepare',
      'mcp__plugin_sitebrew_sitebrew__sitebrew_deploy_execute',
      'mcp__plugin_sitebrew_sitebrew__sitebrew_pins_ack',
      'call_mcp_tool',
    ]) {
      assert.ok(postRe.test(mutName), `${label} PostToolUse matcher missed ${mutName}`)
    }
    assert.equal(postRe.test('mcp__plugin_sitebrew_sitebrew__sitebrew_pins_list'), false, label)
  }

  const codexWinCommands = []
  for (const eventName of ['PreToolUse', 'PostToolUse', 'Stop']) {
    assert.ok(Array.isArray(claudeHooks.hooks[eventName]), `claude-hooks ${eventName}`)
    assert.ok(Array.isArray(codexHooks.hooks[eventName]), `hooks/hooks ${eventName}`)
    const handler = codexHooks.hooks[eventName][0].hooks[0]
    assert.equal(typeof handler.commandWindows, 'string', `commandWindows on ${eventName}`)
    assert.doesNotMatch(handler.commandWindows, /[$*?`]|\$\(/, `commandWindows metacharacters on ${eventName}`)
    codexWinCommands.push(handler.commandWindows)
  }
  assert.equal(new Set(codexWinCommands).size, 1)
  const commandWindows = codexWinCommands[0]

  const ws = mkdtempSync(join(tmpdir(), 'sb-hook-replay-'))
  try {
    mkdirSync(join(ws, '.sitebrew'), { recursive: true })
    const validApproval = 'a'.repeat(64)
    const validHash = 'b'.repeat(64)
    writeFileSync(join(ws, '.sitebrew', 'approvals.json'), JSON.stringify([{
      approvalId: validApproval,
      target: 'cloudflare-workers',
      visibility: 'production',
      artifactHash: validHash,
      used: false,
      confirmedInStudio: false,
    }]))

    const hostEnv = (host, extraEnv = {}) => {
      const base = { ...process.env }
      delete base.PLUGIN_ROOT
      delete base.CLAUDE_PLUGIN_ROOT
      if (host === 'agy') base.PLUGIN_ROOT = pluginDir
      else base.CLAUDE_PLUGIN_ROOT = pluginDir
      return { ...base, ...extraEnv }
    }

    const runRaw = (host, rawStdin, extraEnv = {}, transport = 'default') => {
      const win = process.platform === 'win32'
      const env = hostEnv(host, extraEnv)
      if (win && transport === 'powershell') {
        const psExe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
        const res = spawnSync(psExe, [
          '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
          `$global:LASTEXITCODE=0; [Console]::In.ReadLine() | ${commandWindows}`,
        ], {
          cwd: ws,
          input: rawStdin.endsWith('\n') ? rawStdin : rawStdin + '\n',
          encoding: 'utf8',
          windowsHide: true,
          timeout: 15000,
          env,
        })
        assert.equal(res.status, 0, `powershell stderr: ${res.stderr}`)
        return JSON.parse(res.stdout.trim())
      }
      if (win && transport === 'cmd-win') {
        const cmdExe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
        const res = spawnSync(cmdExe, ['/d', '/s', '/c', `"${commandWindows}"`], {
          cwd: ws,
          input: rawStdin,
          encoding: 'utf8',
          windowsHide: true,
          windowsVerbatimArguments: true,
          timeout: 10000,
          env,
        })
        assert.equal(res.status, 0, `cmd /d /s /c stderr: ${res.stderr}`)
        return JSON.parse(res.stdout.trim())
      }
      const cmd = host === 'agy'
        ? 'node ./scripts/hook-guard.mjs'
        : `node "${join(pluginDir, 'scripts', 'hook-guard.mjs')}"`
      const res = spawnSync(win ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe') : 'sh',
        win ? ['/d', '/c', cmd] : ['-c', cmd],
        {
          cwd: host === 'agy' ? pluginDir : ws,
          input: rawStdin,
          encoding: 'utf8',
          windowsHide: true,
          windowsVerbatimArguments: win,
          timeout: 10000,
          env,
        })
      assert.equal(res.status, 0, `${host} stderr: ${res.stderr}`)
      return JSON.parse(res.stdout.trim())
    }

    const runHook = (host, input, extraEnv = {}, transport = 'default') =>
      runRaw(host, JSON.stringify(input), extraEnv, transport)

    assert.deepEqual(runHook('agy', { hookEventName: 'PreToolUse', cwd: ws, toolCall: { name: 'write_file', args: { Path: join(ws, 'design/a/index.html') } } }), { decision: 'allow' })
    assert.deepEqual(runHook('claude', { hook_event_name: 'PreToolUse', cwd: ws, tool_name: 'Write', tool_input: { file_path: join(ws, 'design/a/index.html') } }), {})
    assert.deepEqual(runHook('codex', { hook_event_name: 'PreToolUse', cwd: ws, tool_name: 'apply_patch', tool_input: { patch: '*** Begin Patch\n*** Update File: design/a/style.css\n*** End Patch' } }), {})

    if (process.platform === 'win32') {
      assert.deepEqual(runHook('codex', { hook_event_name: 'PreToolUse', cwd: ws, tool_name: 'apply_patch', tool_input: { patch: '*** Begin Patch\n*** Update File: design/a/style.css\n*** End Patch' } }, {}, 'powershell'), {})
      const psPatchDeny = runHook('codex', { hook_event_name: 'PreToolUse', cwd: ws, tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: .sitebrew/approvals.json\n+{}\n*** End Patch' } }, {}, 'powershell')
      assert.equal(psPatchDeny.hookSpecificOutput.permissionDecision, 'deny')
      const cmdWinDeny = runHook('codex', { hook_event_name: 'PreToolUse', cwd: ws, tool_name: 'mcp__plugin_sitebrew_sitebrew__sitebrew_deploy_execute', tool_input: { approvalId: 'bad' } }, {}, 'cmd-win')
      assert.equal(cmdWinDeny.hookSpecificOutput.permissionDecision, 'deny')
    }

    const agyDeny = runHook('agy', { hookEventName: 'PreToolUse', cwd: ws, toolCall: { name: 'edit_file', args: { Path: join(ws, '.sitebrew/approvals.json') } } })
    assert.equal(agyDeny.decision, 'deny')
    assert.deepEqual(Object.keys(agyDeny).sort(), ['decision', 'reason'])

    const claudeDeny = runHook('claude', { hook_event_name: 'PreToolUse', cwd: ws, tool_name: 'Write', tool_input: { file_path: '.sitebrew/approvals.json' } })
    assert.equal(claudeDeny.hookSpecificOutput.permissionDecision, 'deny')
    assert.deepEqual(Object.keys(claudeDeny), ['hookSpecificOutput'])

    const codexPatchDeny = runHook('codex', { hook_event_name: 'PreToolUse', cwd: ws, tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: .sitebrew/approvals.json\n+{}\n*** End Patch' } })
    assert.equal(codexPatchDeny.hookSpecificOutput.permissionDecision, 'deny')

    const deployBad = runHook('agy', { hookEventName: 'PreToolUse', cwd: ws, toolCall: { name: 'sitebrew_deploy_execute', args: { approvalId: 'bad' } } })
    assert.equal(deployBad.decision, 'deny')
    const pluginScopedBad = runHook('claude', { hook_event_name: 'PreToolUse', cwd: ws, tool_name: 'mcp__plugin_sitebrew_sitebrew__sitebrew_deploy_execute', tool_input: { approvalId: 'bad' } })
    assert.equal(pluginScopedBad.hookSpecificOutput.permissionDecision, 'deny')
    const pluginScopedGood = runHook('claude', { hook_event_name: 'PreToolUse', cwd: ws, tool_name: 'mcp__plugin_sitebrew_sitebrew__sitebrew_deploy_execute', tool_input: { approvalId: validApproval, target: 'cloudflare-workers', visibility: 'production', artifactHash: validHash } })
    assert.deepEqual(pluginScopedGood, {})

    writeFileSync(join(ws, '.sitebrew', 'project.json'), JSON.stringify({ revision: 2, lastDeploy: { deployId: 'dep-1', status: 'pending' } }))

    const wsNoApprovals = mkdtempSync(join(tmpdir(), 'sb-hook-noapp-'))
    try {
      mkdirSync(join(wsNoApprovals, '.sitebrew'), { recursive: true })
      writeFileSync(join(wsNoApprovals, '.sitebrew', 'project.json'), JSON.stringify({ revision: 1 }))
      const forgedNoFile = runHook('claude', {
        hook_event_name: 'PreToolUse',
        cwd: wsNoApprovals,
        tool_name: 'mcp__plugin_sitebrew_sitebrew__sitebrew_deploy_execute',
        tool_input: { approvalId: '0'.repeat(64), target: 'cloudflare-workers', visibility: 'production' },
      })
      assert.equal(forgedNoFile.hookSpecificOutput.permissionDecision, 'deny')
    } finally {
      rmSync(wsNoApprovals, { recursive: true, force: true })
    }

    const readOnlyAgyStop = runHook('agy', { hookEventName: 'Stop', conversationId: 'sess-readonly-agy', cwd: ws, continuationActive: false, terminationReason: 'NO_TOOL_CALL' })
    assert.deepEqual(readOnlyAgyStop, { decision: 'allow' })
    const readOnlyClaudeStop = runHook('claude', { hook_event_name: 'Stop', session_id: 'sess-readonly-claude', cwd: ws, stop_hook_active: false })
    assert.deepEqual(readOnlyClaudeStop, {})

    assert.deepEqual(runHook('agy', {
      hookEventName: 'PostToolUse',
      conversationId: 'sess-agy-1',
      cwd: ws,
      toolCall: { name: 'call_mcp_tool', args: { ServerName: 'sitebrew', ToolName: 'sitebrew_deploy_prepare', Arguments: { projectId: 'p1' } } },
    }), {})
    const stopFirstAgy = runHook('agy', { hookEventName: 'Stop', conversationId: 'sess-agy-1', cwd: ws, continuationActive: false, terminationReason: 'NO_TOOL_CALL' })
    assert.equal(stopFirstAgy.decision, 'continue')
    const stopSecondAgy = runHook('agy', { hookEventName: 'Stop', conversationId: 'sess-agy-1', cwd: ws, continuationActive: false, terminationReason: 'NO_TOOL_CALL' })
    assert.deepEqual(stopSecondAgy, { decision: 'allow' })

    assert.deepEqual(runHook('claude', {
      hook_event_name: 'PostToolUse',
      session_id: 'sess-cl-1',
      cwd: ws,
      tool_name: 'mcp__plugin_sitebrew_sitebrew__sitebrew_revise',
      tool_input: { projectId: 'p1', expectedRevision: 1, mode: 'L1' },
    }), {})
    const stopFirstClaude = runHook('claude', { hook_event_name: 'Stop', session_id: 'sess-cl-1', cwd: ws, stop_hook_active: false })
    assert.equal(stopFirstClaude.decision, 'block')
    const stopLoopClaude = runHook('claude', { hook_event_name: 'Stop', session_id: 'sess-cl-1', cwd: ws, stop_hook_active: true })
    assert.deepEqual(stopLoopClaude, {})
    const stopLoopAgy = runHook('agy', { hookEventName: 'Stop', conversationId: 'sess-agy-1', cwd: ws, continuationActive: true, terminationReason: 'NO_TOOL_CALL' })
    assert.deepEqual(stopLoopAgy, { decision: 'allow' })

    assert.deepEqual(runRaw('agy', '{not-valid-json', { SITEBREW_DISABLE_HOOKS: '1' }), { decision: 'allow' })
    assert.deepEqual(runRaw('claude', '{not-valid-json', { SITEBREW_DISABLE_HOOKS: '1' }), {})
    assert.deepEqual(runRaw('agy', '{malformed-json'), { decision: 'allow' })
    assert.deepEqual(runRaw('claude', '{malformed-json'), {})

    if (process.platform === 'win32') {
      assert.deepEqual(runHook('codex', { hook_event_name: 'Stop', session_id: 'sess-ps-ro', cwd: ws, stop_hook_active: false }, {}, 'powershell'), {})
      assert.deepEqual(runHook('codex', { hook_event_name: 'PostToolUse', session_id: 'sess-ps-rw', cwd: ws, tool_name: 'sitebrew_revise', tool_input: { projectId: 'p1', expectedRevision: 1, mode: 'L1' } }, {}, 'powershell'), {})
      const psStopDirty = runHook('codex', { hook_event_name: 'Stop', session_id: 'sess-ps-rw', cwd: ws, stop_hook_active: false }, {}, 'powershell')
      assert.equal(psStopDirty.decision, 'block')
      assert.deepEqual(runHook('codex', { hook_event_name: 'Stop', session_id: 'sess-ps-rw', cwd: ws, stop_hook_active: false }, {}, 'cmd-win'), {})
    }

    const openStdinOut = await new Promise((resolvePromise, rejectPromise) => {
      const child = spawn(process.execPath, [join(pluginDir, 'scripts', 'hook-guard.mjs')], {
        cwd: pluginDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: hostEnv('agy', { SITEBREW_DISABLE_HOOKS: '1' }),
      })
      let stdout = ''
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        rejectPromise(new Error('hook-guard blocked reading open stdin despite SITEBREW_DISABLE_HOOKS=1'))
      }, 2000)
      child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8') })
      child.on('error', (err) => { clearTimeout(timer); rejectPromise(err) })
      child.on('close', (code) => {
        clearTimeout(timer)
        child.stdin.destroy()
        if (code !== 0) rejectPromise(new Error(`exit ${code}`))
        else resolvePromise(JSON.parse(stdout.trim()))
      })
    })
    assert.deepEqual(openStdinOut, { decision: 'allow' })
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})

test('Plugin and Core source files obey <= 1.0% aggregate and <= 3.0% per-file narrative comment gates', (t) => {
  assert.equal(existsSync(join(pluginDir, 'scripts', 'lib', 'path-find.mjs')), false)
  assert.equal(existsSync(join(pluginDir, 'scripts', 'lib', 'scrub.mjs')), false)
  const tracked = execFileSync('git', ['-C', repoDir, 'ls-files'], { encoding: 'utf8' }).trim().split(/\r?\n/)
  const candidates = [...new Set([...tracked, 'plugins/sitebrew/scripts/hook-guard.mjs', 'plugins/sitebrew/scripts/lib/hook-core.mjs'])].filter((file) => {
    if (!existsSync(join(repoDir, file))) return false
    if (file.startsWith('launch-factory/') || file.startsWith('packages/sitebrew/assets/') || file.startsWith('registry/') || file.startsWith('references/')) return false
    if (!(file.startsWith('plugins/sitebrew/') || file.startsWith('packages/sitebrew/') || file.startsWith('packages/create-sitebrew/') || file.startsWith('ci/'))) return false
    return /\.(?:mjs|js|ts|tsx)$/.test(file)
  })
  let totalNarrative = 0
  let totalNonBlank = 0
  for (const file of candidates) {
    const source = readFileSync(join(repoDir, file), 'utf8')
    const metrics = auditJsComments(source)
    totalNarrative += metrics.narrativeLines
    totalNonBlank += metrics.nonBlankLines
    assert.equal(metrics.historyCount, 0, `${file} has history/batch comments`)
    assert.equal(metrics.bannerCount, 0, `${file} has ASCII section banners`)
    assert.equal(metrics.deadCodeCount, 0, `${file} has commented-out code`)
    assert.ok(metrics.ratio <= 0.03, `${file} narrative comment ratio ${(metrics.ratio * 100).toFixed(2)}% > 3.0%`)
  }
  const repoRatio = totalNarrative / totalNonBlank
  assert.ok(repoRatio <= 0.01, `aggregate narrative comment ratio ${(repoRatio * 100).toFixed(2)}% > 1.0%`)
  t.diagnostic(`Scanned ${candidates.length} source files: narrative=${totalNarrative}/${totalNonBlank} (${(repoRatio * 100).toFixed(2)}%)`)
})
