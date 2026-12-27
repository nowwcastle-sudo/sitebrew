import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { TOOLS } from '../../../packages/sitebrew/src/cli/facade.mjs'
import { launcher } from '../../../ci/plugin-launcher.mjs'
import { plan, NAMES } from '../scripts/env-bridge.mjs'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const json = (path) => JSON.parse(read(path))
const skills = ['deliver', 'new', 'revise']
// Budget for the three SKILL.md files together. v1.0 set 7168 bytes (docs/designs/v100-architecture.md) to end the 137 KB
// eight-skill prompt. No host requires it; ci/directory-check.mjs checks only front matter. Raised to 9216 on 2026-12-24 so the
// skills can carry decision rules (who sees the site, which target, shared or one-candidate edits) that skill-judge scored as thin.
// Long tables stay in references/, which load only on demand. Keep this equal to the cap in packages/sitebrew/test/v1-benchmark.test.mjs.
const SKILL_BYTES_MAX = 9216

test('three compact skills use only implemented MCP tools', (t) => {
  assert.deepEqual(readdirSync(new URL('../skills/', import.meta.url)).sort(), skills)
  const tools = new Set(TOOLS.map(({ name }) => name))
  let size = 0
  for (const skill of skills) {
    const source = read('skills/' + skill + '/SKILL.md')
    size += Buffer.byteLength(source.replaceAll('\r\n', '\n')) // LF bytes: a Windows checkout adds one byte per line
    assert.match(source.replaceAll('\r\n', '\n'), new RegExp('^---\\nname: ' + skill + '\\ndescription: [^\\n]+\\n---\\n'))
    assert.doesNotMatch(source, /chatbot mode/i)
    const calls = source.match(/\bsitebrew_[a-z_]+/g) ?? []
    assert.ok(calls.length >= 3)
    for (const call of calls) assert.ok(tools.has(call), call)
  }
  assert.ok(size <= SKILL_BYTES_MAX, 'SKILL.md total ' + size + ' > ' + SKILL_BYTES_MAX)
  t.diagnostic('SKILL.md total: ' + size + ' bytes')
})

test('the skill copies of the two agent guides equal docs/guides', () => {
  // The plugin ships without docs/, so the new skill carries copies. A drift guard keeps them the same.
  for (const [guide, copy] of [['brief.md', 'brief-fields.md'], ['agent-design.md', 'agent-design.md']]) {
    const source = readFileSync(new URL('../../../docs/guides/' + guide, import.meta.url), 'utf8')
    assert.equal(read('skills/new/references/' + copy), source, copy)
    assert.equal(readFileSync(new URL('../../sitebrew-directory/skills/new/references/' + copy, import.meta.url), 'utf8'), source, copy)
  }
})

test('Claude and Codex start the matching pinned runtime', () => {
  const claude = json('.claude-plugin/plugin.json')
  const codex = json('.codex-plugin/plugin.json')
  const { version, dependencies, engines } = json('../../packages/sitebrew/package.json')
  assert.deepEqual(dependencies, {})
  assert.equal(engines.node, '>=22.12.0')
  assert.match(version, /^\d+\.\d+\.\d+$/)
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

test('SessionStart bridges only the non-secret media directory', () => {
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
  for (const source of [hooks, read('scripts/env-bridge.mjs')]) {
    assert.doesNotMatch(source, new RegExp(['s' + 'k-', 'gh' + 'p_', 'AI' + 'za', 'xo' + 'xb-', 'AK' + 'IA'].join('|')))
  }
})
