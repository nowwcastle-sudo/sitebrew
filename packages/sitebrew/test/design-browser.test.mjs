import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { renderPreviewHtml } from '../src/studio/shell.mjs'
import { brief, pieceBrief, pieceHtml } from './design-fixtures.mjs'

// Tests that start a real browser live here so a slow machine runs them next to, not inside, the other design tests.
test('screenshots: compose pictures every designed candidate on desktop and phone, and a revise replaces only the candidate it redrew', async (t) => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { stat } = await import('node:fs/promises')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const page = (tint) => ({ design: { pages: { '/': `<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p></main>` }, css: `body{background:${tint};color:#222}`, fonts: ['Gowun Batang'] } })
    const env = { ...process.env, SITEBREW_CHROME_PATH: chrome }
    const composed = await callTool('sitebrew_compose_candidates', { projectId, brief: {},
      contentCore: { ...brief('x').contentCore, candidates: { a: page('#fee'), b: page('#efe') } } }, registry, { env })
    const { screenshots } = composed.data
    assert.equal(screenshots.status, 'taken')
    assert.deepEqual([...new Set(screenshots.files.map(({ candidate }) => candidate))], ['a', 'b'])
    assert.deepEqual([...new Set(screenshots.files.map(({ view }) => view))].sort(), ['desktop', 'phone'])
    const before = await stat(screenshots.files.find(({ candidate }) => candidate === 'b').path)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const revised = await callTool('sitebrew_revise', { projectId, mode: 'L1', expectedRevision: composed.data.revision, payload: { design: { a: page('#ffd') } } }, registry, { env })
    assert.deepEqual([...new Set(revised.data.screenshots.files.map(({ candidate }) => candidate))], ['a'])
    assert.equal((await stat(screenshots.files.find(({ candidate }) => candidate === 'b').path)).mtimeMs, before.mtimeMs, 'b was not redrawn')
  })
})

test('browser: the pieces work on a real page: today is marked, tabs switch, the priced list keeps a running total', async (t) => {
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { spawnSync } = await import('node:child_process')
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const ir = composeSiteIRFromBrief(pieceBrief(pieceHtml))
  const probe = '<script>addEventListener("load",function(){setTimeout(function(){var r=document.querySelectorAll("[data-today]").length,tabs=document.querySelectorAll("[role=tab]"),p=document.querySelectorAll("[role=tabpanel]");' +
    'tabs[1].click();var shown=[].map.call(p,function(x){return x.hidden?0:1}).join("");var plus=document.querySelectorAll(".order button")[1];plus.click();plus.click();document.querySelectorAll(".order button")[3].click();' +
    'document.title="R"+JSON.stringify({today:r,shown:shown,list:document.querySelector("[role=tablist]").hidden,total:document.querySelector("[data-order-total] output").textContent})},50)})</script>'
  const dir = mkdtempSync(join(tmpdir(), 'sb-piece-'))
  try {
    const file = join(dir, 'p.html')
    writeFileSync(file, renderPreviewHtml(ir, { candidateId: 'a' }).replace('</body>', probe + '</body>'))
    const run = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--user-data-dir=' + join(dir, 'u'), '--virtual-time-budget=2500', '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000 })
    const result = JSON.parse(/<title>R(\{.*?\})<\/title>/.exec(run.stdout)?.[1] ?? 'null')
    assert.deepEqual(result, { today: 1, shown: '01', list: false, total: '12,100원' })
  } finally { rmSync(dir, { recursive: true, force: true }) }
})


test('browser: an order list inside the contact form adds the picks and the total to the message', async (t) => {
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { spawnSync } = await import('node:child_process')
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const html = '<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p><form class="f" data-sb-form="contact"><label>Name <input name="name"></label>' +
    '<div class="order" data-sb-piece="order-total" data-sb-from="menu"></div><button type="submit">Send</button></form></main>'
  const ir = composeSiteIRFromBrief(pieceBrief(html))
  ir.forms = { ...ir.forms, submitForm: { provider: 'test', enabled: true, endpoint: 'https://forms.example.net/send' } }
  const probe = '<script>addEventListener("load",function(){setTimeout(function(){window.fetch=function(u,o){document.title="B"+o.body;return Promise.resolve({ok:true})};' +
    'var b=document.querySelectorAll(".order button");b[1].click();b[1].click();b[3].click();var note=document.querySelector(".order > p:last-child").textContent;' +
    'document.querySelector("form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));document.title+="|N"+note},80)})</script>'
  const dir = mkdtempSync(join(tmpdir(), 'sb-order-'))
  try {
    const file = join(dir, 'p.html')
    writeFileSync(file, renderPreviewHtml(ir, { candidateId: 'a' }).replace('</body>', probe + '</body>'))
    const run = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--user-data-dir=' + join(dir, 'u'), '--virtual-time-budget=2500', '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000 })
    const title = /<title>([^<]*)<\/title>/.exec(run.stdout)?.[1] ?? ''
    const body = JSON.parse(title.slice(1, title.indexOf('|N')).replace(/&quot;/g, '"'))
    assert.equal(body.order, 'Salt bread x 2, Latte x 1 / 12,100원')
    assert.match(title, /\|NYour picks and the total are added to your message/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('browser: a phone number broken over two lines and a phone header with its links piled up and no menu are caught', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const page = (css, body) => renderPreviewHtml(composeSiteIRFromBrief(brief(body, css)), { candidateId: 'a' })
  const run = async (html) => (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[375]
  const base = 'body{background:#fff8ec;color:#2a1b10;font-size:1.1rem}main{padding:0 20px}'
  const links = ['소개', '진료', '오시는 길', '자주 묻는 질문', '소식'].map((name) => `<a href="/${name}">${name}</a>`).join('')
  const wrapped = await run(page(base + '.call{width:70px}', '<main><h1>하루 동물병원</h1><p class="call">02-3446-8821</p></main>'))
  assert.ok(wrapped.reasons.includes('PHONE_WRAPPED'))
  const whole = await run(page(base + '.call{width:70px;white-space:nowrap}', '<main><h1>하루 동물병원</h1><p class="call">02-3446-8821</p></main>'))
  assert.ok(!whole.reasons.includes('PHONE_WRAPPED'))
  const piled = await run(page(base + 'nav a{display:block;padding:14px 0}', `<header><a href="/">하루 동물병원</a><nav>${links}</nav></header><main><h1>하루 동물병원</h1></main>`))
  assert.ok(piled.reasons.includes('NAV_STACKED'))
  const menu = await run(page(base + 'nav a{display:block;padding:14px 0}', `<header><a href="/">하루 동물병원</a><details><summary>메뉴</summary><nav>${links}</nav></details></header><main><h1>하루 동물병원</h1></main>`))
  const row = await run(page(base + 'nav{display:flex;overflow-x:auto;white-space:nowrap;gap:16px}nav a{padding:14px 0}', `<header><a href="/">하루 동물병원</a><nav>${links}</nav></header><main><h1>하루 동물병원</h1></main>`))
  for (const fine of [menu, row]) assert.ok(!fine.reasons.includes('NAV_STACKED'))
})

test('browser: sitebrew\'s own defaults keep a bare page from failing tap-target and phone-wrap, and an agent rule still wins', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const run = async (css) => {
    const html = renderPreviewHtml(composeSiteIRFromBrief(brief('<header><a href="/">하</a><nav><a href="/menu">메</a><a href="/visit">위</a></nav></header><main><h1>하루 제과점</h1>' +
      '<p class="call"><a href="tel:02-3446-8821">02-3446-8821</a></p><label><input type="checkbox"> 동의합니다</label><button>보내기</button></main>',
    'body{font-size:1.1rem;background:#fff;color:#222}header a,nav a{font-size:12px;padding:0}.call{width:70px}main{padding:0 20px}' + css)), { candidateId: 'a' })
    return (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[375]
  }
  const bare = await run('')
  assert.ok(!bare.reasons.includes('TAP_TARGET_TOO_SMALL') && !bare.reasons.includes('PHONE_WRAPPED'), bare.reasons.join() + ' ' + JSON.stringify(bare.design?.smallTargets))
  const overridden = await run('a[href^="tel:"]{white-space:normal}')
  assert.ok(overridden.reasons.includes('PHONE_WRAPPED'), 'an agent rule beats the default')
})

test('browser: after the mail app is opened the visitor can still copy what they wrote', async (t) => {
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { spawnSync } = await import('node:child_process')
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const ir = composeSiteIRFromBrief(brief('<main><h1>{{brand.name}}</h1><form data-sb-form="contact"><label>메시지 <input name="message"></label><button type="submit">보내기</button></form></main>'))
  ir.forms = { ...ir.forms, contactLink: { type: 'mailto', value: 'mailto:hello@haru.example' } }
  const probe = '<script>addEventListener("load",function(){setTimeout(function(){var f=document.querySelector("form");f.querySelector("input").value="안녕하세요";f.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));' +
    'var d=document.querySelector("[data-sb-form-fallback]");document.title="R"+JSON.stringify({status:document.querySelector("[data-sb-form-status]").textContent,box:d&&d.querySelector("textarea").value,label:d&&d.querySelector("textarea").getAttribute("aria-label")})},50)})</script>'
  const dir = mkdtempSync(join(tmpdir(), 'sb-form-'))
  try {
    const file = join(dir, 'p.html')
    writeFileSync(file, renderPreviewHtml(ir, { candidateId: 'a', previewOrigin: '' }).replace('</body>', probe + '</body>'))
    const run = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--user-data-dir=' + join(dir, 'u'), '--virtual-time-budget=2500', '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000 })
    const result = JSON.parse(/<title>R(\{.*?\})<\/title>/s.exec(run.stdout)?.[1] ?? 'null')
    assert.match(result.status, /메일 앱/)
    assert.match(result.box, /hello@haru\.example[\s\S]*message: 안녕하세요/)
    assert.ok(result.label)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('browser: an imported photo shows on a real page whether the page names it by id, by file name or by full path', async (t) => {
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { withFileMedia } = await import('../src/qa/shot-media.mjs')
  const { spawnSync } = await import('node:child_process')
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const dir = mkdtempSync(join(tmpdir(), 'sb-photo-'))
  try {
    mkdirSync(join(dir, 'project', 'sitebrew-media'), { recursive: true })
    writeFileSync(join(dir, 'project', 'sitebrew-media', 'abc123.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64'))
    const ir = composeSiteIRFromBrief(brief('<main><h1>{{brand.name}}</h1><img src="/media/hero" alt="a"><img src="/media/abc123.png" alt="b"><img src="/media/sitebrew-media/abc123.png" alt="c"></main>'))
    ir.assets = { hero: { id: 'hero', kind: 'image', slotType: 'decorative', source: 'stock-free', path: 'sitebrew-media/abc123.png', mediaType: 'image/png', alt: 'a', sectionIds: [], assetIds: [] } }
    const html = withFileMedia({ a: [{ route: '/', html: renderPreviewHtml(ir, { candidateId: 'a' }) }] }, [join(dir, 'project')]).a[0].html
    const probe = '<script>addEventListener("load",function(){setTimeout(function(){document.title="R"+[].map.call(document.querySelectorAll("main img"),function(i){return i.complete&&i.naturalWidth>0?1:0}).join("")},50)})</script>'
    const file = join(dir, 'p.html')
    writeFileSync(file, html.replace('</body>', probe + '</body>'))
    const run = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--allow-file-access-from-files', '--user-data-dir=' + join(dir, 'u'), '--virtual-time-budget=2500', '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000 })
    assert.match(run.stdout, /<title>R111<\/title>/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('browser: the checklist counts ticked items and shows its print button', async (t) => {
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { spawnSync } = await import('node:child_process')
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const ir = composeSiteIRFromBrief(brief('<main><h1>{{brand.name}}</h1><ul data-sb-piece="checklist"><li>신분증</li><li>검사 결과</li><li>약 목록</li></ul></main>', 'li::before{content:"";display:block;width:20px;height:20px;border:2px solid #000}'))
  const probe = '<script>addEventListener("load",function(){setTimeout(function(){var b=document.querySelectorAll("input[type=checkbox]");var before=document.querySelector("[data-sb-checklist-bar]").hidden;b[0].click();b[2].click();' +
    'var drawn=getComputedStyle(document.querySelector("[data-sb-piece=checklist] li"),"::before").content;document.title="R"+JSON.stringify({drawn:drawn,hiddenBefore:before,hiddenAfter:document.querySelector("[data-sb-checklist-bar]").hidden,count:document.querySelector("[data-sb-checklist-bar] output").textContent})},50)})</script>'
  const dir = mkdtempSync(join(tmpdir(), 'sb-check-'))
  try {
    const file = join(dir, 'p.html')
    writeFileSync(file, renderPreviewHtml(ir, { candidateId: 'a' }).replace('</body>', probe + '</body>'))
    const run = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--user-data-dir=' + join(dir, 'u'), '--virtual-time-budget=2500', '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000 })
    const result = JSON.parse(/<title>R(\{.*?\})<\/title>/s.exec(run.stdout)?.[1] ?? 'null')
    assert.deepEqual(result, { drawn: 'none', hiddenBefore: false, hiddenAfter: false, count: '2 / 3' })
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('dry run: a drawn page gets the browser verdict before anything is saved, and only for the candidates that were drawn', async (t) => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const env = { ...process.env, SITEBREW_CHROME_PATH: chrome }
    const thin = { design: { pages: { '/': '<main><h1>{{brand.name}}</h1></main>' }, css: 'body{background:#fee;color:#222}', fonts: ['Gowun Batang'] } }
    const input = { projectId, brief: {}, contentCore: { ...brief('x').contentCore, candidates: { a: thin } } }
    const dry = await callTool('sitebrew_compose_candidates', { ...input, dryRun: true }, registry, { env })
    assert.equal(dry.ok, true)
    assert.deepEqual(dry.data.qaPreview.measuredCandidates, ['a'])
    assert.ok(dry.data.qaPreview.blockingReasons.some(({ gate, code }) => gate === 'mobileOverflow' && code === 'THIN_PAGE'), 'the thin page is named before compose')
    const skipped = await callTool('sitebrew_compose_candidates', { ...input, dryRun: true, runBrowserSmoke: false }, registry, { env })
    assert.equal(skipped.data.qaPreview, undefined)
    assert.doesNotThrow(() => registry.readProject(root, 0), 'a dry run saves nothing: the project is still at revision 0')
    // What the dry run says is what the real compose then says: the agent never meets a new verdict after saving.
    const named = (reasons) => [...new Set(reasons.filter(({ gate }) => gate !== 'mobileOverflow').map(({ gate, code }) => gate + ':' + code))].sort()
    const real = await callTool('sitebrew_compose_candidates', input, registry, { env })
    assert.ok(real.ok, real.summary)
    assert.deepEqual(named(dry.data.qaPreview.blockingReasons), named(real.data.qaReport.blockingReasons))
    assert.ok(real.data.qaReport.blockingReasons.some(({ code }) => code === 'THIN_PAGE'), 'the browser verdict the dry run named is the one compose gives')
  })
})

test('browser: the menu piece opens by itself on a wide screen and hides its button', async (t) => {
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { spawnSync } = await import('node:child_process')
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const ir = composeSiteIRFromBrief(brief('<header><nav data-sb-piece="menu"><a href="/a">소개</a><a href="/b">메뉴</a><a href="/c">오시는 길</a></nav></header><main><h1>x</h1></main>'))
  const probe = '<script>addEventListener("load",function(){setTimeout(function(){var d=document.querySelector("details[data-sb-menu]"),s=d.querySelector("summary");document.title="R"+JSON.stringify({open:d.open,summary:getComputedStyle(s).display})},50)})</script>'
  const dir = mkdtempSync(join(tmpdir(), 'sb-menu-'))
  try {
    const file = join(dir, 'p.html')
    writeFileSync(file, renderPreviewHtml(ir, { candidateId: 'a' }).replace('</body>', probe + '</body>'))
    const run = (width) => JSON.parse(/<title>R(\{.*?\})<\/title>/s.exec(spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--window-size=' + width + ',800', '--user-data-dir=' + join(dir, 'u' + width), '--virtual-time-budget=2500', '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000 }).stdout)?.[1] ?? 'null')
    assert.deepEqual(run(1200), { open: true, summary: 'none' })
    assert.deepEqual(run(400), { open: false, summary: 'flex' })
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('browser: a decorative word hidden from readers is still measured for contrast, as the accessibility audit does', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const run = async (color) => {
    const html = renderPreviewHtml(composeSiteIRFromBrief(brief('<main><h1>하루 제과점</h1><h2><span class="big" aria-hidden="true">하루</span>체험 클래스</h2></main>',
      'body{background:#f4f6f0;color:#222;font-size:1.1rem}main{padding:0 20px}.big{font-size:90px;color:' + color + '}')), { candidateId: 'a' })
    return (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[1440]
  }
  assert.ok((await run('#c7dacf')).reasons.includes('LOW_CONTRAST'))
  assert.ok(!(await run('#3f6b57')).reasons.includes('LOW_CONTRAST'))
})

test('browser: a skip link waiting off the edge is not a clipped control, but a link cut off by its card still is', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const page = (css, body) => renderPreviewHtml(composeSiteIRFromBrief(brief(body, css)), { candidateId: 'a' })
  const run = async (html) => (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[375]
  const base = 'body{background:#fff8ec;color:#2a1b10;font-size:1.1rem;overflow-x:hidden}main{padding:0 20px}.skip{position:absolute;left:-999px;top:0}.skip:focus{left:8px}'
  const skip = await run(page(base, '<a class="skip" href="#main">Skip to main content</a><main id="main"><h1>하루 제과점</h1><p>매일 굽는 빵</p></main>'))
  assert.ok(!skip.reasons.includes('CONTROL_CLIPPED'))
  const cut = await run(page(base + '.card{width:200px;overflow:hidden}.card a{display:block;width:300px}', '<main><h1>하루 제과점</h1><div class="card"><a href="tel:0212345678">전화 02-1234-5678로 주문하기</a></div></main>'))
  assert.ok(cut.reasons.includes('CONTROL_CLIPPED'))
})

test('browser: a script that restores saved state from storage is frozen as the first-visit page', async (t) => {
  const { prerenderScripted } = await import('../src/design/prerender.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const html = '<!doctype html><html><head><title>t</title></head><body><ul id="l"></ul><script>var s={};try{s=JSON.parse(localStorage.getItem("c")||"{}")}catch(e){}["Passport","Pay slips"].forEach(function(x,i){var li=document.createElement("li");li.textContent=x+(s[i]?" done":"");document.getElementById("l").appendChild(li)})</script></body></html>'
  const read = { candidates: { a: { adopt: { pages: { '/': html } } } }, notes: [] }
  const root = mkdtempSync(join(tmpdir(), 'sb-pre-test-'))
  mkdirSync(join(root, 'a'))
  try { await prerenderScripted(read, { root, chromePath }) } finally { rmSync(root, { recursive: true, force: true }) }
  assert.match(read.candidates.a.adopt.pages['/'], /<li>Passport<\/li><li>Pay slips<\/li>/)
})

test('browser: a script that asks the network is frozen only when its picture does not depend on the answer, and a dependent one is reported by name', async (t) => {
  const { prerenderScripted } = await import('../src/design/prerender.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const page = (script) => `<!doctype html><html><head><title>t</title></head><body><div id="dial"></div><section class="card" id="card">waiting</section><script>${script}</script></body></html>`
  const alike = page('document.getElementById("dial").innerHTML="<svg width=40 height=40><circle cx=20 cy=20 r=18></circle></svg>";fetch("hits.json").then(function(r){return r.json()}).catch(function(){})')
  const depends = page('fetch("data.json").then(function(r){return r.json()}).then(function(){document.getElementById("card").textContent="loaded"}).catch(function(){document.getElementById("card").textContent="offline"})')
  const read = { candidates: { a: { adopt: { pages: { '/': alike } } }, b: { adopt: { pages: { '/': depends } } } }, notes: [] }
  const root = mkdtempSync(join(tmpdir(), 'sb-pre-net-'))
  mkdirSync(join(root, 'a'))
  mkdirSync(join(root, 'b'))
  try { await prerenderScripted(read, { root, chromePath }) } finally { rmSync(root, { recursive: true, force: true }) }
  assert.match(read.candidates.a.adopt.pages['/'], /<circle/, 'the same picture refused or answered: kept')
  assert.doesNotMatch(read.candidates.a.adopt.pages['/'], /<script/)
  assert.match(read.candidates.b.adopt.pages['/'], /waiting/, 'a picture that needs the answer is left as written, not frozen')
  const note = read.notes.find(({ candidate }) => candidate === 'b')
  assert.match(note.why, /depends on the answer/)
  assert.match(note.why, /#card stays empty/, 'the empty place is named')
})

test('the places where two renderings of a page differ are named by the closest id or class', async () => {
  const { differingSpots } = await import('../src/design/prerender-network.mjs')
  assert.deepEqual(differingSpots('<main><div class="deck wide"><p>one</p></div></main>', '<main><div class="deck wide"><p>two</p></div></main>'), ['.deck'])
  assert.deepEqual(differingSpots('<section id="card"><p>a</p></section>', '<section id="card"><p>b</p></section>'), ['#card'])
  assert.deepEqual(differingSpots('<p>same</p>', '<p>same</p>'), [])
})

test('browser: text kept for screen readers only is not text at the edge, plain text at the edge still is', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const page = (css, body) => renderPreviewHtml(composeSiteIRFromBrief(brief(body, css)), { candidateId: 'a' })
  const run = async (html) => (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[375]
  const base = 'body{background:#fff8ec;color:#2a1b10;font-size:1.1rem}main{padding:0 20px}.sr{position:absolute;left:0;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}'
  const hidden = await run(page(base, '<main><h1>하루 제과점</h1><p>매일 굽는 빵을 팝니다</p><span class="sr">Opening hours for the week</span></main>'))
  assert.ok(!hidden.reasons.includes('TEXT_AT_EDGE'), JSON.stringify(hidden.design.edgeText))
  const parked = await run(page(base + '.skip{position:absolute;left:-999px;top:0}', '<a class="skip" href="#m">Skip to main content</a><main id="m"><h1>하루 제과점</h1><p>매일 굽는 빵을 팝니다</p></main>'))
  assert.ok(!parked.reasons.includes('TEXT_AT_EDGE'), 'a skip link parked off the page is not text at the edge: ' + JSON.stringify(parked.design.edgeText))
  const shown = await run(page('body{background:#fff8ec;color:#2a1b10;font-size:1.1rem}main{padding:0}', '<main><h1>하루 제과점</h1><p>매일 굽는 빵을 팝니다</p></main>'))
  assert.ok(shown.reasons.includes('TEXT_AT_EDGE'))
  // A wide window: a block pushed flush to the window side is reported, the same page with its margin is not.
  const wide = async (css) => (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [page(css, '<main><h1>하루 제과점</h1><p>매일 굽는 빵을 팝니다</p></main>')], 768: [page(css, '<main><h1>하루 제과점</h1><p>매일 굽는 빵을 팝니다</p></main>')], 375: [page(css, '<main><h1>하루 제과점</h1><p>매일 굽는 빵을 팝니다</p></main>')] } })).viewports[1440]
  assert.ok((await wide(base.replace('main{padding:0 20px}', 'main{padding:0}'))).reasons.includes('TEXT_AT_EDGE'), 'text flush to the window edge on desktop')
  assert.ok(!(await wide(base.replace('main{padding:0 20px}', 'main{padding:0 5vw}'))).reasons.includes('TEXT_AT_EDGE'), 'padded text on desktop is fine')
})

test('browser: text under a picture or a fixed bar is reported, text laid over a picture is not', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const page = (css, body) => renderPreviewHtml(composeSiteIRFromBrief(brief(body, css)), { candidateId: 'a' })
  const run = async (html) => (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[375]
  const base = 'body{background:#fff8ec;color:#2a1b10;font-size:1.1rem}main{padding:20px}.wrap{position:relative;height:200px}'
  const over = '<main><div class="wrap"><h2>오늘의 빵은 일곱 시에 나와요</h2><svg class="art" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#c33"/></svg></div></main>'
  assert.ok((await run(page(base + '.art{position:absolute;left:0;top:0;width:300px;height:100px;pointer-events:none}', over))).reasons.includes('TEXT_COVERED'), 'a drawing on top of a heading hides it')
  const behind = '<main><div class="wrap"><svg class="art" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#fcb"/></svg><h2>오늘의 빵은 일곱 시에 나와요</h2></div></main>'
  assert.ok(!(await run(page(base + '.art{position:absolute;left:0;top:0;width:300px;height:100px}h2{position:relative}', behind))).reasons.includes('TEXT_COVERED'), 'a drawing behind the heading is intended')
  const bar = '<main><h1>하루 제과점</h1><p class="last">마지막 줄이에요 마지막 줄이에요</p></main><div class="bar">전화 02-1234-5678</div>'
  assert.ok((await run(page(base + '.last{margin-top:1400px}.bar{position:fixed;bottom:0;left:0;right:0;height:60px;background:#2a1b10;color:#fff}', bar))).reasons.includes('TEXT_COVERED'), 'a fixed bar lands on the last line')
})

test('browser: drawn letters that run into the page text are reported, a label inside its own drawing is not', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const page = (css, body) => renderPreviewHtml(composeSiteIRFromBrief(brief(body, css)), { candidateId: 'a' })
  const run = async (html) => (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[375]
  const base = 'body{background:#fff8ec;color:#2a1b10;font-size:1.1rem}main{padding:20px}.wrap{position:relative;height:180px}.dial{position:absolute;left:0;top:0;width:260px;height:120px}'
  const dial = '<svg class="dial" viewBox="0 0 260 120"><text x="20" y="80" font-size="60">45 min</text></svg>'
  const onText = '<main><div class="wrap">' + dial + '<p class="lede">첫 방문은 무료이고 사십오 분쯤 걸려요.</p></div></main>'
  assert.ok((await run(page(base + '.lede{position:absolute;left:10px;top:30px;margin:0}', onText))).reasons.includes('TEXT_OVERLAP'), 'drawn letters over a paragraph')
  const apart = '<main><div class="wrap">' + dial + '<p class="lede">첫 방문은 무료이고 사십오 분쯤 걸려요.</p></div></main>'
  assert.ok(!(await run(page(base + '.lede{position:absolute;left:10px;top:140px;margin:0}', apart))).reasons.includes('TEXT_OVERLAP'), 'the same drawing with the paragraph below it')
})

test('browser: contrast is measured on a cream page with a drawn texture; a photo behind the text is still left to the person', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const page = (css, body) => renderPreviewHtml(composeSiteIRFromBrief(brief(body, css)), { candidateId: 'a' })
  const run = async (html) => (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[375]
  const texture = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8'%3E%3Cpath d='M0 8L8 0' stroke='%23e9e2d0'/%3E%3C/svg%3E\")"
  const body = '<main><h1>하루 제과점</h1><p class="small">매일 아침 직접 굽는 빵을 팔아요. 오늘도 일곱 시부터 문을 열어요.</p></main>'
  const base = `body{background-color:#f6f1e4;background-image:${texture};color:#2a1b10;font-size:1.1rem}`
  assert.ok((await run(page(base + '.small{color:#6f7f6a;font-size:.9rem}', body))).reasons.includes('LOW_CONTRAST'), 'small pale-green text on cream with a texture')
  assert.ok(!(await run(page(base + '.small{color:#2a1b10}', body))).reasons.includes('LOW_CONTRAST'), 'good contrast with a texture passes')
  const gradient = 'body{background:linear-gradient(#f6f1e4,#2a1b10);color:#f0e6d2;font-size:1.1rem}'
  assert.ok(!(await run(page(gradient, body))).reasons.includes('LOW_CONTRAST'), 'a gradient is judged by its best stop, so it is not reported when one end suits the text')
})

test('browser: a heading word cut across two lines is reported, a heading that wraps between words is not', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const page = (css, body) => renderPreviewHtml(composeSiteIRFromBrief(brief(body, css)), { candidateId: 'a' })
  const run = async (html) => (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[375]
  const base = 'body{background:#fff8ec;color:#2a1b10;font-size:1.1rem}main{padding:0 20px}h1{font-size:2.6rem;margin:0}'
  const cut = await run(page(base + 'h1{width:6.5rem;word-break:break-all}', '<main><h1>Circuit directory</h1><p>Licensed electricians</p></main>'))
  assert.ok(cut.reasons.includes('WORD_BROKEN'), JSON.stringify(cut.design.wordBroken))
  const fine = await run(page(base, '<main><h1>Circuit directory for homes</h1><p>Licensed electricians</p></main>'))
  assert.ok(!fine.reasons.includes('WORD_BROKEN'), JSON.stringify(fine.design.wordBroken))
})

test('dry run pictures: the home page of each drawn concept, and only a concept that changed is drawn again', async (t) => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const env = { ...process.env, SITEBREW_CHROME_PATH: chrome }
    const page = (tint) => ({ design: { pages: { '/': '<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p></main>' }, css: `body{background:${tint};color:#222}`, fonts: ['Gowun Batang'] } })
    const dry = (candidates) => callTool('sitebrew_compose_candidates', { projectId, brief: {}, dryRun: true, contentCore: { ...brief('x').contentCore, candidates } }, registry, { env })
    const first = await dry({ a: page('#fee'), b: page('#efe') })
    assert.equal(first.data.screenshots.status, 'taken')
    assert.deepEqual(first.data.screenshots.redrawn, ['a', 'b'])
    assert.deepEqual([...new Set(first.data.screenshots.files.map(({ candidate }) => candidate))], ['a', 'b'])
    const again = await dry({ a: page('#fee'), b: page('#efe') })
    assert.deepEqual(again.data.screenshots.redrawn, [], 'nothing changed, nothing drawn again')
    assert.equal(again.data.screenshots.files.length, first.data.screenshots.files.length)
    const changed = await dry({ a: page('#fee'), b: page('#eef') })
    assert.deepEqual(changed.data.screenshots.redrawn, ['b'])
    assert.doesNotThrow(() => registry.readProject(root, 0), 'still nothing saved to the project')
  })
})

test('dry run: a paragraph repeated on a page is reported as a warning before compose, as compose reports it', async (t) => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const env = { ...process.env, SITEBREW_CHROME_PATH: chrome }
    const twice = '<p>We bake the bread early every morning for the street.</p>'
    const page = { design: { pages: { '/': `<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p>${twice}<section>${twice}</section></main>` }, css: 'body{color:#222}', fonts: ['Gowun Batang'] } }
    const input = { projectId, brief: {}, contentCore: { ...brief('x').contentCore, candidates: { a: page } } }
    const dry = await callTool('sitebrew_compose_candidates', { ...input, dryRun: true }, registry, { env })
    const real = await callTool('sitebrew_compose_candidates', input, registry, { env })
    const code = (warnings) => (warnings?.a ?? []).map((warning) => warning.code)
    assert.ok(code(dry.data.qaPreview.warnings).includes('DESIGN_REPEATED_TEXT'), JSON.stringify(dry.data.qaPreview.warnings))
    assert.ok(code(Object.fromEntries(Object.entries(real.data.truthByCandidate).map(([id, truth]) => [id, truth.warnings]))).includes('DESIGN_REPEATED_TEXT'))
  })
})

test('browser: a form whose fields are marked aria-required only is not sent empty, focus goes to the first missing field, a valid one is sent once', async (t) => {
  const { designRuntime } = await import('../src/design/runtime.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { execFileSync } = await import('node:child_process')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const root = mkdtempSync(join(tmpdir(), 'sb-required-'))
  try {
    const form = '<form data-sb-form="contact"><label for="n">Your name</label><input id="n" name="name" aria-required="true"><label for="e">Email</label><input id="e" name="email" type="email" required>' +
      '<textarea id="m" name="message" aria-label="Message" aria-required="true"></textarea><div role="radiogroup" aria-label="How" aria-required="true"><input type="radio" name="how" value="call"><input type="radio" name="how" value="mail"></div>' +
      '<input type="checkbox" name="svc" value="a" aria-required="true"><input type="checkbox" name="svc" value="b" aria-required="true"><input type="checkbox" id="ok" name="ok" aria-required="true"><button type="submit">Send</button></form>'
    // Nothing leaves the page: fetch is replaced by a counter before the runtime loads.
    const stub = 'window.__sent=[];window.fetch=function(u,o){window.__sent.push(o.body);return Promise.resolve({ok:true})};'
    const run = `function set(n,v){var x=document.querySelector('[name='+n+']');x.value=v}
function go(){var f=document.querySelector('form');f.requestSubmit();var s=f.querySelector('[data-sb-form-status]');return {sent:window.__sent.length,active:document.activeElement&&(document.activeElement.name||document.activeElement.id),status:s?s.textContent:'',invalid:[].map.call(f.querySelectorAll('[aria-invalid]'),function(x){return x.name||x.getAttribute('aria-label')})}}
var out={};out.empty=go();
set('email','ana@example.com');out.noName=go();set('name','Ana');out.noMessage=go();
set('message','Hello');out.noGroups=go();
document.querySelector('[name=how]').checked=true;document.querySelector('[name=svc]').checked=true;out.noConsent=go();
document.getElementById('ok').checked=true;out.valid=go();
document.getElementById('o').textContent=JSON.stringify(out)`
    const page = '<!doctype html><meta charset="utf-8"><body>' + form + '<pre id="o"></pre><script>' + stub + '</script><script>' + designRuntime({ endpoint: 'https://forms.invalid/send', locale: 'en', brandName: 'Test' }) + '</script><script>setTimeout(function(){' + run + '},50)</script>'
    writeFileSync(join(root, 'page.html'), page)
    const dom = execFileSync(chromePath, ['--headless=new', '--disable-gpu', '--user-data-dir=' + join(root, 'p'), '--dump-dom', '--virtual-time-budget=3000', pathToFileURL(join(root, 'page.html')).href], { encoding: 'utf8', timeout: 30000 })
    const result = JSON.parse(/<pre id="o">([\s\S]*?)<\/pre>/.exec(dom)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'))
    assert.equal(result.empty.sent, 0, 'an empty form is not sent (the browser stops it on the field that has required)')
    assert.equal(result.noName.sent, 0, 'with only the name and message missing nothing is sent')
    assert.equal(result.noName.active, 'name', 'focus goes to the first missing field')
    assert.match(result.noName.status, /^Please fill in: Your name, Message/)
    assert.deepEqual(result.noMessage.invalid, ['message', 'how', 'svc', 'ok'], 'every missing field is marked once, a group by its first input')
    assert.equal(result.noMessage.sent, 0)
    assert.equal(result.noGroups.sent, 0, 'a radio group and a checkbox group need one choice each, not every box')
    assert.deepEqual(result.noGroups.invalid, ['how', 'svc', 'ok'], 'the filled field is no longer marked')
    assert.equal(result.noConsent.sent, 0, 'a single required checkbox must be ticked')
    assert.equal(result.noConsent.active, 'ok')
    assert.deepEqual(result.noConsent.invalid, ['ok'], 'one choice in each group is enough')
    assert.equal(result.valid.sent, 1, 'a valid form is sent once')
    assert.deepEqual(result.valid.invalid, [], 'nothing is marked once the form is complete')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('browser pool: shared pool runs prerender, smoke, shots, and compareAdoption in 1 Chrome launch, blocking external JS via CSP', async (t) => {
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { createBrowserPool } = await import('../src/qa/browser-pool.mjs')
  const { prerenderScripted } = await import('../src/design/prerender.mjs')
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { takeShots } = await import('../src/qa/shots.mjs')
  const { compareAdoption } = await import('../src/qa/compare-shots.mjs')
  const { decodePng } = await import('../src/qa/png.mjs')
  const { readFileSync } = await import('node:fs')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')

  const dir = mkdtempSync(join(tmpdir(), 'sb-pool-'))
  mkdirSync(join(dir, 'a'))
  mkdirSync(join(dir, 'shots'))
  const pool = createBrowserPool(chrome)
  try {
    const htmlWithExternal = '<!doctype html><html><head><title>Pool</title></head><body>' +
      '<header style="position:fixed;top:0;left:0;right:0;height:60px;background:#111;color:#fff">HDR</header>' +
      '<main style="padding-top:80px"><h1>Bakery</h1><div id="drawn" style="height:900px;background:#fc0"></div><div style="height:900px;background:#0cf">slice2</div></main>' +
      '<script>document.getElementById("drawn").textContent="INLINE_RAN"</script>' +
      '<script src="https://cdn.jsdelivr.net/npm/evil/x.js"></script></body></html>'
    writeFileSync(join(dir, 'a', 'index.html'), htmlWithExternal)

    const read = { candidates: { a: { adopt: { pages: { '/': htmlWithExternal } } } }, notes: [] }
    await prerenderScripted(read, { root: dir, chromePath: chrome, browserPool: pool })
    assert.match(read.candidates.a.adopt.pages['/'], /INLINE_RAN/)
    assert.doesNotMatch(read.candidates.a.adopt.pages['/'], /<script/)

    const smoke = await runBrowserSmoke({
      chromePath: chrome,
      htmlByViewport: { 1440: [htmlWithExternal], 768: [htmlWithExternal], 375: [htmlWithExternal] },
      browserPool: pool,
    })
    assert.ok(['pass', 'fail'].includes(smoke.status))

    const shots = await takeShots({
      chromePath: chrome,
      pages: [{ candidate: 'a', route: '/', html: htmlWithExternal }],
      outDir: join(dir, 'shots'),
      browserPool: pool,
    })
    assert.equal(shots.status, 'taken')
    const slice1 = shots.files.find((f) => f.view === 'desktop' && f.scrolledTo === 0)
    const slice2 = shots.files.find((f) => f.view === 'desktop' && f.scrolledTo === 900)
    assert.ok(slice1 && slice2)
    // Verify slice 1 shows the #111 fixed header at y=20, while slice 2 at y=900 captures cleanly via CDP clip without header overlap
    const png1 = decodePng(readFileSync(slice1.path))
    const png2 = decodePng(readFileSync(slice2.path))
    const top1 = (20 * png1.width + 100) * 4
    const top2 = (20 * png2.width + 100) * 4
    const mid2 = (300 * png2.width + 100) * 4
    assert.deepEqual([png1.data[top1], png1.data[top1 + 1], png1.data[top1 + 2]], [17, 17, 17], 'slice 1 top shows fixed header')
    assert.ok(png2.data[top2] > 200 && png2.data[top2 + 2] < 50, 'slice 2 top shows #fc0 without fixed header distortion')
    assert.ok(png2.data[mid2] < 50 && png2.data[mid2 + 2] > 200, 'slice 2 mid shows #0cf band')

    const cmp = await compareAdoption({
      chromePath: chrome,
      pairs: [{ candidate: 'a', route: '/', originalFile: join(dir, 'a', 'index.html'), adoptedHtml: htmlWithExternal }],
      browserPool: pool,
    })
    assert.equal(cmp[0].measured, true)
    assert.equal(pool.launches, 1, 'entire pipeline used a single Chrome process')
  } finally {
    await pool.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('browser pool: repeated createBrowserPool -> throwing withTab -> normal withTab -> close leaves zero temp profile dirs', async (t) => {
  const { existsSync } = await import('node:fs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { createBrowserPool } = await import('../src/qa/browser-pool.mjs')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')

  for (let round = 0; round < 3; round++) {
    const pool = createBrowserPool(chrome)
    try {
      await assert.rejects(
        pool.withTab({ width: 800, height: 600 }, async () => {
          throw new Error('intentional tab failure')
        }),
        /intentional tab failure/,
      )
      const title = await pool.withTab({ width: 800, height: 600 }, async ({ call }) => {
        await call('Page.enable')
        await call('Page.setDocumentContent', { frameId: (await call('Page.getFrameTree')).frameTree.frame.id, html: '<title>ok</title>' })
        const { result } = await call('Runtime.evaluate', { expression: 'document.title', returnByValue: true })
        return result.value
      })
      assert.equal(title, 'ok')
      assert.ok(pool.profile && existsSync(pool.profile), 'profile exists while pool is open')
    } finally {
      await pool.close()
    }
    assert.equal(existsSync(pool.profile), false, `round ${round}: profile directory deleted immediately after pool.close()`)
  }
})

test('compareAdoption preserves inline SVG gradients/clip-paths and MathML with pixel fidelity across adoptSite -> renderPreviewHtml', async (t) => {
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { compareAdoption } = await import('../src/qa/compare-shots.mjs')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')

  const dir = mkdtempSync(join(tmpdir(), 'sb-svg-fidelity-'))
  try {
    const svgHtml = '<!doctype html><html><head><style>' +
      'body{margin:0;background:#fff8ec;color:#1f1a14;font-family:sans-serif}' +
      'main{padding:32px}.card > h2{margin:0 0 12px}.hero-rect{fill:url(#g)}' +
      '</style></head><body><main><h1>Haru Studio</h1><div class="card"><h2>Crafted</h2>' +
      '<svg width="240" height="120" viewBox="0 0 240 120" role="img" aria-label="Gradient emblem">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#c33"/><stop offset="100%" stop-color="#2a7a4b"/></linearGradient>' +
      '<clipPath id="c"><rect x="10" y="10" width="220" height="100" rx="16"/></clipPath></defs>' +
      '<rect class="hero-rect" width="240" height="120" clip-path="url(#c)"/></svg>' +
      '<p>Daily 09:00 – 17:00</p><p>020 5550 0100</p></div></main></body></html>'
    const originalFile = join(dir, 'original.html')
    writeFileSync(originalFile, svgHtml)
    const { design } = adoptSite({ pages: { '/': svgHtml }, brandName: 'Haru Studio', facts: { hours: 'Daily 09:00 – 17:00', phone: '020 5550 0100' } })
    const ir = composeSiteIRFromBrief({
      ...brief('<main><h1>Haru Studio</h1></main>'),
      contentCore: {
        ...brief('<main><h1>Haru Studio</h1></main>').contentCore,
        verifiedFacts: { hours: 'Daily 09:00 – 17:00', phone: '020 5550 0100' },
        candidates: { a: { design } },
      },
    })
    const adoptedHtml = renderPreviewHtml(ir, { candidateId: 'a', route: '/' })
    const [cmp] = await compareAdoption({
      chromePath: chrome,
      pairs: [{ candidate: 'a', route: '/', originalFile, adoptedHtml }],
    })
    assert.equal(cmp.measured, true, cmp.error)
    assert.ok(cmp.diff <= 0.12, `inline SVG gradient/clip-path pixel diff too high: ${cmp.diff}`)
    assert.equal(cmp.worst, undefined)

    const mathHtml = '<!doctype html><html><body style="margin:0;background:#fff;padding:24px;font-family:sans-serif"><math display="block"><mfrac><msup><mi>a</mi><mn>2</mn></msup><mi>b</mi></mfrac></math></body></html>'
    const mathFile = join(dir, 'math.html')
    writeFileSync(mathFile, mathHtml)
    const [mathCmp] = await compareAdoption({
      chromePath: chrome,
      pairs: [{ candidate: 'a', route: '/', originalFile: mathFile, adoptedHtml: mathHtml }],
    })
    assert.equal(mathCmp.measured, true, mathCmp.error)
    assert.ok(mathCmp.diff <= 0.12)
    assert.equal(mathCmp.worst, undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
