import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir as osTmpdir } from 'node:os'
const tmpdir = () => realpathSync(osTmpdir())
import { join } from 'node:path'
import test from 'node:test'
import { crc32, deflateSync } from 'node:zlib'
import { hostFonts } from '../src/compiler/font-host.mjs'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { adoptSite } from '../src/design/adopt.mjs'
import { escapeStyleText, scopeDesignCss } from '../src/design/css.mjs'
import { readDesignFolder } from '../src/design/folder.mjs'
import { injectIntoHtmlHead, parseDesignHtml, replaceStyleBlocks } from '../src/design/html.mjs'
import { closeAllBrowserPools, createBrowserPool } from '../src/qa/browser-pool.mjs'
import { compareAdoption } from '../src/qa/compare-shots.mjs'
import { createCanvas, decodePng, encodePng, resizeRgba } from '../src/qa/png.mjs'
import { takeShots } from '../src/qa/shots.mjs'
import { renderPreviewHtml } from '../src/studio/shell.mjs'
import { brief } from './design-fixtures.mjs'

function makeChunk(type, data) {
  const len = Buffer.allocUnsafe(4)
  len.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.allocUnsafe(4)
  crc.writeUInt32BE(crc32(body) >>> 0, 0)
  return Buffer.concat([len, body, crc])
}

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

test('CRITICAL-1: selectorOf rejects < and stray > while preserving valid child combinators; escapeStyleText neutralizes </style>', () => {
  const breakout = scopeDesignCss('div</style><script>alert(1)</script><style>{color:red}', 'a')
  assert.equal(breakout.css, '')
  assert.ok(breakout.issues.some(({ code }) => code === 'DESIGN_SELECTOR_REJECTED'))

  const bodyBreakout = scopeDesignCss('body > div</style>{color:red}', 'a')
  assert.equal(bodyBreakout.css, '')
  assert.ok(bodyBreakout.issues.some(({ code }) => code === 'DESIGN_SELECTOR_REJECTED'))

  for (const badSel of ['div>{color:red}', '>div{color:red}', 'div>>span{color:red}', 'div < span{color:red}']) {
    const res = scopeDesignCss(badSel, 'a')
    assert.equal(res.css, '', badSel)
    assert.ok(res.issues.some(({ code }) => code === 'DESIGN_SELECTOR_REJECTED'), badSel)
  }

  const valid = scopeDesignCss('[data-sb-menu]>summary{color:red} body > main{padding:0}', 'a')
  assert.deepEqual(valid.issues, [])
  assert.match(valid.css, /\[data-sbd="a"\] \[data-sb-menu\]>summary\{color:red\}/)
  assert.match(valid.css, /\[data-sbd="a"\] > main\{padding:0\}/)

  assert.equal(escapeStyleText('a{color:red}</STYLE><script>x</script></style>'), 'a{color:red}\\3c /style><script>x</script>\\3c /style>')

  const ir = composeSiteIRFromBrief(brief('<main><h1>Hi</h1></main>', 'body{color:red}'))
  ir.candidates.a.design.css = 'body{color:red}</style><script>alert(1)</script>'
  const preview = renderPreviewHtml(ir, { candidateId: 'a', route: '/' })
  assert.doesNotMatch(preview, /<script>alert\(1\)<\/script>/i)
  assert.match(preview, /\[data-sbd="a"\]\{color:red\}/)
})

test('CRITICAL-2: injectIntoHtmlHead skips comments, raw-text elements, and quoted attributes before real <head>', () => {
  const snippet = '<meta name="x" content="1">'
  const doc = '<!-- <head> --><div data-x="<head>"></div><title><head></title><textarea><head></textarea><style>/* <head> */</style><script>var a="<head>"</script><html><head><title>Real</title></head><body>ok</body></html>'
  const out = injectIntoHtmlHead(doc, snippet)
  assert.match(out, /<html><head><meta name="x" content="1"><title>Real<\/title><\/head>/)
  assert.ok(out.startsWith('<!-- <head> -->'))

  const doctypeOnly = '<!-- <head> --><!doctype html><html><body>hi</body></html>'
  assert.equal(injectIntoHtmlHead(doctypeOnly, snippet), '<!-- <head> --><!doctype html><head><meta name="x" content="1"></head><html><body>hi</body></html>')

  assert.equal(injectIntoHtmlHead('<p>frag</p>', snippet), '<head><meta name="x" content="1"></head><p>frag</p>')
  assert.equal(injectIntoHtmlHead('<p>frag</p>', snippet, { fallbackPrepend: true }), '<meta name="x" content="1"><p>frag</p>')
})

test('HIGH-1: adoptSite strips un-semicoloned @import across CSS', () => {
  const adopted = adoptSite({
    pages: {
      '/': '<style>@import url(http://127.0.0.1/a)\nbody{color:red}\n@media all{@import url(http://127.0.0.1/b)}@import url(http://127.0.0.1/c)</style><p>hi</p>',
    },
  })
  assert.doesNotMatch(adopted.design.css, /@import/i)
  assert.match(adopted.design.css, /body\{color:red\}/)
  assert.match(adopted.design.css, /@media all\{\}/)
})

test('ROUND-2: </styl</stylee> reassembly is neutralized in readDesignFolder and adoptSite', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-reasm-'))
  try {
    mkdirSync(join(dir, 'design', 'a'), { recursive: true })
    writeFileSync(join(dir, 'design', 'a', 'style.css'), 'body{color:red}</styl</stylee><script>alert(1)</script> .kept{margin:0}')
    writeFileSync(join(dir, 'design', 'a', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>')
    writeFileSync(join(dir, 'design', 'a', 'index.html'), '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><img src="icon.svg" alt="icon"><p class="kept">ok</p></body></html>')

    const read = readDesignFolder(dir, 'design')
    const adopted = adoptSite({ pages: read.candidates.a.adopt.pages })
    assert.doesNotMatch(adopted.design.css, /<\/style/i)
    assert.match(adopted.design.css, /\.kept\{margin:0\}/, 'CSS after </styl</stylee> is not truncated')
    assert.doesNotMatch(adopted.design.pages['/'], /alert\(1\)|<script/i)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ROUND-3: folder/adopt <style> attrs and </style/foo> closers are neutralized', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-r3-folder-'))
  try {
    mkdirSync(join(dir, 'design', 'a'), { recursive: true })
    writeFileSync(join(dir, 'design', 'a', 'bg.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>')
    writeFileSync(join(dir, 'design', 'a', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>')
    writeFileSync(join(dir, 'design', 'a', 'index.html'), '<!doctype html><html><head><style id="main">body{background:url(bg.svg)} img{width:10px}</style></head><body><img src="icon.svg" alt="icon"></body></html>')
    const folder = readDesignFolder(dir, 'design')
    const html = folder.candidates.a.adopt.pages['/']
    assert.match(html, /data:image\/svg\+xml/)
    assert.match(html, /:is\(img,svg\)/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  const adoptedSlash = adoptSite({
    pages: { '/': '<!doctype html><html><head><style>body{color:red}</style/x></head><body><p>hi</p></body></html>' },
  })
  assert.match(adoptedSlash.design.css, /body\{color:red\}/)
  assert.doesNotMatch(adoptedSlash.design.pages['/'], /color:red|<\/style/i)
})

test('ROUND-4: selector-only img rewrite and commented <style> are ignored in folder.mjs and adopt.mjs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-r4-folder-'))
  try {
    mkdirSync(join(dir, 'design', 'a'), { recursive: true })
    writeFileSync(join(dir, 'design', 'a', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>')
    writeFileSync(join(dir, 'design', 'a', 'index.html'), '<!doctype html><html><head>' +
      '<!-- <style>body{color:purple}</style> -->' +
      '<style id="main">/* img */ img.hero{width:10px}@media (min-width:720px){img{width:20px}}body{background:url(img/photo.jpg)}p::before{content:"my img"}</style>' +
      '</head><body><img src="icon.svg" alt="icon"></body></html>')
    const folder = readDesignFolder(dir, 'design')
    const html = folder.candidates.a.adopt.pages['/']
    assert.match(html, /:is\(img,svg\)\.hero\{width:10px\}/)
    assert.match(html, /@media \(min-width:720px\)\{:is\(img,svg\)\{width:20px\}\}/)
    assert.match(html, /url\(img\/photo\.jpg\)/)
    assert.match(html, /content:"my img"/)
    assert.match(html, /<!-- <style>body\{color:purple\}<\/style> -->/)

    const adopted = adoptSite({ pages: { '/': html } })
    assert.doesNotMatch(adopted.design.css, /color:purple/)
    assert.match(adopted.design.css, /:is\(img,svg\)\.hero/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ROUND-7: abrupt HTML5 comments and doctype first-> are handled across html.mjs and adopt.mjs', () => {
  assert.match(injectIntoHtmlHead('<!--><head></head>-->', '<meta name=x>'), /^<!--><head><meta name=x><\/head>-->/)
  assert.equal(replaceStyleBlocks('<!--><style>body{}</style>-->', () => '<style>REPLACED</style>'), '<!--><style>REPLACED</style>-->')
  assert.doesNotMatch(adoptSite({ pages: { '/': '<!--><div onclick="alert(1)">hi</div>-->' } }).design.pages['/'], /onclick|alert\(/i)
  assert.equal(injectIntoHtmlHead('<!doctype html "><html><head></head></html>', '<meta name=x>'), '<!doctype html "><html><head><meta name=x></head></html>')
})

test('ROUND-8: adopt comment offset, --!> comment-end-bang, and folder quote parity are handled', () => {
  assert.doesNotMatch(adoptSite({ pages: { '/': 'x<!-- <a title=" --><div onclick=alert(1)>hi</div>' } }).design.pages['/'], /onclick|alert\(/i)

  assert.equal(injectIntoHtmlHead('<!-- --!><head></head>', '<meta name=x>'), '<!-- --!><head><meta name=x></head>')
  assert.equal(replaceStyleBlocks('<!-- --!><style>d{}</style><!-- -->', () => '<style>REPLACED</style>'), '<!-- --!><style>REPLACED</style><!-- -->')
  assert.doesNotMatch(adoptSite({ pages: { '/': '<!-- --!><div onclick="alert(1)">A</div><!-- -->' } }).design.pages['/'], /onclick|alert\(/i)
  assert.equal(parseDesignHtml('<!-- --!><p>ok</p>').tree[0]?.tag, 'p')

  const dir = mkdtempSync(join(tmpdir(), 'sb-r8-folder-'))
  try {
    mkdirSync(join(dir, 'design', 'a'), { recursive: true })
    writeFileSync(join(dir, 'design', 'a', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>')
    writeFileSync(join(dir, 'design', 'a', 'index.html'), '<!doctype html><html><head><style>.a { content: "x\n""y"; } img { width: 10px; }</style></head><body><img src="icon.svg" alt="icon"></body></html>')
    const html = readDesignFolder(dir, 'design').candidates.a.adopt.pages['/']
    assert.doesNotMatch(html, /:is\(img,svg\)/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ROUND-9: adopt comment-aware script removal, foreign CDATA in html.mjs, and folder unquoted <bad-url-token> are handled', () => {
  const adoptedComment = adoptSite({ pages: { '/': '<!-- <script> --><div onclick=alert(1)>hi</div><!-- </script> -->' } }).design.pages['/']
  assert.match(adoptedComment, /<div>hi<\/div>/)
  assert.doesNotMatch(adoptedComment, /onclick|alert\(/i)

  const injected = injectIntoHtmlHead('<svg><style><![CDATA[ </style> <head> ]]></style></svg><head><title>Real</title></head>', '<meta name=x>')
  assert.match(injected, /<\/svg><head><meta name=x><title>Real<\/title><\/head>/)
  const replaced = replaceStyleBlocks('<!doctype html "<style>a{}</style>"><style>b{}</style>', () => '<style>REPLACED</style>')
  assert.equal(replaced, '<!doctype html "<style>a{}</style>"><style>REPLACED</style>')

  const dir = mkdtempSync(join(tmpdir(), 'sb-r9-folder-'))
  try {
    mkdirSync(join(dir, 'design', 'a'), { recursive: true })
    writeFileSync(join(dir, 'design', 'a', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>')
    writeFileSync(join(dir, 'design', 'a', 'index.html'), '<!doctype html><html><head><style>.a { background: url(foo\n"x); } img { width: 10px; }</style></head><body><img src="icon.svg" alt="icon"></body></html>')
    const html = readDesignFolder(dir, 'design').candidates.a.adopt.pages['/']
    assert.match(html, /:is\(img,svg\) \{ width: 10px; \}/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ROUND-10: folder.mjs skips CSS comments between url( and quoted string before img selector rewrite', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-r10-folder-'))
  try {
    mkdirSync(join(dir, 'design', 'a'), { recursive: true })
    writeFileSync(join(dir, 'design', 'a', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>')
    writeFileSync(join(dir, 'design', 'a', 'index.html'), '<!doctype html><html><head><style>.z { background: url(/* c */ "a)"); } img { width: 10px; }</style></head><body><img src="icon.svg" alt="icon"></body></html>')
    const html = readDesignFolder(dir, 'design').candidates.a.adopt.pages['/']
    assert.match(html, /:is\(img,svg\) \{ width: 10px; \}/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ROUND-11: folder.mjs rewrites comment-preceded and uppercase img selectors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-r11-folder-'))
  try {
    mkdirSync(join(dir, 'design', 'a'), { recursive: true })
    writeFileSync(join(dir, 'design', 'a', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>')
    writeFileSync(join(dir, 'design', 'a', 'index.html'), '<!doctype html><html><head><style>/* c */img{width:1px}.a >/* c */img{width:2px}.b{}/* c */img{width:3px}IMG{width:4px}.my/* c */img{width:5px}</style></head><body><img src="icon.svg" alt="icon"></body></html>')
    const html = readDesignFolder(dir, 'design').candidates.a.adopt.pages['/']
    assert.match(html, /\/\* c \*\/:is\(img,svg\)\{width:1px\}/)
    assert.match(html, /\.a >\/\* c \*\/:is\(img,svg\)\{width:2px\}/)
    assert.match(html, /\.b\{\}\/\* c \*\/:is\(img,svg\)\{width:3px\}/)
    assert.match(html, /:is\(img,svg\)\{width:4px\}/)
    assert.match(html, /\.my\/\* c \*\/img\{width:5px\}/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('HIGH-2: font-host blocks SSRF redirects, enforces redirect cap, Content-Length pre-check, and streaming byte cap', async () => {
  const sheetUrl = 'https://fonts.googleapis.com/css2?family=Inter'

  let hitInternal = false
  const redirectFetch = async (url, init) => {
    assert.equal(init.redirect, 'manual')
    if (url === sheetUrl) {
      return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:9999/evil.css' } })
    }
    hitInternal = true
    return new Response('evil')
  }
  const ssrfRes = await hostFonts({ links: [sheetUrl], text: 'Hello', fetchImpl: redirectFetch })
  assert.equal(hitInternal, false)
  assert.equal(ssrfRes.fellBack[0].why, 'not-allowed')

  const loopRes = await hostFonts({
    links: [sheetUrl],
    text: 'Hello',
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: '/css2?hop=1' } }),
  })
  assert.equal(loopRes.fellBack[0].why, 'too-many-redirects')

  let bodyRead = false
  const hugeHeaderRes = await hostFonts({
    links: [sheetUrl],
    text: 'Hello',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-length': String(10_000_000) }),
      body: {
        getReader() {
          return {
            async read() { bodyRead = true; return { done: true } },
            async cancel() {},
          }
        },
      },
    }),
  })
  assert.equal(bodyRead, false)
  assert.equal(hugeHeaderRes.fellBack[0].why, 'too-large')

  let cancelled = false
  let reads = 0
  const streamCapRes = await hostFonts({
    links: [sheetUrl],
    text: 'Hello',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      body: {
        getReader() {
          return {
            async read() {
              reads++
              if (reads > 3) throw new Error('stream should have been cancelled early')
              return { done: false, value: new Uint8Array(1_100_000) }
            },
            async cancel() { cancelled = true },
          }
        },
      },
    }),
  })
  assert.equal(cancelled, true)
  assert.equal(reads, 2)
  assert.equal(streamCapRes.fellBack[0].why, 'too-large')
})

test('HIGH-3: png.mjs rejects malformed IHDR, missing IDAT, zip-bombs, and non-positive or oversized dims', () => {
  const shortIhdr = Buffer.concat([PNG_SIG, makeChunk('IHDR', Buffer.from([0, 0, 0, 1])), makeChunk('IEND', Buffer.alloc(0))])
  assert.throws(() => decodePng(shortIhdr), /IHDR length/)

  const wrongFirst = Buffer.concat([PNG_SIG, makeChunk('tEXt', Buffer.from('hi')), makeChunk('IHDR', Buffer.alloc(13)), makeChunk('IEND', Buffer.alloc(0))])
  assert.throws(() => decodePng(wrongFirst), /IHDR must be first/)

  const ihdr1x1 = Buffer.alloc(13)
  ihdr1x1.writeUInt32BE(1, 0); ihdr1x1.writeUInt32BE(1, 4); ihdr1x1[8] = 8; ihdr1x1[9] = 6
  const noIdat = Buffer.concat([PNG_SIG, makeChunk('IHDR', ihdr1x1), makeChunk('IEND', Buffer.alloc(0))])
  assert.throws(() => decodePng(noIdat), /missing IDAT/)

  const zipBomb = Buffer.concat([PNG_SIG, makeChunk('IHDR', ihdr1x1), makeChunk('IDAT', deflateSync(Buffer.alloc(100_000))), makeChunk('IEND', Buffer.alloc(0))])
  assert.throws(() => decodePng(zipBomb), (err) => err?.code === 'ERR_BUFFER_TOO_LARGE' || /larger than|maxOutputLength/i.test(err?.message ?? ''))

  assert.throws(() => createCanvas(0, 5, [0, 0, 0, 255]), RangeError)
  assert.throws(() => createCanvas(-1, 5, [0, 0, 0, 255]), RangeError)
  assert.throws(() => createCanvas(20000, 20000, [0, 0, 0, 255]), RangeError)
  assert.throws(() => encodePng({ width: 0, height: 0, data: new Uint8Array(0) }), RangeError)
  assert.throws(() => resizeRgba(createCanvas(2, 2, [0, 0, 0, 255]), 0, 2), RangeError)
})

test('MEDIUM-3: shots and compareAdoption surface errors cleanly instead of silent swallowing', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'sb-shot-err-'))
  try {
    const shotRes = await takeShots({ chromePath: process.execPath, pages: [{ candidate: 'a', route: '/', html: '<p>x</p>' }], outDir })
    assert.equal(shotRes.status, 'skipped')
    assert.equal(shotRes.reason, 'BROWSER_SHOT_FAILED')
    assert.ok(Array.isArray(shotRes.errors) && shotRes.errors.length === 1)
  } finally {
    rmSync(outDir, { recursive: true, force: true })
  }

  const cmpRes = await compareAdoption({
    chromePath: process.execPath,
    pairs: [{ candidate: 'a', route: '/', originalFile: join(tmpdir(), 'definitely-missing-file.html'), adoptedHtml: '<p>x</p>' }],
  })
  assert.equal(cmpRes[0].measured, false)
  assert.ok(typeof cmpRes[0].error === 'string' && cmpRes[0].error.length > 0)
})

test('BROWSER: comment-trapped <head> is bypassed in prerenderScripted and runBrowserSmoke, and closeAllBrowserPools cleans up active pools', async (t) => {
  const { prerenderScripted } = await import('../src/design/prerender.mjs')
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')

  const root = mkdtempSync(join(tmpdir(), 'sb-sec-browser-'))
  mkdirSync(join(root, 'a'))
  try {
    const timedHtml = '<!-- <head> --><html><head><title>t</title></head><body><div id="out"></div><script>document.getElementById("out").textContent = String(Date.now());</script></body></html>'
    const read = { candidates: { a: { adopt: { pages: { '/': timedHtml } } } }, notes: [] }
    await prerenderScripted(read, { root, chromePath })
    assert.doesNotMatch(read.candidates.a.adopt.pages['/'], /\d{12,}/)
    assert.match(read.notes[0].why, /Time-dependent text was left empty/)

    const overflowHtml = '<!-- <head> --><!doctype html><html><head></head><body><main style="width:2000px">overflow</main></body></html>'
    const smoke = await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [overflowHtml], 768: [overflowHtml], 375: [overflowHtml] } })
    assert.equal(smoke.viewports[375].status, 'fail')
    assert.ok(smoke.viewports[375].reasons.includes('HORIZONTAL_OVERFLOW'))

    const pool = createBrowserPool(chromePath)
    await pool.withTab({ width: 640, height: 480 }, async ({ call }) => {
      await call('Page.enable')
    })
    const profileDir = pool.profile
    assert.ok(profileDir && existsSync(profileDir))
    await closeAllBrowserPools()
    assert.equal(existsSync(profileDir), false)

    writeFileSync(join(root, 'secret.txt'), 'TOP_SECRET')
    const safeHtml = '<!doctype html><html><body style="margin:0;background:#fff"><main style="padding:20px"><p>Safe</p></main></body></html>'
    const attackHtml = '<!doctype html><html><head><meta http-equiv="refresh" content="0;url=https://evil.test/bounce"></head>' +
      '<body style="margin:0;background:#fff" onload="document.body.innerHTML=\'HACKED\'">' +
      '<main style="padding:20px"><p>Safe</p></main>' +
      '<script>document.body.innerHTML="SCRIPT_RAN"</script>' +
      '<img src="https://evil.test/leak.png" alt="">' +
      '<img src="file://' + join(root, 'secret.txt').replace(/\\/g, '/') + '" alt="">' +
      '<img src="file://evil-host/share/unc.png" alt="">' +
      '<iframe src="index.html"></iframe></body></html>'
    const attackFile = join(root, 'a', 'index.html')
    writeFileSync(attackFile, attackHtml)
    const [cmp] = await compareAdoption({
      chromePath,
      pairs: [{ candidate: 'a', route: '/', originalFile: attackFile, adoptedHtml: safeHtml }],
    })
    assert.equal(cmp.measured, true, cmp.error)
    assert.ok(cmp.diff <= 0.05, `CDP isolation must block script/network/parent-file/UNC/iframe (diff=${cmp.diff})`)
  } finally {
    await closeAllBrowserPools()
    rmSync(root, { recursive: true, force: true })
  }
})
