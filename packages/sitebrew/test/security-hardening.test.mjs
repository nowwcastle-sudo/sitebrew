import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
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
import { compareAdoption, sanitizeOriginalHtml } from '../src/qa/compare-shots.mjs'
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

  const sanitized = sanitizeOriginalHtml('<!-- <head> --><html><head><title>x</title></head><body>hi</body></html>')
  assert.match(sanitized, /^<!-- <head> --><html><head><meta http-equiv="Content-Security-Policy"/)
})

test('HIGH-1: sanitizeOriginalHtml and adoptSite strip un-semicoloned @import, meta refresh, srcset and inline style URLs', () => {
  const adopted = adoptSite({
    pages: {
      '/': '<style>@import url(http://127.0.0.1/a)\nbody{color:red}\n@media all{@import url(http://127.0.0.1/b)}@import url(http://127.0.0.1/c)</style><p>hi</p>',
    },
  })
  assert.doesNotMatch(adopted.design.css, /@import/i)
  assert.match(adopted.design.css, /body\{color:red\}/)
  assert.match(adopted.design.css, /@media all\{\}/)

  const dirty = '<!doctype html><html><head>' +
    '<meta http-equiv="refresh" content="0;url=http://169.254.169.254/">' +
    '<meta http-equiv="&#114;efresh" content="0;url=http://127.0.0.1/">' +
    '<style>@import url(http://127.0.0.1/x)\n@media all{@import url(http://127.0.0.1/y)}@import url(http://127.0.0.1/z)</style>' +
    '</head><body>' +
    '<div style="background:url(http://127.0.0.1:9999/x);color:red">hi</div>' +
    '<div style="background:url(&quot;http://127.0.0.1:9999/y&quot;)">quoted</div>' +
    '<div style="background:url(data:image/svg+xml,%3Csvg/%3E)">data</div>' +
    '<img srcset="http://127.0.0.1:9999/leak.png 1x, https://evil.test/2x.png 2x">' +
    '<img srcset="http://127.0.0.1:9999/leak.png 1x, data:image/png;base64,AA== 2x">' +
    '</body></html>'
  const clean = sanitizeOriginalHtml(dirty)
  assert.doesNotMatch(clean, /refresh|169\.254\.169\.254|127\.0\.0\.1|evil\.test|@import/i)
  assert.match(clean, /background:none;color:red/)
  assert.match(clean, /data:image\/svg\+xml/)
  assert.match(clean, /srcset="data:image\/png;base64,AA== 2x"/)
})

test('ROUND-2: zero-padded entities, &colon;/&tab;/&newline;, and </styl</stylee> reassembly are neutralized', () => {
  const paddedDirty = '<!doctype html><html><head>' +
    '<meta http-equiv="&#00000114;&#00000101;f&#00000114;esh" content="0;url=http://169.254.169.254/">' +
    '<meta http-equiv="re&tab;fresh" content="0;url=http://127.0.0.1/">' +
    '</head><body>' +
    '<div style="background:url(&#00000104;ttp&#00000058;//127.0.0.1:9999/a)">zero</div>' +
    '<div style="background:url(ht&tab;tp&colon;//127.0.0.1:9999/b)">tab</div>' +
    '<div style="background:url(http&#x0000003a;//127.0.0.1:9999/c)">hex</div>' +
    '<img src="ht&newline;tp&colon;//127.0.0.1:9999/img.png">' +
    '<img srcset="&#00000104;ttp&#00000058;//127.0.0.1:9999/1x.png 1x, https&colon;//evil.test/2x.png 2x">' +
    '<img srcset="ht&tab;tp&colon;//127.0.0.1:9999/leak.png 1x, data:image/png;base64,AA== 2x">' +
    '</body></html>'
  const cleanPadded = sanitizeOriginalHtml(paddedDirty)
  assert.doesNotMatch(cleanPadded, /169\.254\.169\.254|127\.0\.0\.1|evil\.test|refresh/i)
  assert.match(cleanPadded, /srcset="data:image\/png;base64,AA== 2x"/)

  const dir = mkdtempSync(join(tmpdir(), 'sb-reasm-'))
  try {
    mkdirSync(join(dir, 'design', 'a'), { recursive: true })
    writeFileSync(join(dir, 'design', 'a', 'style.css'), 'body{color:red}</styl</stylee><script>alert(1)</script> .kept{margin:0}')
    writeFileSync(join(dir, 'design', 'a', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>')
    writeFileSync(join(dir, 'design', 'a', 'index.html'), '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><img src="icon.svg" alt="icon"><p class="kept">ok</p></body></html>')

    const cleanCompare = sanitizeOriginalHtml(
      '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><p>ok</p></body></html>',
      join(dir, 'design', 'a'),
    )
    assert.doesNotMatch(cleanCompare, /<\/styl<\/stylee>/i)
    assert.equal((cleanCompare.match(/<\/style/gi) ?? []).length, 1, 'only the real closing </style> tag exists')
    assert.match(cleanCompare, /\\3c \/style/)
    assert.match(cleanCompare, /\.kept\{margin:0\}<\/style>/)

    const read = readDesignFolder(dir, 'design')
    const adopted = adoptSite({ pages: read.candidates.a.adopt.pages })
    assert.doesNotMatch(adopted.design.css, /<\/style/i)
    assert.match(adopted.design.css, /\.kept\{margin:0\}/, 'CSS after </styl</stylee> is not truncated')
    assert.doesNotMatch(adopted.design.pages['/'], /alert\(1\)|<script/i)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ROUND-3: RAWTEXT comment desync, </style/foo> closers, semicolonless/named entities, CSS escapes/comments, URL attrs, and folder/adopt <style> attrs are neutralized', () => {
  const commentDesync = '<!doctype html><html><head></head><body>' +
    '<style><!--</style><meta http-equiv="refresh" content="0;url=https://evil.example">' +
    '<img src="https://evil.example/x.png" onload="alert(1)">--></style></body></html>'
  const cleanDesync = sanitizeOriginalHtml(commentDesync)
  assert.doesNotMatch(cleanDesync, /refresh|evil\.example|onload|alert\(/i)

  const slashCloser = '<!doctype html><html><head><style>@import url(https://evil.example/a.css); body{background:url(https://evil.example/b.png)}</style/foo></head><body></body></html>'
  const cleanSlash = sanitizeOriginalHtml(slashCloser)
  assert.doesNotMatch(cleanSlash, /@import|evil\.example|<\/style\/foo>/i)
  assert.match(cleanSlash, /body\{background:none\}<\/style>/)

  const tabCloser = '<!doctype html><html><head><style>@import url(https://evil.example/a.css)</style\tattr=1></head><body></body></html>'
  const cleanTab = sanitizeOriginalHtml(tabCloser)
  assert.doesNotMatch(cleanTab, /@import|evil\.example|<\/style\t/i)

  const entitiesAndCss = '<!doctype html><html><head>' +
    '<meta http-equiv="refre&#115h" content="0;url=https://evil.example">' +
    '<style>@/*c*/import url(https://evil.example/a.css); body{background:url("ht\\74 ps://evil.example/b.png")}</style>' +
    '</head><body background="https://evil.example/bg.png">' +
    '<img src="https&#58//evil.example/a.png">' +
    '<img src="https&#x3a//evil.example/b.png">' +
    '<div style="background:url&lpar;https://evil.example/c.png&rpar;">x</div>' +
    '<img src="&sol;&sol;evil.example/d.png" srcset="&sol;&sol;evil.example/e.png 2x">' +
    '<a href="#x" ping="https://evil.example/p">go</a>' +
    '<form action="https://evil.example/f"><button formaction="https://evil.example/fa">send</button></form>' +
    '<blockquote cite="https://evil.example/c">q</blockquote>' +
    '<object data="https://evil.example/o"></object>' +
    '<img longdesc="https://evil.example/ld" usemap="https://evil.example/um">' +
    '</body></html>'
  const cleanEntities = sanitizeOriginalHtml(entitiesAndCss)
  assert.doesNotMatch(cleanEntities, /refresh|evil\.example|@\/\*c\*\/import|background=|ping=|action=|formaction=|cite=|longdesc=|usemap=/i)
  assert.match(cleanEntities, /href="#x"/)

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

test('ROUND-4: escaped quotes in url(), unquoted url(/*), CSS hex whitespace, comment-vs-RAWTEXT, <style />, selector-only img rewrite, and commented <style>', () => {
  // R4-SB-1 & R4-SB-2
  const r4Css = '<!doctype html><html><head><style>' +
    'a{background:url("https://evil.com/a\\"b.png")}' +
    'b{background:url(https://evil.com/*);color:red}' +
    '@\\69\nmport url(https://evil.com/a.css);' +
    'c{background:\\75\\72\nl(https://evil.com/b.png)}' +
    '</style></head><body>' +
    '<div style="background:url(&quot;https://evil.com/c\\&quot;d.png&quot;);color:blue">inline</div>' +
    '</body></html>'
  const cleanR4Css = sanitizeOriginalHtml(r4Css)
  assert.doesNotMatch(cleanR4Css, /evil\.com|@import|mport/i)
  assert.match(cleanR4Css, /b\{background:none;color:red\}/)
  assert.match(cleanR4Css, /background:none;color:blue/)

  // R4-SB-3: HTML comment wrapping <script> tokens must NOT eat KEEP_ME; <style /> enters RAWTEXT; blocked containers dropped
  const r4Comments = '<!doctype html><html><head></head><body>' +
    '<!-- <script> --><div class="real">KEEP_ME</div><!-- </script> -->' +
    '<style />body{color:red}</style><img onerror="alert(1)" src="https://evil.com/x.png">' +
    '<svg><circle cx="1" cy="1" r="1"/></svg>' +
    '<noscript><img src="https://evil.com/ns.png"></noscript>' +
    '<template><script>evil()</script></template>' +
    '</body></html>'
  const cleanComments = sanitizeOriginalHtml(r4Comments)
  assert.match(cleanComments, /<div class="real">KEEP_ME<\/div>/)
  assert.doesNotMatch(cleanComments, /onerror|alert\(|evil\.com|<svg|<noscript|<template/i)
  assert.match(cleanComments, /<style>body\{color:red\}<\/style>/)

  // R4-SB-4: folder.mjs selector-only img -> :is(img,svg) rewrite & commented <style> ignored in folder.mjs and adopt.mjs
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

test('ROUND-5: character-level url() + comment scanning and HTML5-aware consumeBalancedContainer neutralize all edge cases', () => {
  const urlComments = '<!doctype html><html><head><style>' +
    'a{background:url("https://evil.com/x" /* comment */)}' +
    'b{background:url(/* comment */ "https://evil.com/y")}' +
    'c{background:url("https://evil.com/z" /* ) */)}' +
    'd{background:url(/* c */ https://evil.com/w)}' +
    'e{background:url(https://evil.com/*);color:green}' +
    '</style></head><body>' +
    '<div style="background:url(&quot;https://evil.com/inline&quot; /* ) */);color:teal">inline</div>' +
    '</body></html>'
  const cleanUrls = sanitizeOriginalHtml(urlComments)
  assert.doesNotMatch(cleanUrls, /evil\.com/i)
  assert.match(cleanUrls, /a\{background:none\}/)
  assert.match(cleanUrls, /b\{background:none\}/)
  assert.match(cleanUrls, /c\{background:none\}/)
  assert.match(cleanUrls, /d\{background:none\}/)
  assert.match(cleanUrls, /e\{background:none;color:green\}/)
  assert.match(cleanUrls, /background:none;color:teal/)

  const containers = '<!doctype html><html><head></head><body>' +
    '<template><div title="</template><script>alert(1)"></div></template><p>KEEP_AFTER</p>' +
    '<template><!-- </template> --><div>SHOULD_BE_DROPPED</div></template><p>AFTER_TPL</p>' +
    '<svg><!-- </svg> --><rect/><script>evil()</script></svg><p>AFTER_SVG</p>' +
    '</body></html>'
  const cleanContainers = sanitizeOriginalHtml(containers)
  assert.doesNotMatch(cleanContainers, /alert\(1\)|SHOULD_BE_DROPPED|evil\(\)|<template|<svg/i)
  assert.match(cleanContainers, /<p>KEEP_AFTER<\/p>/)
  assert.match(cleanContainers, /<p>AFTER_TPL<\/p>/)
  assert.match(cleanContainers, /<p>AFTER_SVG<\/p>/)
})

test('ROUND-6: bogus comment quote desync, CSS string line continuations, and SVG CDATA are neutralized', () => {
  const bogus = '<!doctype html><html><head>' +
    "<!foo '><meta http-equiv=refresh content=0;url=https://evil.com/>" +
    '<?foo "><script>alert(1)</script><meta http-equiv="refresh" content="0;url=https://evil.com/">' +
    '</head><body><p>OK</p></body></html>'
  const cleanBogus = sanitizeOriginalHtml(bogus)
  assert.doesNotMatch(cleanBogus, /refresh|evil\.com|alert\(1\)|<script/i)
  assert.match(cleanBogus, /<p>OK<\/p>/)

  const lineCont = '<!doctype html><html><head><style>' +
    'a{background:url("ht\\\ntps://evil.com/x")}' +
    'b{background:url("ht\\\r\ntps://evil.com/y")}' +
    'c{background:url("ht\\\ftps://evil.com/z")}' +
    '</style></head><body>' +
    '<div style="background:url(&quot;ht&#x5c;&#x0a;tps://evil.com/inline&quot;);color:navy">x</div>' +
    '</body></html>'
  const cleanLineCont = sanitizeOriginalHtml(lineCont)
  assert.doesNotMatch(cleanLineCont, /evil\.com/i)
  assert.match(cleanLineCont, /a\{background:none\}/)
  assert.match(cleanLineCont, /b\{background:none\}/)
  assert.match(cleanLineCont, /c\{background:none\}/)
  assert.match(cleanLineCont, /background:none;color:navy/)

  const svgCdata = '<!doctype html><html><head></head><body>' +
    '<svg><![CDATA[ > </svg> ]]><rect onload="alert(1)"/></svg><p>AFTER</p>' +
    '</body></html>'
  const cleanSvg = sanitizeOriginalHtml(svgCdata)
  assert.doesNotMatch(cleanSvg, /CDATA|<rect|onload|alert\(|\]\]>/i)
  assert.match(cleanSvg, /<p>AFTER<\/p>/)
})

test('ROUND-7: abrupt HTML5 comments, CSS <bad-string-token>, legacy semicolonless entities, doctype first->, and nested foreign CDATA are handled', () => {
  // R7-SB-1
  assert.doesNotMatch(sanitizeOriginalHtml('<!--><meta http-equiv=refresh content=0;url=https://evil.com/>-->'), /refresh|evil\.com/i)
  assert.doesNotMatch(sanitizeOriginalHtml('<!---><div onclick="alert(1)">hi</div>-->'), /onclick|alert\(/i)
  assert.match(injectIntoHtmlHead('<!--><head></head>-->', '<meta name=x>'), /^<!--><head><meta name=x><\/head>-->/)
  assert.equal(replaceStyleBlocks('<!--><style>body{}</style>-->', () => '<style>REPLACED</style>'), '<!--><style>REPLACED</style>-->')
  assert.doesNotMatch(adoptSite({ pages: { '/': '<!--><div onclick="alert(1)">hi</div>-->' } }).design.pages['/'], /onclick|alert\(/i)

  // R7-SB-2
  const badStr = sanitizeOriginalHtml('<style>.a{content:"\n;background:url("https://evil.com/leak")}</style>')
  assert.doesNotMatch(badStr, /evil\.com/i)
  assert.match(badStr, /background:none/)

  // R7-SB-3
  const legacyQuot1 = sanitizeOriginalHtml('<div style="background: url(&quot //evil.com/x&quot )"></div>')
  const legacyQuot2 = sanitizeOriginalHtml('<div style="background: url(&quot//evil.com/x&quot )"></div>')
  assert.doesNotMatch(legacyQuot1, /evil\.com/i)
  assert.doesNotMatch(legacyQuot2, /evil\.com/i)
  assert.match(legacyQuot1, /background:\s*none/)
  assert.match(legacyQuot2, /background:\s*none/)

  // R7-SB-4
  assert.equal(injectIntoHtmlHead('<!doctype html "><html><head></head></html>', '<meta name=x>'), '<!doctype html "><html><head><meta name=x></head></html>')

  // R7-SB-5
  const nestedCdata = sanitizeOriginalHtml('<template><svg><![CDATA[ > </template> ]]></svg></template><p>AFTER</p>')
  assert.doesNotMatch(nestedCdata, /\]\]>|<template|<svg/i)
  assert.match(nestedCdata, /<p>AFTER<\/p>/)
})

test('ROUND-8: adopt comment offset, --!> comment-end-bang, CSS <bad-url-token>, folder quote parity, and foreign RAWTEXT tags are handled', () => {
  // adopt.mjs comment offset + bogus comment check
  assert.doesNotMatch(adoptSite({ pages: { '/': 'x<!-- <a title=" --><div onclick=alert(1)>hi</div>' } }).design.pages['/'], /onclick|alert\(/i)

  // R8-SB-1: --!> comment-end-bang across all 5 HTML scanners
  assert.doesNotMatch(sanitizeOriginalHtml('<!-- --!><meta http-equiv="refresh" content="0;url=https://evil.example"><!-- -->'), /refresh|evil\.example/i)
  assert.equal(injectIntoHtmlHead('<!-- --!><head></head>', '<meta name=x>'), '<!-- --!><head><meta name=x></head>')
  assert.equal(replaceStyleBlocks('<!-- --!><style>d{}</style><!-- -->', () => '<style>REPLACED</style>'), '<!-- --!><style>REPLACED</style><!-- -->')
  assert.doesNotMatch(adoptSite({ pages: { '/': '<!-- --!><div onclick="alert(1)">A</div><!-- -->' } }).design.pages['/'], /onclick|alert\(/i)
  assert.equal(parseDesignHtml('<!-- --!><p>ok</p>').tree[0]?.tag, 'p')

  // R8-SB-2: CSS <bad-url-token>
  const badUrl1 = sanitizeOriginalHtml('<style>.a { background: url(foo\n"x) ; background: url(https://evil.com/leak.png); }</style>')
  const badUrl2 = sanitizeOriginalHtml('<style>.a { background: url("foo\n"x") ; background: url(https://evil.com/leak.png); }</style>')
  assert.doesNotMatch(badUrl1, /evil\.com/i)
  assert.doesNotMatch(badUrl2, /evil\.com/i)
  assert.match(badUrl1, /background:\s*none/)
  assert.match(badUrl2, /background:\s*none/)

  // R8-SB-3: folder.mjs <bad-string-token> quote parity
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

  // R8-SB-4: foreign-content <style>/<title> in consumeBalancedContainer
  const foreignStyle = sanitizeOriginalHtml('<svg><style><![CDATA[ </style> </svg> ]]></style></svg><p>AFTER</p>')
  assert.doesNotMatch(foreignStyle, /\]\]>|<\/style|<svg/i)
  assert.match(foreignStyle, /<p>AFTER<\/p>/)

  const foreignTitle = sanitizeOriginalHtml('<template><svg><title>a <!-- </title> </svg> </template> --> b</title></svg></template><p>AFTER</p>')
  assert.doesNotMatch(foreignTitle, /-->|<\/title|<template|<svg/i)
  assert.match(foreignTitle, /<p>AFTER<\/p>/)
})

test('ROUND-9: quoted url <bad-string-token>, CSS \\a escapes, adopt comment-aware script removal, foreign CDATA in html.mjs, and folder unquoted <bad-url-token> are handled', () => {
  // R9-SB-1
  const qBad1 = sanitizeOriginalHtml('<style>a { background: url("foo\n"a) "); background: url(https://evil.com/leak.png); }</style>')
  const qBad2 = sanitizeOriginalHtml('<div style="background:url(&quot;foo&#10;&quot;a) &quot;);background:url(https://evil.com/leak3.png)">x</div>')
  assert.doesNotMatch(qBad1, /evil\.com/i)
  assert.doesNotMatch(qBad2, /evil\.com/i)
  assert.match(qBad1, /background:\s*none/)
  assert.match(qBad2, /background:\s*none/)

  // R9-SB-2
  const hexNewline1 = sanitizeOriginalHtml('<style>a{content:"x\\a y"}b{content:"z";background:url(https://evil.com/leak2.png)}</style>')
  const hexNewline2 = sanitizeOriginalHtml('<style>a{background:url("https://evil.com/\\a x")}</style>')
  assert.doesNotMatch(hexNewline1, /evil\.com/i)
  assert.doesNotMatch(hexNewline2, /evil\.com/i)
  assert.match(hexNewline1, /background:\s*none/)
  assert.match(hexNewline2, /background:\s*none/)

  // R9-SB-3
  const adoptedComment = adoptSite({ pages: { '/': '<!-- <script> --><div onclick=alert(1)>hi</div><!-- </script> -->' } }).design.pages['/']
  assert.match(adoptedComment, /<div>hi<\/div>/)
  assert.doesNotMatch(adoptedComment, /onclick|alert\(/i)

  // R9-SB-4
  const injected = injectIntoHtmlHead('<svg><style><![CDATA[ </style> <head> ]]></style></svg><head><title>Real</title></head>', '<meta name=x>')
  assert.match(injected, /<\/svg><head><meta name=x><title>Real<\/title><\/head>/)
  const replaced = replaceStyleBlocks('<!doctype html "<style>a{}</style>"><style>b{}</style>', () => '<style>REPLACED</style>')
  assert.equal(replaced, '<!doctype html "<style>a{}</style>"><style>REPLACED</style>')

  // R9-SB-5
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
  } finally {
    await closeAllBrowserPools()
    rmSync(root, { recursive: true, force: true })
  }
})
