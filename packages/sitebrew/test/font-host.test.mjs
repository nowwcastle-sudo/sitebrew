import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { callTool } from '../src/cli/facade.mjs'
import { hostFonts, parseFontFaces, usedWeights } from '../src/compiler/font-host.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { composeArgs, withTemp } from './helpers.mjs'

const hashOf = (text) => [...text].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 1_000_003, 7)
const woff2 = (size = 64) => Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(size)])
const SHEET = 'https://fonts.googleapis.com/css2?family=Demo+Sans&display=swap'
const GSTATIC = 'https://fonts.gstatic.com/s/demosans/v1/'
const face = (name, weight, range) => `/* x */\n@font-face {\n  font-family: 'Demo Sans';\n  font-style: normal;\n  font-weight: ${weight};\n  font-display: swap;\n  src: url(${GSTATIC}${name}.woff2) format('woff2');\n  unicode-range: ${range};\n}\n`
const SHEET_CSS = face('latin4', 400, 'U+0000-00FF') + face('latin7', 700, 'U+0000-00FF') + face('ko1', 400, 'U+AC00-AC7F') + face('ko2', 400, 'U+B000-B07F')
const fakeFetch = (overrides = {}) => async (url) => {
  const hit = overrides[url]
  if (hit instanceof Error) throw hit
  if (hit) return hit
  if (url === SHEET) return new Response(SHEET_CSS)
  if (url.startsWith(GSTATIC)) return new Response(woff2())
  return new Response('missing', { status: 404 })
}

test('fonts: only the slices that hold a letter of the site and the weights it uses are copied, with the same unicode ranges', async () => {
  const hosted = await hostFonts({ links: [SHEET], text: 'Hello 가', weights: usedWeights('p{font-weight:400}'), fetchImpl: fakeFetch() })
  assert.deepEqual(hosted.fellBack, [])
  const names = Object.keys(hosted.files).filter((name) => name.endsWith('.woff2'))
  assert.equal(names.length, 3, names.join())
  assert.match(hosted.css, /unicode-range:U\+AC00-AC7F/)
  assert.doesNotMatch(hosted.css, /B000/, 'the slice with no used letter is not copied')
  assert.equal((hosted.css.match(/font-weight:400/g) ?? []).length, 2)
  assert.doesNotMatch(hosted.css, /fonts\.g/, 'nothing in the stylesheet points at a font server')
  assert.match(hosted.files['public/fonts/FONTS.txt'], /Demo Sans/)
})

test('fonts: a family that cannot be fetched keeps its CDN link and the owner is told what happened and what the site does instead', async () => {
  const hosted = await hostFonts({ links: [SHEET], text: 'Hello', fetchImpl: fakeFetch({ [SHEET]: Object.assign(new Error('offline'), { name: 'TimeoutError' }) }) })
  assert.deepEqual(hosted.hostedLinks, [])
  assert.equal(hosted.fellBack[0].why, 'timeout')
  assert.match(hosted.notice.join(' '), /still loads it from fonts\.googleapis\.com.*Compile again with a connection/)
  const half = await hostFonts({ links: [SHEET], text: 'Hello', fetchImpl: fakeFetch({ [GSTATIC + 'latin7.woff2']: new Response('no', { status: 503 }) }) })
  assert.equal(half.fellBack[0].why, 'http-503', 'one missing file keeps the whole family on its CDN link instead of half a family')
  assert.deepEqual(half.files, {})
})

test('fonts: a font that is one big file without slices is not copied (it cannot be cut down to the site)', async () => {
  const whole = 'https://cdn.jsdelivr.net/gh/x/y/Whole.css'
  const css = "@font-face{font-family:'Whole';font-weight:100 900;src:url('./Whole.woff2') format('woff2-variations')}"
  const hosted = await hostFonts({ links: [whole], text: 'a', fetchImpl: async (url) => url.endsWith('.css') ? new Response(css) : new Response(woff2(300_000)) })
  assert.equal(hosted.fellBack[0].why, 'one-file-too-large')
  assert.equal(parseFontFaces(css, whole)[0].url, 'https://cdn.jsdelivr.net/gh/x/y/Whole.woff2')
})

test('compile copies the fonts into the site and points the layout at them, and keeps the CDN link for a family it could not copy', () => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  assert.equal((await callTool('sitebrew_compose_candidates', composeArgs(projectId), registry)).ok, true)
  const picked = await callTool('sitebrew_revise', { projectId, expectedRevision: 1, mode: 'L1', payload: { patch: { selectedCandidate: 'a' } } }, registry)
  assert.equal(picked.ok, true)
  const env = { ...process.env, SITEBREW_FONTS: 'host' }
  const links = []
  const record = (inner) => async (url, init) => { links.push(url); return inner(url, init) }
  const sheetFor = (url) => `@font-face{font-family:'F';font-weight:100 900;src:url(${url.includes('jsdelivr') ? new URL('f.woff2', url).href : 'https://fonts.gstatic.com/s/f/' + hashOf(url) + '.woff2'}) format('woff2-variations');unicode-range:U+0000-00FF}`
  const ok = await callTool('sitebrew_compile', { projectId, expectedRevision: 2, outputMode: 'static' }, registry,
    { env, fontFetch: record(async (url) => url.endsWith('.woff2') ? new Response(woff2()) : new Response(sheetFor(url))) })
  assert.equal(ok.ok, true, JSON.stringify(ok))
  assert.ok(links.length > 0, 'the compile asked a font server once')
  const layout = readFileSync(join(root, 'app/layout.tsx'), 'utf8')
  assert.match(layout, /\/fonts\/sitebrew-fonts\.css/)
  assert.doesNotMatch(layout, /cdn\.jsdelivr|fonts\.googleapis/)
  assert.ok(existsSync(join(root, 'public/fonts/sitebrew-fonts.css')))
  assert.deepEqual(ok.data.fonts.fellBack, [])
  // Fonts fetched once are kept in the project, so a later compile without a connection still copies them.
  const offline = await callTool('sitebrew_compile', { projectId, expectedRevision: 3, outputMode: 'static' }, registry,
    { env, fontFetch: async () => { throw new Error('offline') } })
  assert.deepEqual(offline.data.fonts.fellBack, [])
  rmSync(join(root, '.sitebrew', 'font-cache'), { recursive: true })
  const down = await callTool('sitebrew_compile', { projectId, expectedRevision: 4, outputMode: 'static' }, registry,
    { env: { ...env }, fontFetch: async () => { throw new Error('offline') } })
  assert.equal(down.ok, true, JSON.stringify(down))
  assert.ok(down.data.fonts.fellBack.length > 0)
  assert.match(down.summary, /still load from a font server/)
  assert.match(down.data.fonts.notice.join(' '), /was not copied into the site/)
}))
