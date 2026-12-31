import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { brotliCompressSync } from 'node:zlib'
import { callTool } from '../src/cli/facade.mjs'
import { hostFonts, parseFontFaces, readFontNotices, usedWeights } from '../src/compiler/font-host.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { composeArgs, withTemp } from './helpers.mjs'

const hashOf = (text) => [...text].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 1_000_003, 7)
const woff2 = (size = 64) => Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(size)])
// A real (tiny) WOFF2 container whose only table is a name table holding a copyright notice and a licence URL.
function woff2WithNames(copyright, licenseUrl) {
  const utf16 = (text) => Buffer.from(text, 'utf16le').swap16()
  const strings = [[0, utf16(copyright)], [14, utf16(licenseUrl)]]
  const head = Buffer.alloc(6 + strings.length * 12)
  head.writeUInt16BE(strings.length, 2); head.writeUInt16BE(head.length, 4)
  let offset = 0
  strings.forEach(([id, bytes], index) => {
    const at = 6 + index * 12
    ;[3, 1, 0x409, id, bytes.length, offset].forEach((value, step) => head.writeUInt16BE(value, at + step * 2))
    offset += bytes.length
  })
  const table = Buffer.concat([head, ...strings.map(([, bytes]) => bytes)])
  const packed = brotliCompressSync(table)
  const header = Buffer.alloc(48)
  header.write('wOF2'); header.writeUInt16BE(1, 12); header.writeUInt32BE(packed.length, 20)
  const base128 = (value) => value < 128 ? [value] : [(value >> 7) | 0x80, value & 0x7f]
  return Buffer.concat([header, Buffer.from([5, ...base128(table.length)]), packed])
}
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

test('fonts: the copyright notice and licence text travel with the files (OFL asks for both)', async () => {
  const notice = 'Copyright 2020 The Demo Sans Project Authors (https://example.com/demo)'
  assert.deepEqual(readFontNotices(woff2WithNames(notice, 'https://openfontlicense.org')), { copyright: notice, license: null, licenseUrl: 'https://openfontlicense.org' })
  const hosted = await hostFonts({ links: [SHEET], text: 'Hello', fetchImpl: fakeFetch({ [GSTATIC + 'latin4.woff2']: new Response(woff2WithNames(notice, 'https://openfontlicense.org')), [GSTATIC + 'latin7.woff2']: new Response(woff2()) }) })
  const text = hosted.files['public/fonts/FONTS.txt']
  assert.match(text, /\* Demo Sans\n  Copyright 2020 The Demo Sans Project Authors/)
  assert.match(text, /SIL OPEN FONT LICENSE Version 1\.1 - 26 February 2007[\s\S]*each copy contains the above copyright notice and this license[\s\S]*THE FONT SOFTWARE IS PROVIDED "AS IS"/)
  assert.match(text, /fonts\.googleapis\.com\/css2\?family=Demo\+Sans/)
  const plain = await hostFonts({ links: [SHEET], text: 'Hello', fetchImpl: fakeFetch() })
  assert.match(plain.files['public/fonts/FONTS.txt'], /could not be read at compile time/, 'a notice that cannot be read is said, not invented')
})

test('fonts: every catalog family that can be copied is under the OFL, the licence FONTS.txt names', () => {
  const { fontsIndex } = JSON.parse(readFileSync(new URL('../assets/design-catalog.json', import.meta.url), 'utf8'))
  const other = Object.values(fontsIndex).filter(({ cdnUrl, license }) => cdnUrl && license !== 'OFL-1.1').map(({ family }) => family)
  assert.deepEqual(other, [], 'a family under another licence needs its own notice text before it can be copied')
})

test('fonts: letters the owner adds later are picked up by the next compile', () => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  assert.equal((await callTool('sitebrew_compose_candidates', composeArgs(projectId), registry)).ok, true)
  assert.equal((await callTool('sitebrew_revise', { projectId, expectedRevision: 1, mode: 'L1', payload: { patch: { selectedCandidate: 'a' } } }, registry)).ok, true)
  const sheet = (url) => `@font-face{font-family:'F';font-weight:100 900;src:url(https://fonts.gstatic.com/s/f/${hashOf(url)}.woff2) format('woff2-variations');unicode-range:U+D780-D7A3}` +
    `@font-face{font-family:'F';font-weight:100 900;src:url(https://fonts.gstatic.com/s/f/${hashOf(url)}b.woff2) format('woff2-variations');unicode-range:U+0000-00FF}`
  const context = { env: { ...process.env, SITEBREW_FONTS: 'host' }, fontFetch: async (url) => url.endsWith('.woff2') ? new Response(woff2()) : new Response(sheet(url)) }
  const compile = (expectedRevision) => callTool('sitebrew_compile', { projectId, expectedRevision, outputMode: 'static' }, registry, context)
  assert.equal((await compile(2)).ok, true)
  assert.doesNotMatch(readFileSync(join(root, 'public/fonts/sitebrew-fonts.css'), 'utf8'), /U\+D780-D7A3/, 'no letter of that slice on the site yet')
  const renamed = await callTool('sitebrew_revise', { projectId, expectedRevision: 3, mode: 'L1', payload: { patch: { brand: { name: '힣 공방' } } } }, registry)
  assert.equal(renamed.ok, true, JSON.stringify(renamed))
  assert.equal((await compile(4)).ok, true)
  assert.match(readFileSync(join(root, 'public/fonts/sitebrew-fonts.css'), 'utf8'), /U\+D780-D7A3/, 'the slice holding the new letter is copied')
}))

test('fonts: parseFontFaces and hostFonts prefer .woff2 / format(woff2*) over earlier .woff or .ttf sources', async () => {
  const sheetUrl = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard-dynamic-subset.css'
  const css = [
    "@font-face{font-family:'Pretendard';font-weight:400;src:url('./Pretendard-Regular.ttf') format('truetype'), url('./Pretendard-Regular.woff') format('woff'), url('./Pretendard-Regular.woff2') format('woff2-variations');unicode-range:U+0000-00FF}",
    "@font-face{font-family:'Pretendard';font-weight:700;src:url('./Pretendard-Bold.woff') format('woff'), url('./Pretendard-Bold.woff2');unicode-range:U+0000-00FF}",
  ].join('\n')
  const faces = parseFontFaces(css, sheetUrl)
  assert.equal(faces.length, 2)
  assert.equal(faces[0].url, 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/Pretendard-Regular.woff2')
  assert.equal(faces[0].format, 'woff2-variations')
  assert.equal(faces[1].url, 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/Pretendard-Bold.woff2')
  assert.equal(faces[1].format, 'woff2')

  const hosted = await hostFonts({
    links: [sheetUrl],
    text: 'Hello',
    fetchImpl: async (url) => {
      if (url === sheetUrl) return new Response(css)
      if (url.endsWith('.woff2')) return new Response(woff2())
      throw new Error('non-woff2 should not be fetched: ' + url)
    },
  })
  assert.deepEqual(hosted.fellBack, [])
  assert.equal(hosted.hosted[0].files, 2)
})
