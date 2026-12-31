import assert from 'node:assert/strict'
import test from 'node:test'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { runTruthGate } from '../src/core/truth.mjs'
import { scopeDesignCss } from '../src/design/css.mjs'
import { parseDesignHtml } from '../src/design/html.mjs'
import { timezoneAssumption } from '../src/design/pieces.mjs'
import { renderPreviewHtml } from '../src/studio/shell.mjs'
import { brief, pieceBrief, pieceHtml } from './design-fixtures.mjs'

// Tests that go through the facade and need no real page measurements skip the browser; Windows runners start it slowly.
const noBrowser = { env: { ...process.env, SITEBREW_NO_BROWSER: '1' } }
const gate = (ir) => runTruthGate(ir, [], { candidateId: 'a' })

test('design markup keeps only static, allowlisted elements and reports what it dropped', () => {
  const { tree, issues } = parseDesignHtml('<section onclick="x" style="color:red"><script>x</script><a href="javascript:x">a</a><img src="https://x.y/z.png"><svg viewBox="0 0 1 1"><path d="M0 0" fill="url(#g)" onload="x"/><foreignObject/></svg></section>')
  const text = JSON.stringify(tree)
  assert.doesNotMatch(text, /onclick|style|script|javascript|https:|onload|foreignObject/)
  assert.ok(issues.length >= 6)
})

test('design css is scoped to its page and refuses imports and remote urls', () => {
  const { css, issues } = scopeDesignCss('body{margin:0} .a{color:red;background:url(https://x.y/z.png)} @import "x"; @media (max-width:40rem){.a{display:none}}', 'a')
  assert.match(css, /^\[data-sbd="a"\]\{margin:0\}/)
  assert.match(css, /\[data-sbd="a"\] \.a\{color:red\}/)
  assert.doesNotMatch(css, /https|@import/)
  assert.ok(issues.length >= 2)
})

test('facts come from the one record, so an edit reaches the page; invented figures and promises block publishing', () => {
  const ok = composeSiteIRFromBrief(brief('<main><h1>{{brand.name}}: {{sections.hero.props.headline}}</h1><p>{{facts.hours}}</p><a href="tel:{{facts.phone}}">{{facts.phone}}</a></main>'))
  assert.match(renderPreviewHtml(ok, { candidateId: 'a' }), /07:00 – 20:00/)
  const edited = structuredClone(ok)
  edited.verifiedFacts.hours = '매일 08:00 – 18:00'
  assert.match(renderPreviewHtml(edited, { candidateId: 'a' }), /08:00 – 18:00/)
  assert.deepEqual(gate(ok).blockers.filter(({ code }) => code.startsWith('DESIGN_')), [])
  const bad = gate(composeSiteIRFromBrief(brief('<main><p>결제는 매장에서 해요. 픽업은 오후 6시 30분까지.</p><p>{{facts.nothing}}</p></main>')))
  const codes = bad.blockers.map(({ code }) => code)
  assert.ok(codes.includes('DESIGN_PROMISE_NOT_IN_BRIEF') && codes.includes('DESIGN_FIGURE_NOT_IN_BRIEF') && codes.includes('DESIGN_BINDING_MISSING'))
  assert.equal(bad.allowExternalPublish, false)
  assert.equal(bad.allowPreview, true)
})

test('a design page never shows editor text and its form is ours, not the agent\'s script', () => {
  const html = renderPreviewHtml(composeSiteIRFromBrief(brief('<form data-sb-form="contact"><input name="email" type="email"><button type="submit">send</button></form>')), { candidateId: 'a' })
  assert.doesNotMatch(html, /사진 올리기|PREVIEW ONLY|data-sb-open-media-guide/)
  assert.equal((html.match(/<script/g) ?? []).length, 1)
})

test('compiled design site carries scoped css, fonts and our one script; no theme body, no editor text, no empty photo box', async () => {
  const { buildNextjsOutput } = await import('../src/compiler/nextjs.mjs')
  const ir = composeSiteIRFromBrief(brief('<main><h1>{{sections.hero.props.headline}}</h1><figure><img src="/media/missing.jpg" alt=""></figure><form data-sb-form="contact"><input name="email" type="email"><button type="submit">send</button></form></main>', 'h1{color:red}'))
  ir.candidates.a.design.fonts = ['Gowun Batang']
  const out = buildNextjsOutput({ projectRoot: '/tmp/none', projectId: ir.projectId, ir: { ...ir, selectedCandidate: 'a' }, manifest: {}, outputMode: 'static', siteUrl: 'https://example.com', registry: { resolveProject: () => ({ mediaRoot: '/tmp/none' }) }, env: {} })
  const layout = out.files['app/layout.tsx']
  assert.match(layout, /data-sbd=\\"a\\"\] h1\{color:red\}/)
  assert.match(layout, /fonts\.googleapis\.com/)
  assert.doesNotMatch(layout, /sb-body|data-sb-theme|BEFORE_PAINT|grain/)
  assert.equal((layout.match(/<script/g) ?? []).length, 1)
  assert.match(layout, /form\[data-sb-form\]/)
  const everything = JSON.stringify(out.files['lib/site-model.json']) + layout
  assert.doesNotMatch(everything, /사진 올리기|PREVIEW ONLY|data-sb-open-media-guide/)
})

test('a design image must be a filled asset of the site; the file is copied and the path follows the base path', async () => {
  const { buildNextjsOutput } = await import('../src/compiler/nextjs.mjs')
  const html = '<main><img src="/media/loaf.jpg" alt="loaf"><img src="/media/ghost.jpg" alt=""></main>'
  const ir = composeSiteIRFromBrief(brief(html))
  ir.assets = { loaf: { id: 'loaf', path: 'loaf.jpg', source: 'user', slotType: 'decorative', mediaType: 'image/jpeg' } }
  const blockers = gate({ ...ir, selectedCandidate: 'a' }).blockers.filter(({ code }) => code === 'DESIGN_IMAGE_UNKNOWN')
  assert.deepEqual(blockers.map(({ src }) => src), ['/media/ghost.jpg'])
  const preview = renderPreviewHtml(ir, { candidateId: 'a', previewOrigin: 'http://x.test' })
  assert.match(preview, /src="http:\/\/x\.test\/media\/loaf\.jpg"/)
})

test('revise edits one designed page by route and a fact edit still reaches it; a candidate with no design is refused', async () => {
  const { l1Patch } = await import('../src/core/l1.mjs')
  const ir = composeSiteIRFromBrief(brief('<main><h1>one</h1></main>', 'h1{color:red}'))
  const next = l1Patch(ir, { design: { a: { pages: { '/menu': '<main><h2>menu</h2></main>' }, css: 'h1{color:blue}' } } })
  assert.deepEqual(Object.keys(next.candidates.a.design.pages).sort(), ['/', '/menu'])
  assert.equal(next.candidates.a.design.css, 'h1{color:blue}')
  assert.match(next.candidates.a.design.pages['/'], /one/)
  assert.throws(() => l1Patch(ir, { design: { b: { pages: { '/': '<main/>' } } } }), /no agent-written design/)
})

test('design gates: three designs pass, a recoloured copy is flagged, an unlabelled field is flagged, recipe checks do not apply', async () => {
  const { evaluateHardGates } = await import('../src/qa/gates.mjs')
  const { renderCandidates } = await import('../src/qa/self-heal.mjs')
  const page = (tag, cls) => `<main><h1>{{sections.hero.props.headline}}</h1><${tag} class="${cls}"><p>{{facts.hours}}</p></${tag}><form data-sb-form="contact"><input name="email" type="email" aria-label="email"><button type="submit">send</button></form></main>`
  const make = (a, b, c) => {
    const ir = composeSiteIRFromBrief(brief(page('section', 'x')))
    ir.candidates = { a: { design: { pages: { '/': a.html }, css: a.css, fonts: a.fonts } }, b: { design: { pages: { '/': b.html }, css: b.css, fonts: b.fonts } }, c: { design: { pages: { '/': c.html }, css: c.css, fonts: c.fonts } } }
    return ir
  }
  const A = { html: page('section', 'moon'), css: '.moon{background:#101030;color:#fff}', fonts: ['Gowun Batang'] }
  const B = { html: '<main><article><h1>{{sections.hero.props.headline}}</h1></article><aside class="menu"><p>{{facts.hours}}</p><form data-sb-form="contact"><input name="email" type="email" aria-label="email"><button type="submit">send</button></form></aside></main>', css: '.menu{background:#fff4d6;color:#222;border:2px solid #c33}', fonts: ['Black Han Sans'] }
  const C = { html: page('div', 'pop'), css: '.pop{background:#7be0c3;color:#12332b;font-size:1.2rem}', fonts: ['Do Hyeon'] }
  const run = (ir) => evaluateHardGates({ ir, renderedByCandidate: renderCandidates(ir), requireBrowser: false })
  const good = run(make(A, B, C))
  assert.equal(good.candidateDistance.status, 'pass')
  for (const key of ['heroDiversity', 'sectionDiversity', 'themeDiversity']) assert.notEqual(good[key].status, 'fail', key)
  assert.deepEqual(good.a11y.issues, [])
  const clone = run(make(A, { ...A, css: '.moon{background:#101030;color:#eee}' }, C))
  assert.equal(clone.candidateDistance.status, 'fail')
  const bare = run(make({ ...A, html: A.html.replace(' aria-label="email"', '') }, B, C))
  assert.ok(bare.a11y.issues.some(({ code }) => code === 'FORM_LABEL'))
})

test('browser measures what a design really draws: low contrast, tiny targets and spill are caught; a fine page passes', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const page = (css, body) => renderPreviewHtml(composeSiteIRFromBrief(brief(body, css)), { candidateId: 'a' })
  const fine = '<main><h1>하루 제과점</h1><p>매일 아침 직접 굽는 빵을 팔아요. 오늘도 일곱 시부터 문을 열어요.</p><a class="go" href="/menu">메뉴 보기</a></main>'
  const run = async (html) => (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[375]
  const good = await run(page('body{background:#fff8ec;color:#2a1b10;font-size:1.1rem}.go{display:inline-block;padding:14px 20px;background:#2a1b10;color:#fff8ec}', fine))
  assert.deepEqual(good.reasons.filter((code) => ['LOW_CONTRAST', 'BODY_TEXT_SMALL', 'HORIZONTAL_OVERFLOW', 'TAP_TARGET_TOO_SMALL'].includes(code)), [])
  const bad = await run(page('body{background:#fff8ec;color:#d9c9b4;font-size:.8rem}.go{font-size:12px;line-height:14px}h1{margin-left:900px}', fine))
  for (const code of ['LOW_CONTRAST', 'BODY_TEXT_SMALL', 'HORIZONTAL_OVERFLOW', 'TAP_TARGET_TOO_SMALL']) assert.ok(bad.reasons.includes(code), code)
  const overlay = '<main><h1>하루 제과점</h1><div class="wrap"><a class="go" href="/menu">메뉴 보기</a><svg class="art" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#c33"/></svg></div></main>'
  const css = 'body{background:#fff8ec;color:#2a1b10;font-size:1.1rem}.wrap{position:relative;height:160px}.go{display:inline-block;padding:14px 20px;background:#2a1b10;color:#fff8ec}.art{position:absolute;left:0;top:0;width:200px;height:100px}'
  assert.ok((await run(page(css, overlay))).reasons.includes('CONTROL_COVERED'))
  assert.ok(!(await run(page(css + '.art{pointer-events:none}', overlay))).reasons.includes('CONTROL_COVERED'))
  // Fields are held inside their box by the page floor (max-width 100%), so a wide button shows the clip check.
  const clip = '<main><h1>하루 제과점</h1><div class="card"><button type="button" class="wide">보내기</button></div></main>'
  assert.ok((await run(page(css + '.card{overflow:hidden;width:200px}.wide{width:320px}', clip))).reasons.includes('CONTROL_CLIPPED'))
  assert.ok(!(await run(page(css + '.card{overflow:hidden;width:200px}.wide{width:100%}', clip))).reasons.includes('CONTROL_CLIPPED'))
  const stacked = '<main><h1 class="a">하루 제과점 이야기</h1><p class="b">매일 아침 직접 굽는 빵을 팝니다.</p></main>'
  assert.ok((await run(page(css + '.a{position:relative;height:30px}.b{position:relative;top:-30px}', stacked))).reasons.includes('TEXT_OVERLAP'))
  assert.ok(!(await run(page(css, stacked))).reasons.includes('TEXT_OVERLAP'))
})

test('claims check works both ways: invented promises and figures are caught, ordinary copy and re-written facts are not', async () => {
  const { auditDesignClaims } = await import('../src/design/claims.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const owner = { facts: { hours: '매일 07:00 – 20:30', phone: '02-3446-8821', price: '소금빵 3,800원', note: '카드 결제 가능' }, name: '하루 제과점' }
  const audit = (html) => auditDesignClaims(parseDesignHtml(html).tree, owner).map(({ code, text }) => code.replace('DESIGN_', '') + ':' + text)
  // Caught: things the owner never said.
  assert.deepEqual(audit('<p>오후 6시 30분 이후 당일 무료 배송, 환불 보장</p>').sort(),
    ['FIGURE_NOT_IN_BRIEF:6시', 'PROMISE_NOT_IN_BRIEF:무료', 'PROMISE_NOT_IN_BRIEF:배송', 'PROMISE_NOT_IN_BRIEF:환불', 'PROMISE_NOT_IN_BRIEF:보장', 'PROMISE_NOT_IN_BRIEF:당일'].sort())
  assert.deepEqual(audit('<p>소금빵 4,500원 · 20% 할인 · 1위</p>').filter((item) => item.startsWith('FIGURE')), ['FIGURE_NOT_IN_BRIEF:4,500원', 'FIGURE_NOT_IN_BRIEF:20%'])
  assert.ok(audit('<p>Free delivery and a money-back guarantee</p>').length >= 3)
  // Not blocked: plain description, the owner's own numbers in another form, decoration, the owner's stated payment.
  assert.deepEqual(audit('<h1>매일 아침 직접 굽는 빵</h1><p>따뜻한 빵과 커피, 동네 사람들이 오래 찾는 가게예요.</p><p>문의는 아래 양식으로 보내 주세요.</p>'), [])
  assert.deepEqual(audit('<p>오후 8시 30분까지 열어요. 소금빵은 3,800원, 카드 결제 가능해요.</p><span>01</span><span>02</span>'), [])
  assert.deepEqual(audit('<p>A warm neighbourhood bakery. Come by any morning.</p>'), [])
})

test('open-now piece: placed by the agent, written and driven by sitebrew; it stays out when hours are not plain', async () => {
  const { openNowConfig } = await import('../src/design/pieces.mjs')
  assert.equal(openNowConfig({ hours: '매일 07:00 – 20:00' }, 'ko').timeZone, 'Asia/Seoul')
  const week = openNowConfig({ hours: '평일 09:00 – 18:00, 토요일 09:00 – 13:00, 일요일 휴무' }, 'ko').week
  assert.deepEqual([week[1], week[5], week[6], week[0]], [[540, 1080], [540, 1080], [540, 780], null])
  assert.deepEqual(openNowConfig({ hours: 'Tue – Sat 10:00 – 18:00' }, 'ko').week.map((range) => range ? range[0] : null), [null, null, 600, 600, 600, 600, 600])
  const german = openNowConfig({ hours: 'Mo–Fr 9–18 Uhr, Sa 10–14 Uhr', timezone: 'Europe/Berlin' }, 'de')
  assert.deepEqual([german.week[1], german.week[5], german.week[6], german.week[0]], [[540, 1080], [540, 1080], [600, 840], null])
  assert.match(german.text.open, /Jetzt geöffnet/)
  assert.deepEqual(openNowConfig({ hours: 'Mon – Fri 9am – 5:30pm', timezone: 'Europe/London' }, 'en').week[1], [540, 1050])
  for (const hours of ['평일 09:00 – 18:00, 점심 13:00 – 14:00', '평일 09:00 – 18:00, 토 09:00 – 13:00, 토 10:00 – 12:00', '예약제 09:00 – 18:00', 'Mon 22:00 – 02:00']) assert.equal(openNowConfig({ hours }, 'ko'), null, hours)
  assert.equal(openNowConfig({ hours: 'Daily 09:00 – 17:00' }, 'en'), null)
  assert.equal(openNowConfig({ hours: 'Daily 09:00 – 17:00', timezone: 'Europe/London' }, 'en').timeZone, 'Europe/London')
  const place = (hours) => {
    const ir = composeSiteIRFromBrief(brief('<main><p data-sb-piece="open-now"></p><span onclick="x" data-sb-piece="nope"></span></main>'))
    ir.verifiedFacts.hours = hours
    return renderPreviewHtml(ir, { candidateId: 'a' })
  }
  const shown = place('매일 07:00 – 20:00')
  assert.match(shown, /<p data-sb-piece="open-now"[^>]*data-sb-open-config="[^"]*"[^>]*>매일 07:00 – 20:00<\/p>/)
  assert.doesNotMatch(shown, /nope/)
  const lunch = place('평일 09:00 – 18:00, 점심 13:00 – 14:00')
  assert.match(lunch, /<p data-sb-piece="open-now">평일 09:00 – 18:00, 점심 13:00 – 14:00<\/p>/, 'unreadable hours show the owner\'s own text')
  assert.doesNotMatch(lunch, /<p data-sb-piece="open-now"[^>]*(?:data-sb-open-config|role="status")/, 'and claim no open or closed state')
})

test('through the tools: compose with designs, edit one page with a design patch, compile; the revise answer carries a fresh quality report', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const page = (cls, word) => `<main class="${cls}"><h1>{{sections.hero.props.headline}}</h1><p>${word} {{facts.hours}}</p></main>`
    const input = brief(page('x', 'one'))
    const candidates = { a: { design: { pages: { '/': page('moon', 'night') }, css: '.moon{background:#101030;color:#fff}', fonts: ['Gowun Batang'] } },
      b: { design: { pages: { '/': '<main><section><h1>{{sections.hero.props.headline}}</h1></section><aside>{{facts.hours}}</aside></main>' }, css: 'aside{background:#fff4d6;color:#222}', fonts: ['Black Han Sans'] } },
      c: { design: { pages: { '/': page('pop', 'hello') + '<form data-sb-form="contact"><input name="email" aria-label="email"><button type="submit">send</button></form>' }, css: '.pop{background:#7be0c3;color:#12332b;font-size:1.2rem}', fonts: ['Do Hyeon'] } } }
    const composed = await callTool('sitebrew_compose_candidates', { projectId, brief: {}, contentCore: { ...input.contentCore, candidates } }, registry, noBrowser)
    assert.equal(composed.ok, true, JSON.stringify(composed).slice(0, 400))
    assert.ok(Object.values(composed.data.ir.candidates).every(({ design }) => design))
    const edited = await callTool('sitebrew_revise', { projectId, expectedRevision: 1, mode: 'L1', payload: { selectedCandidate: 'a', design: { a: { pages: { '/': page('moon', 'late night') } } } } }, registry, noBrowser)
    assert.equal(edited.ok, true, JSON.stringify(edited).slice(0, 400))
    assert.match(edited.data.ir.candidates.a.design.pages['/'], /late night/)
    assert.ok(edited.data.qaReport, 'revise with a design patch answers with a quality report')
    const compiled = await callTool('sitebrew_compile', { projectId, expectedRevision: 2, outputMode: 'static' }, registry, noBrowser)
    assert.equal(compiled.ok, true, JSON.stringify(compiled).slice(0, 400))
    assert.deepEqual([compiled.data.outputDir, compiled.data.builtCandidate], [root, 'a'])
    assert.deepEqual([composed.data.inputReport.forms.status, composed.data.inputReport.forms.candidates], ['mail-app', ['c']])
  })
})

test('a font the page names must be loadable and listed, or the page would quietly fall back to a system font', () => {
  const ir = composeSiteIRFromBrief(brief('<main><h1>x</h1></main>', 'h1{font-family:"Gowun Batang",serif}p{font-family:"Nonexistent Sans",sans-serif}'))
  ir.candidates.a.design.fonts = ['Gowun Batang', 'Made Up Font']
  const found = gate({ ...ir, selectedCandidate: 'a' }).blockers.filter(({ code }) => code.startsWith('DESIGN_FONT')).map(({ code, font }) => code + ':' + font)
  assert.deepEqual(found.sort(), ['DESIGN_FONT_UNKNOWN:Made Up Font', 'DESIGN_FONT_UNKNOWN:Nonexistent Sans'])
  ir.candidates.a.design.fonts = ['Gowun Batang']
  ir.candidates.a.design.css = 'h1{font-family:"Gowun Batang",serif}p{font-family:Pretendard,system-ui}'
  assert.deepEqual(gate({ ...ir, selectedCandidate: 'a' }).blockers.filter(({ code }) => code.startsWith('DESIGN_FONT')).map(({ code, font }) => code + ':' + font), ['DESIGN_FONT_NOT_LISTED:Pretendard'])
  ir.candidates.a.design.css = 'h1{font-family:"Gowun Batang",serif}p{font-family:system-ui}'
  assert.deepEqual(gate({ ...ir, selectedCandidate: 'a' }).blockers.filter(({ code }) => code.startsWith('DESIGN_FONT')), [])
})

test('the agent guide lists every catalog font and every design blocker it can return', async () => {
  const { readFileSync, existsSync } = await import('node:fs')
  const { catalogFamilies } = await import('../src/core/tokens.mjs')
  const doc = new URL('../../../docs/guides/agent-design.md', import.meta.url)
  if (!existsSync(doc)) return
  const text = readFileSync(doc, 'utf8')
  for (const { family } of catalogFamilies()) assert.ok(text.includes(family), family)
  const sources = ['index', 'html', 'css', 'home', 'form-consent', 'limit-shown', 'emergency', 'business-info-check'].map((name) => readFileSync(new URL('../src/design/' + name + '.mjs', import.meta.url), 'utf8')).join('\n')
  for (const code of new Set(sources.match(/DESIGN_[A-Z_]+/g))) {
    if (!['DESIGN_', 'DESIGN_ROUTE', 'DESIGN_SHAPE', 'DESIGN_TOO_LARGE', 'DESIGN_STRAY_BRACKET'].includes(code)) assert.ok(text.includes(code), code)
  }
})

test('dry run saves nothing and lists what a design can bind to', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId, projectRoot } = registry.registerProject({ projectDir: root })
    const result = await callTool('sitebrew_compose_candidates', { projectId, dryRun: true, brief: { name: 'Tidepool', hours: 'Daily 09:00 – 17:00', menu: [{ name: 'Tea', price: '4' }] }, contentCore: {} }, registry)
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 300))
    assert.equal(result.data.bindable.facts.hours, 'Daily 09:00 – 17:00')
    assert.ok(Object.keys(result.data.bindable.sections).some((id) => result.data.bindable.sections[id].props.items))
    assert.doesNotThrow(() => registry.readProject(projectRoot, 0))
  })
})

test('lessons from fresh agents: Korean aria labels, ".5" numbers, spaced phone numbers, placeholder paths, dry-run design checks', async () => {
  const { parseDesignHtml, bindDesignTree } = await import('../src/design/html.mjs')
  const { issues, tree } = parseDesignHtml('<svg viewBox="0 0 10 10" role="img" aria-label="영수증 그림, 세무 안내"><rect width="4" height="4" opacity=".55"/></svg>')
  assert.deepEqual(issues, [])
  assert.equal(tree[0].attributes['aria-label'], '영수증 그림, 세무 안내')
  assert.match(parseDesignHtml('<svg viewBox="0 0 1 1"><rect opacity="x"/></svg>').issues.map((item) => item.detail).join(), /expected/)
  const bound = bindDesignTree(parseDesignHtml('<a href="tel:{{facts.phone}}">call</a>').tree, { facts: { phone: '+1 555 0134' } })
  assert.equal(bound.tree[0].attributes.href, 'tel:+15550134')
  assert.deepEqual(bound.unsafe, [])
  const ir = composeSiteIRFromBrief(brief('<main><h1>x</h1></main>'))
  ir.verifiedFacts.email = 'hello@shop.example.com'
  const blocker = gate({ ...ir, selectedCandidate: 'a' })
  const found = blocker.blockers.find(({ code }) => code === 'TRUTH_PLACEHOLDER_TEXT')
  assert.deepEqual(found.found.map(({ path }) => path), ['facts.email'])
  assert.equal(blocker.allowPreview, true)
  assert.equal(blocker.allowExternalPublish, false)
})

test('added text review: sentences the owner never said block publishing until the owner accepts them; facts the owner gave must be shown', async () => {
  const { addedSentences } = await import('../src/design/claims.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const owner = { bio: '대표 세무사 한 명과 직원 두 명이 일하는 작은 사무소입니다. 어려운 세법 용어는 쉬운 말로 바꿔서 설명합니다.', faq: [{ a: 'Walk-ins are welcome for punctures. Tune-ups are booked by phone.' }] }
  const list = (html) => addedSentences(parseDesignHtml(html).tree, owner)
  assert.deepEqual(list('<p>대표 세무사 한 명과 직원 두 명이 일하는 작은 사무소입니다.</p><p>Walk-ins are welcome for punctures.</p><h2>이런 일을 맡습니다</h2>'), [])
  assert.ok(list('<p>아이가 아플 때 먼저 전화 주세요. 접수 전에 꼭 확인합니다.</p>').includes('아이가 아플 때 먼저 전화 주세요.'))
  assert.equal(list('<p>We always call you back within the hour with a written quote.</p>').length, 1)
  // The owner's own words in a new order are still a new rule: "call first" is not "call to confirm".
  const clinic = { faq: [{ a: '아이가 아플 때 부모님이 궁금해하는 것을 설명합니다. 영유아 검진과 예방접종은 전화로 먼저 확인해 주세요.' }] }
  assert.deepEqual(addedSentences(parseDesignHtml('<h1>아이가 아플 때 먼저 전화 주세요</h1><p>영유아 검진과 예방접종은 전화로 먼저 확인해 주세요.</p>').tree, clinic), ['아이가 아플 때 먼저 전화 주세요'])
  const ir = composeSiteIRFromBrief(brief('<main><p>{{facts.hours}} {{facts.phone}}</p><p>우리 빵은 하루 안에 모두 팔아요 정말로 그래요.</p></main>'))
  const added = (value) => gate({ ...value, selectedCandidate: 'a' }).blockers.filter(({ code }) => code === 'DESIGN_ADDED_TEXT_UNREVIEWED')
  assert.equal(added(ir).length, 1)
  // The owner reads the list and accepts it: the blocker goes; a new sentence asks again.
  const { l1Patch } = await import('../src/core/l1.mjs')
  assert.throws(() => l1Patch(ir, { design: { a: { review: { action: 'accept-all' } } } }), /ownerQuote/)
  const accepted = l1Patch(ir, { design: { a: { review: { action: 'accept-all', ownerQuote: '네 그 문장들 괜찮아요' } } } })
  assert.equal(accepted.candidates.a.design.review.log[0].by, 'chat')
  assert.equal(added(accepted).length, 0)
  const changed = l1Patch(accepted, { design: { a: { pages: { '/': '<main><p>{{facts.hours}} {{facts.phone}}</p><p>우리 빵은 하루 안에 모두 팔아요 정말로 그래요.</p><p>전화로 먼저 말씀해 주셔야 접수가 됩니다 꼭 지켜 주세요.</p></main>' } } } })
  assert.deepEqual(added(changed).flatMap(({ sentences }) => sentences), ['전화로 먼저 말씀해 주셔야 접수가 됩니다 꼭 지켜 주세요.'])
  // A design cannot arrive already accepted.
  assert.equal(l1Patch(ir, { design: { a: { reviewedText: ['x'] } } }).candidates.a.design.reviewedText, undefined)
  // A phone or email the owner gave must be on the site.
  const hidden = composeSiteIRFromBrief(brief('<main><h1>x</h1></main>'))
  hidden.verifiedFacts.email = 'hi@shop.test'
  assert.deepEqual(gate({ ...hidden, selectedCandidate: 'a' }).blockers.filter(({ code }) => code === 'DESIGN_FACT_NOT_SHOWN').map(({ fact }) => fact).sort(), ['email', 'hours', 'phone'])
})

test('common HTML entities become their characters and unknown ones stay as written', async () => {
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  assert.deepEqual(parseDesignHtml('<p>A &middot; B &amp; C &#8212; D &hellip; &bogus;</p>').tree[0].children, ['A · B & C — D … &bogus;'])
})

test('a design sent without its design wrapper is refused, not silently dropped', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const input = brief('<main><h1>x</h1></main>')
    input.contentCore.candidates = { a: { css: 'h1{color:red}', pages: { '/': '<main><h1>x</h1></main>' } } }
    const result = await callTool('sitebrew_compose_candidates', { projectId, brief: {}, contentCore: input.contentCore }, registry)
    assert.equal(result.ok, false)
    assert.match(JSON.stringify(result), /inside a \\"design\\" object|design/)
  })
})

test('Studio describes a designed candidate by its concept and shows the sentences the owner has not accepted', async () => {
  const { describeCandidateDesign } = await import('../src/studio/control.mjs')
  const { resolveCandidate } = await import('../src/core/ir.mjs')
  const ir = composeSiteIRFromBrief(brief('<main><h1>아이가 아플 때 먼저 전화 주세요</h1><p>{{facts.hours}}</p></main>'))
  ir.candidates.a.design.concept = '동네 간판'
  const card = describeCandidateDesign(resolveCandidate(ir, 'a'))
  assert.deepEqual([card.designed, card.recipeName], [true, '동네 간판'])
  assert.deepEqual(card.addedText.map(({ text }) => text), ['아이가 아플 때 먼저 전화 주세요'])
})

test('the owner settles each proposal: accept, edit or remove; a removal leaves no empty box and the owner\'s own text is never a proposal', async () => {
  const { l1Patch } = await import('../src/core/l1.mjs')
  const { resolveCandidate } = await import('../src/core/ir.mjs')
  const { prepareDesign, addedTextOf } = await import('../src/design/index.mjs')
  const html = '<main><h1>{{brand.name}}</h1><section class="promise"><h2>먼저 전화로 접수해 주세요 꼭 지켜 주세요.</h2></section><ul><li>전 직원이 항상 친절하게 안내합니다 약속드려요.</li></ul><p>{{facts.hours}}</p></main>'
  const ir = composeSiteIRFromBrief(brief(html))
  const pending = () => addedTextOf(resolveCandidate(ir2, 'a')).flatMap(({ sentences }) => sentences)
  let ir2 = ir
  assert.equal(pending().length, 2)
  const first = pending()[0]
  ir2 = l1Patch(ir2, { design: { a: { review: { action: 'remove', sentence: first, ownerQuote: '그 문장은 빼 주세요' } } } })
  const tree = prepareDesign(resolveCandidate(ir2, 'a'), '/').tree
  assert.equal(JSON.stringify(tree).includes('promise'), false, 'the emptied section is gone')
  const second = pending()[0]
  ir2 = l1Patch(ir2, { design: { a: { review: { action: 'edit', sentence: second, text: '직원이 안내해 드립니다.', ownerQuote: '이렇게 고쳐 주세요' } } } })
  assert.equal(pending().length, 0, 'the owner\'s own wording is not a proposal')
  assert.match(JSON.stringify(prepareDesign(resolveCandidate(ir2, 'a'), '/').tree), /직원이 안내해 드립니다/)
  assert.throws(() => l1Patch(ir2, { design: { a: { review: { action: 'accept', sentence: '없는 문장입니다 정말로 없어요.', ownerQuote: '네 맞아요' } } } }), /waiting/)
  // The review view marks what is still waiting.
  const marked = prepareDesign(resolveCandidate(ir, 'a'), '/', { markProposals: true }).tree
  assert.match(JSON.stringify(marked), /sbd-proposal/)
})

test('Studio: the owner settles a sentence with a button; the preview marks waiting text; the page loses it', async () => {
  const { startStudioServer } = await import('../src/studio/server.mjs')
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const page = (extra) => `<main><h1>{{brand.name}}</h1><p>{{facts.hours}}</p>${extra}</main>`
    const candidates = {
      a: { design: { pages: { '/': page('<section class="p"><p>먼저 전화로 접수해 주셔야 합니다 꼭 지켜 주세요.</p></section>') }, css: '.p{color:#333}', fonts: ['Gowun Batang'] } },
      b: { design: { pages: { '/': page('<aside>{{facts.phone}}</aside>') }, css: 'aside{color:#222;background:#fee}', fonts: ['Black Han Sans'] } },
      c: { design: { pages: { '/': page('<div>{{facts.phone}}</div>') }, css: 'div{color:#112;background:#cfe}', fonts: ['Do Hyeon'] } },
    }
    const composed = await callTool('sitebrew_compose_candidates', { projectId, brief: {}, contentCore: { ...brief('x').contentCore, candidates } }, registry, noBrowser)
    assert.equal(composed.ok, true, JSON.stringify(composed).slice(0, 300))
    const studio = await startStudioServer({ projectId, registry })
    try {
      const auth = { 'X-Sitebrew-Token': studio.sessionToken }
      const launch = await fetch(studio.launchUrl); await launch.arrayBuffer()
      const cookie = launch.headers.get('set-cookie').split(';')[0]
      const headers = { ...auth, Cookie: cookie, 'Content-Type': 'application/json', 'X-Sitebrew-Nonce': studio.csrfNonce, Origin: studio.controlOrigin }
      const clean = await (await fetch(studio.previewOrigin + '/preview/a/')).text()
      assert.doesNotMatch(clean, /<mark class="sbd-proposal"/, 'the owner first sees the finished-looking page')
      const html = await (await fetch(studio.previewOrigin + '/preview/a/?marks=1')).text()
      assert.match(html, /<mark class="sbd-proposal"/)
      const sentence = '먼저 전화로 접수해 주셔야 합니다 꼭 지켜 주세요.'
      const res = await fetch(studio.controlOrigin + '/api/design/review', { method: 'POST', headers,
        body: JSON.stringify({ expectedRevision: 1, candidateId: 'a', review: { action: 'remove', sentence } }) })
      assert.equal(res.status, 200, await res.clone().text())
      const after = await (await fetch(studio.previewOrigin + '/preview/a/?marks=1')).text()
      assert.doesNotMatch(after, /<mark class="sbd-proposal"|먼저 전화로 접수/)
      assert.doesNotMatch(after, /class="p"/)
    } finally {
      await studio.close()
    }
  })
})

test('browser: a narrow text-only desktop page with no name or visual is flagged; a page that uses the width, names itself and draws something is not', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const page = (css, body) => renderPreviewHtml(composeSiteIRFromBrief(brief(body, css)), { candidateId: 'a' })
  const run = async (html) => (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[1440]
  const base = 'body{background:#fff8ec;color:#2a1b10;font-size:1.1rem;font-family:serif}'
  const narrow = await run(page(base + 'main{width:620px;margin:0 auto}', '<main><h1>우리 가게 이야기</h1><p>매일 아침 직접 굽는 빵을 팝니다 오늘도 열었어요.</p></main>'))
  for (const code of ['DESKTOP_EMPTY_SIDES', 'BRAND_NOT_IN_HEADER']) assert.ok(narrow.reasons.includes(code), code)
  const wide = await run(page(base + 'header,section{max-width:1200px;margin:0 auto;padding:16px}section{display:flex;gap:24px;align-items:center}svg{width:260px;height:200px;flex:none}section>div{flex:1}',
    '<header><strong>하루 제과점</strong></header><main><section><div><h1>매일 아침 직접 굽는 빵</h1><p>오늘도 새벽부터 반죽을 시작했어요 천천히 둘러보세요.</p></div><svg viewBox="0 0 10 10" role="img" aria-label="빵"><circle cx="5" cy="5" r="4" fill="#c0762b"/></svg></section></main>'))
  assert.deepEqual(wide.reasons.filter((code) => ['DESKTOP_EMPTY_SIDES', 'BRAND_NOT_IN_HEADER', 'NO_NAV'].includes(code)), [])
  assert.ok(wide.reasons.includes('THIN_PAGE'), 'about a hundred characters on the home page is a thin draft')
})

test('dry run suggests pages from the owner\'s own lists, and Studio forms say they send nothing from the preview', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const result = await callTool('sitebrew_compose_candidates', { projectId, dryRun: true, brief: { name: 'Tidepool Tea', phone: '020 5550 0100', address: '1 Quay St', hours: 'Daily 09:00 – 17:00', menu: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], faq: [{ q: '1?', a: 'a' }] }, contentCore: {} }, registry)
    assert.deepEqual(result.data.bindable.suggestedPages.map(({ route }) => route), ['/menu', '/visit'])
  })
  const ir = composeSiteIRFromBrief(brief('<main><form data-sb-form="contact"><input name="a" aria-label="a"><button type="submit">x</button></form></main>'))
  assert.match(renderPreviewHtml(ir, { candidateId: 'a', pinNonce: 'n', controlOrigin: 'http://127.0.0.1:1', enablePinScript: true }), /"preview":true/)
  assert.match(renderPreviewHtml(ir, { candidateId: 'a' }), /"preview":false/)
})

test('proposals are sorted by risk and the plain rest is settled in one action', async () => {
  const { l1Patch } = await import('../src/core/l1.mjs')
  const { resolveCandidate } = await import('../src/core/ir.mjs')
  const { addedTextOf } = await import('../src/design/index.mjs')
  const html = '<main><h1>{{brand.name}}</h1><p>{{facts.hours}}</p><p>우리는 천천히 구운 빵을 가까운 이웃과 나누는 작은 가게입니다.</p><p>접수는 반드시 전화로 먼저 하셔야 합니다 부탁드려요.</p><p>이곳에서 2시간 동안 머무르며 쉬어 가셔도 좋습니다 편하게 오세요.</p></main>'
  const ir = composeSiteIRFromBrief(brief(html))
  const [first] = addedTextOf(resolveCandidate(ir, 'a'))
  assert.equal(first.high.length, 2, 'the rule and the figure come first')
  assert.equal(first.low.length, 1)
  assert.deepEqual(first.sentences.slice(0, 2), first.high)
  const next = l1Patch(ir, { design: { a: { review: { action: 'accept-low', ownerQuote: '평범한 문장은 괜찮아요' } } } })
  const [left] = addedTextOf(resolveCandidate(next, 'a'))
  assert.deepEqual(left.high, first.high)
  assert.equal(left.low.length, 0)
})

test('proposals waiting for the owner are a normal end of drafting: success reply, no blocking reason, listed for the owner; publishing still waits', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const page = (extra) => `<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p>${extra}</main>`
    const candidates = {
      a: { design: { pages: { '/': page('<p>접수는 반드시 전화로 먼저 하셔야 합니다 부탁드려요.</p>') }, css: 'p{color:#222}', fonts: ['Gowun Batang'] } },
      b: { design: { pages: { '/': page('<aside>x</aside>') }, css: 'aside{color:#222;background:#fee}', fonts: ['Black Han Sans'] } },
      c: { design: { pages: { '/': page('<div>y</div>') }, css: 'div{color:#112;background:#cfe}', fonts: ['Do Hyeon'] } },
    }
    const composed = await callTool('sitebrew_compose_candidates', { projectId, brief: {}, runBrowserSmoke: false, contentCore: { ...brief('x').contentCore, candidates } }, registry)
    assert.equal(composed.ok, true)
    assert.equal(composed.nextAction, 'confirm_with_owner')
    assert.match(composed.summary, /to confirm with the owner/)
    assert.equal(composed.blockers.some(({ code }) => code === 'DESIGN_ADDED_TEXT_UNREVIEWED'), false)
    assert.equal(composed.data.awaitingOwner[0].high.length, 1)
    assert.equal(composed.data.qaReport.blockingReasons.some(({ code }) => code === 'DESIGN_ADDED_TEXT_UNREVIEWED'), false)
    assert.equal(composed.data.qaReport.awaitingOwner.length, 1)
    const compiled = await callTool('sitebrew_compile', { projectId, expectedRevision: 1, outputMode: 'static', acceptDefaultCandidate: true }, registry)
    assert.equal(compiled.blockers.some(({ code }) => code === 'DESIGN_ADDED_TEXT_UNREVIEWED'), true, 'publishing still waits')
  })
})

test('adopt: an ordinary website is taken in: styles scoped, fonts mapped, owner values bound, form swapped, script and bad parts reported', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const site = (accent) => `<!doctype html><html><head><title>x</title>
      <link href="https://fonts.googleapis.com/css2?family=Gowun+Batang&family=Mystery+Font&display=swap" rel="stylesheet">
      <link rel="stylesheet" href="https://cdn.example.net/x.css">
      <style>body{font-family:'Gowun Batang',serif;background:${accent};color:#111}.hero{padding:40px}</style></head>
      <body><header><b>Tidepool Tea</b></header><main class="hero"><h1 style="font-size:3rem;margin:0">Tea by the sea</h1>
      <p>Open Daily 09:00 – 17:00 at 1 Quay St. Call <a href="tel:020 5550 0100" onclick="x()">020 5550 0100</a></p>
      <form action="/send"><input type="email" name="e" aria-label="email"><textarea name="m" aria-label="message"></textarea><button>Send</button></form></main>
      <script>const h = new Date().getHours(); document.title = h</script></body></html>`
    const candidates = Object.fromEntries(['a', 'b', 'c'].map((id, at) => [id, { adopt: { concept: 'adopted ' + id,
      pages: { '/': site(['#fff8ec', '#e8f4f1', '#f3e9ff'][at]).replace('Tea by the sea', 'Tea by the sea ' + 'x'.repeat(at)) } } }]))
    const result = await callTool('sitebrew_compose_candidates', { projectId, runBrowserSmoke: false,
      brief: { name: 'Tidepool Tea', phone: '020 5550 0100', address: '1 Quay St', hours: 'Daily 09:00 – 17:00', language: 'en' }, contentCore: { candidates } }, registry)
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 400))
    const report = result.data.adoptionReport.a
    assert.deepEqual(report.bound.map(({ fact }) => fact).sort(), ['address', 'brand name', 'hours', 'phone'])
    assert.equal(report.swapped[0].kind, 'form')
    assert.deepEqual(report.moved[0].count, 1)
    const kinds = report.notTakenIn.map(({ kind, item }) => kind + ':' + item.slice(0, 18)).join('|')
    assert.match(kinds, /script:/)
    assert.match(kinds, /stylesheet:https:\/\/cdn\.exam/)
    assert.match(kinds, /font:Mystery Font/)
    const design = result.data.ir.candidates.a.design
    assert.deepEqual(design.fonts, ['Gowun Batang'])
    assert.match(design.pages['/'], /\{\{facts\.hours\}\}/)
    assert.match(design.pages['/'], /tel:\{\{facts\.phone\}\}/)
    assert.match(design.pages['/'], /data-sb-form="contact"/)
    assert.doesNotMatch(design.pages['/'], /onclick|<script|style=/)
  })
})

test('a main-colour request reaches every candidate through shared custom properties', async () => {
  const { l1Patch } = await import('../src/core/l1.mjs')
  const ir = composeSiteIRFromBrief(brief('<main><h1>x</h1></main>', 'body{--accent:#c33}h1{color:var(--accent)}'))
  ir.candidates.b = { design: { pages: { '/': '<main><h1>y</h1></main>' }, css: 'body{--accent:#339}' } }
  const next = l1Patch(ir, { design: { all: { vars: { '--accent': '#2a7a4b' } } } })
  assert.match(next.candidates.a.design.css, /body\{--accent:#2a7a4b\}$/)
  assert.match(next.candidates.b.design.css, /body\{--accent:#2a7a4b\}$/)
  assert.throws(() => l1Patch(ir, { design: { all: { vars: { color: 'red' } } } }), /Invalid custom property/)
})

test('adopt: an inline style keeps beating the page rules (important), except where Sitebrew keeps its own floor', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { design } = adoptSite({ pages: { '/': '<style>.info .v{white-space:nowrap}</style><a class="v" style="font-size:1.1rem;white-space:normal;background:url(&quot;data:image/svg+xml;utf8,&lt;svg/&gt;&quot;)">x</a><p style="animation-duration:3s;min-height:4px;outline:0;color:red !important">y</p>' } })
  assert.match(design.css, /\.sbx-1\{font-size:1\.1rem !important;white-space:normal !important;background:[^}]*!important\}/)
  assert.match(design.css, /\.sbx-2\{animation-duration:3s;min-height:4px;outline:0;color:red !important\}/, 'motion, minimum sizes and the focus ring stay under the floors')
})

test('adopt: every route becomes a page, inline-style classes do not collide across pages', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { design } = adoptSite({ pages: { '/': '<p style="color:red">a</p>', '/menu': '<p style="color:blue">b</p>' } })
  assert.match(design.pages['/'], /sbx-1/)
  assert.match(design.pages['/menu'], /sbx-2/)
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const page = (title) => `<html><head><title>${title}</title></head><body><header>Tidepool Tea <a href="/menu">Menu</a></header><main><h1>${title}</h1><p>Open Daily 09:00 – 17:00</p></main></body></html>`
    const adopt = () => ({ adopt: { pages: { '/': page('Home'), '/menu': page('Menu') } } })
    const result = await callTool('sitebrew_compose_candidates', { projectId, runBrowserSmoke: false,
      brief: { name: 'Tidepool Tea', hours: 'Daily 09:00 – 17:00', language: 'en' }, contentCore: { candidates: { a: adopt(), b: adopt(), c: adopt() } } }, registry)
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 300))
    assert.deepEqual(result.data.ir.pages.map(({ route }) => route), ['/', '/menu'])
    assert.equal(result.data.ir.pages[1].title, 'Menu')
  })
})

test('lessons from the order experiment: no false figure on "3 Making", plain "free" is fine, apostrophes and empty data values pass, form classes are kept', async () => {
  const { auditDesignClaims } = await import('../src/design/claims.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const found = (html) => auditDesignClaims(parseDesignHtml(html).tree, { name: 'x' }).map(({ text }) => text)
  assert.deepEqual(found('<p>3 Making a bowl. Come when you are free.</p>'), [])
  assert.ok(['20 min', 'free delivery'].every((item) => found('<p>Free delivery on every order. 20 min walk.</p>').includes(item)))
  const { issues, tree } = parseDesignHtml('<svg viewBox="0 0 10 10" role="img" aria-label="Potter\'s wheel" data-x=""><text font-family="Georgia, serif" x="1" y="2">a</text></svg>')
  assert.deepEqual(issues, [])
  assert.equal(tree[0].attributes['aria-label'], "Potter's wheel")
  assert.match(adoptSite({ pages: { '/': '<form class="contact" id="f" action="/x"><input type="email" name="e"><button>go</button></form>' } }).design.pages['/'], /<form data-sb-form="contact" class="contact" id="f">/)
})

test('browser: text squeezed into a sliver and text touching the screen edge are caught on a phone', async (t) => {
  const { runBrowserSmoke } = await import('../src/qa/smoke.mjs')
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chromePath = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  const page = (css, body) => renderPreviewHtml(composeSiteIRFromBrief(brief(body, css)), { candidateId: 'a' })
  const run = async (html) => (await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: [html], 768: [html], 375: [html] } })).viewports[375]
  const base = 'body{background:#fff8ec;color:#2a1b10;font-size:1.1rem}'
  const bad = '<main><h1>하루 제과점</h1><div class="row"><p class="sliver">매일 아침 직접 굽는 빵을 팝니다 오늘도 문을 열었어요 편하게 오세요</p></div><p class="flush">가장자리에 붙은 글</p></main>'
  const broken = await run(page(base + '.sliver{width:44px}.flush{margin:0;padding:0}main{padding:0}', bad))
  for (const code of ['TEXT_CRUSHED', 'TEXT_AT_EDGE']) assert.ok(broken.reasons.includes(code), code)
  const fine = await run(page(base + 'main{padding:0 20px}', '<main><h1>하루 제과점</h1><p>매일 아침 직접 굽는 빵을 팝니다 오늘도 문을 열었어요 편하게 오세요</p></main>'))
  assert.ok(!fine.reasons.includes('TEXT_CRUSHED') && !fine.reasons.includes('TEXT_AT_EDGE'))
})

test('built-in pieces: hours by day, tabs and a priced list are written by sitebrew from the owner\'s own record; a misplaced piece is a blocker, not silent', async () => {
  const { resolveCandidate } = await import('../src/core/ir.mjs')
  const { designBlockers } = await import('../src/design/index.mjs')
  const { pieceAvailability } = await import('../src/design/pieces.mjs')
  const ir = composeSiteIRFromBrief(pieceBrief(pieceHtml))
  const view = resolveCandidate(ir, 'a')
  assert.deepEqual(designBlockers(view).filter(({ code }) => code === 'DESIGN_PIECE_INVALID'), [])
  const html = renderPreviewHtml(ir, { candidateId: 'a' })
  assert.equal((html.match(/<li data-day="/g) ?? []).length, 7)
  assert.match(html, /<li data-day="1"><span>Monday<\/span> <span>09:00 – 17:00<\/span><\/li>/)
  assert.match(html, /role="tablist" hidden/)
  assert.match(html, /role="tab"[^>]*aria-selected="true"/)
  assert.match(html, /<li><span>Salt bread<\/span><span>3,800원<\/span><\/li>/)
  assert.match(html, /data-sb-order-config=/)
  assert.deepEqual(Object.keys(pieceAvailability(view)).sort(), ['business-info', 'channels', 'checklist', 'hours-week', 'map-links', 'menu', 'open-now', 'order-total', 'tabs'])
  // Placed wrongly: no hours, no headings in the tabs, a section with no prices.
  const bad = composeSiteIRFromBrief(pieceBrief('<main><h1>x</h1><ul data-sb-piece="hours-week"></ul><div data-sb-piece="tabs"><p>one</p><p>two</p></div><div data-sb-piece="order-total" data-sb-from="hero"></div></main>', { hours: '' }))
  const problems = designBlockers(resolveCandidate(bad, 'a')).filter(({ code }) => code === 'DESIGN_PIECE_INVALID').map(({ piece }) => piece).sort()
  assert.deepEqual(problems, ['order-total', 'tabs'])
  // A piece on a host it does not fit is refused by the parser.
  assert.ok(parseDesignHtml('<p data-sb-piece="tabs"></p>').issues.length)
})

test('svg: patterns, masks, symbols, clean filters are allowed; a filter cannot load a file; numbers in a hidden drawing are decoration but prices, times and years are not', async () => {
  const { auditDesignClaims, addedSentences } = await import('../src/design/claims.mjs')
  const good = parseDesignHtml('<svg viewBox="0 0 20 20" aria-hidden="true"><defs><filter id="f" x="-10%" width="120%"><feGaussianBlur in="SourceGraphic" stdDeviation="2" result="b"/><feColorMatrix type="saturate" values="0.5"/><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2"/><feFlood flood-color="#fc0" flood-opacity="0.4"/></filter><pattern id="p" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="currentColor"/></pattern><mask id="m"><rect width="20" height="20" fill="#fff"/></mask><symbol id="s" viewBox="0 0 4 4"><rect width="4" height="4"/></symbol></defs><use href="#s" x="2" y="2" width="4" height="4"/><rect width="20" height="20" fill="url(#p)" filter="url(#f)" mask="url(#m)"/></svg>')
  assert.deepEqual(good.issues, [])
  const evil = parseDesignHtml('<svg viewBox="0 0 2 2"><filter id="f"><feImage href="https://x.y/z.png"/></filter><use href="https://x.y/a.svg#b"/><use xlink:href="#a"/></svg>')
  assert.ok(evil.issues.some(({ code, detail }) => code === 'DESIGN_TAG_BLOCKED' && /feImage/i.test(detail)))
  assert.ok(evil.issues.filter(({ code }) => code.startsWith('DESIGN_ATTR')).length >= 2)
  const owner = { name: 'x' }
  const found = (html) => auditDesignClaims(parseDesignHtml(html).tree, owner).map(({ text }) => text)
  assert.deepEqual(found('<svg aria-hidden="true" viewBox="0 0 9 9"><text x="1" y="2">100</text><text x="1" y="5">250</text></svg>'), [])
  assert.deepEqual(found('<svg aria-hidden="true" viewBox="0 0 9 9"><text x="1" y="2">5,000원</text><text x="1" y="5">EST. 2012</text><text x="1" y="7">08:00</text></svg>').sort(), ['08:00', '2012', '5,000원'])
  assert.deepEqual(found('<p>100</p>'), ['100'], 'visible text outside a hidden drawing is still audited')
  assert.deepEqual(addedSentences(parseDesignHtml('<svg role="img" aria-label="Hand drawn illustration of a potter at her wheel in the studio" viewBox="0 0 9 9"><path d="M0 0"/></svg>').tree, owner), [])
})

test('svg: a link around a drawn shape keeps its shapes and follows the same link rules as a page link', () => {
  const kept = parseDesignHtml('<svg viewBox="0 0 10 10" role="img" aria-label="Map"><a href="#poa" class="shape"><title>Practice area</title><circle cx="5" cy="5" r="3"/></a></svg>')
  assert.deepEqual(kept.issues, [])
  const link = kept.tree[0].children[0]
  assert.equal(link.tag, 'a')
  assert.ok(link.children.some((child) => child.tag === 'circle'), 'the shape inside the link survives')
  const bad = parseDesignHtml('<svg viewBox="0 0 10 10"><a href="javascript:x" onclick="x"><rect width="2" height="2"/></a></svg>')
  assert.ok(bad.issues.some(({ code }) => code === 'DESIGN_ATTR_REJECTED'), 'a script address is refused')
  assert.ok(bad.issues.some(({ code }) => code === 'DESIGN_ATTR_BLOCKED'), 'an event handler is blocked')
})

test('svg: namespace attributes of a standalone .svg file are dropped, other values and xlink:href are still refused', () => {
  const ok = parseDesignHtml('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>')
  assert.deepEqual(ok.issues, [])
  assert.deepEqual(Object.keys(ok.tree[0].attributes), ['viewBox'])
  const bad = parseDesignHtml('<svg xmlns="http://evil.example/svg" xmlns:xlink="http://evil.example/x"><use xlink:href="#a"/></svg>')
  assert.equal(bad.issues.filter(({ code }) => code === 'DESIGN_ATTR_REJECTED').length, 2)
  assert.ok(bad.issues.some(({ code, detail }) => code === 'DESIGN_ATTR_BLOCKED' && /xlink:href/.test(detail)))
})

test('adopt: a page <title> with bindings is filled from the record and never keeps braces', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const page = (title) => `<html><head><title>${title}</title></head><body><main><h1>x</h1></main></body></html>`
  const { titles } = adoptSite({ pages: { '/visit': page('오시는 길 · {{brand.name}}'), '/menu': page('Menu | {{facts.phone}}'), '/x': page('Hours · {{facts.nothing}}') },
    facts: { phone: '02-555-0142' }, brandName: '달빛 베이커리' })
  assert.equal(titles['/visit'], '오시는 길 · 달빛 베이커리')
  assert.equal(titles['/menu'], 'Menu | 02-555-0142')
  assert.equal(titles['/x'], 'Hours')
})

test('compiled site: a piece host is left alone by React hydration, so what the page script sets up survives', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { readFile } = await import('node:fs/promises')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const { contentCore } = pieceBrief(pieceHtml + '<a href="tel:{{facts.phone}}">call</a>')
    const page = { design: { pages: { '/': pieceHtml.replace('</main>', '<a href="tel:{{facts.phone}}">call</a></main>') }, css: 'p{color:#222}', fonts: ['Gowun Batang'] } }
    const composed = await callTool('sitebrew_compose_candidates', { projectId, brief: {}, runBrowserSmoke: false,
      contentCore: { ...contentCore, candidates: { a: page, b: { design: { ...page.design, css: 'p{color:#123}', fonts: ['Do Hyeon'] } }, c: { design: { ...page.design, css: 'p{color:#321}', fonts: ['Black Han Sans'] } } } } }, registry, noBrowser)
    const compiled = await callTool('sitebrew_compile', { projectId, expectedRevision: composed.data.revision, outputMode: 'static', acceptDefaultCandidate: true }, registry, noBrowser)
    const renderer = await readFile(compiled.data.outputDir + '/components/sitebrew/SiteRenderer.tsx', 'utf8')
    assert.match(renderer, /'data-sb-piece' in node\.attributes/)
    assert.match(renderer, /suppressHydrationWarning: true, dangerouslySetInnerHTML/)
    assert.match(await readFile(compiled.data.outputDir + '/components/sitebrew/node-html.mjs', 'utf8'), /export function nodeHtml/)
  })
})

test('removing proposals: a sentence with a bound name is removed too, no orphan heading or empty box stays, a removed page title falls back to the business name, and the compiled site never carries the text', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { readFile } = await import('node:fs/promises')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const html = '<main><h1>우리는 천천히 구운 빵을 이웃과 나누는 작은 가게입니다 편하게 오세요.</h1><p>{{facts.hours}} {{facts.phone}}</p>' +
      '<section><h2>예약 방법</h2><p>접수는 반드시 전화로 먼저 하셔야 합니다 부탁드려요.</p></section>' +
      '<ul><li><h3>어른</h3><p>{{brand.name}}은 이웃과 함께 오래 자라온 작은 빵집이라서 누구나 편하게 들를 수 있어요.</p></li></ul></main>'
    const page = (tint) => ({ design: { pages: { '/': html }, css: `body{background:${tint}}`, fonts: ['Gowun Batang'] } })
    const composed = await callTool('sitebrew_compose_candidates', { projectId, brief: {}, runBrowserSmoke: false,
      contentCore: { ...brief('x').contentCore, candidates: { a: page('#fee'), b: page('#efe'), c: page('#eef') } } }, registry, noBrowser)
    assert.ok(composed.data.awaitingOwner.length >= 3, 'every candidate waits')
    let revision = composed.data.revision
    for (const id of ['a', 'b', 'c']) {
      const result = await callTool('sitebrew_revise', { projectId, mode: 'L1', expectedRevision: revision,
        payload: { design: { [id]: { review: { action: 'remove-all', ownerQuote: '확인 안 된 문장은 모두 빼 주세요' } } } } }, registry, noBrowser)
      assert.equal(result.ok, true, JSON.stringify(result.blockers))
      revision = result.data.revision
    }
    const css = await callTool('sitebrew_revise', { projectId, mode: 'L1', expectedRevision: revision, payload: { design: { a: { css: 'body{background:#fff}' } } } }, registry, noBrowser)
    assert.equal(css.data.awaitingOwner, undefined, 'nothing is left waiting')
    assert.equal(css.data.qaReport.awaitingOwner, undefined)
    const compiled = await callTool('sitebrew_compile', { projectId, expectedRevision: css.data.revision, outputMode: 'static', acceptDefaultCandidate: true }, registry, noBrowser)
    const model = await readFile(compiled.data.outputDir + '/lib/site-model.json', 'utf8')
    for (const gone of ['천천히 구운 빵', '예약 방법', '반드시 전화로', '오래 자라온', '어른']) assert.doesNotMatch(model, new RegExp(gone), gone + ' was removed')
    assert.match(model, /하루 제과점/, 'the page title falls back to the business name')
  })
})

test('one source for what waits: after a css-only revise the top-level list matches the qa report', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const page = (rule, tint) => ({ design: { pages: { '/': `<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p><p>${rule}</p></main>` }, css: `body{background:${tint}}`, fonts: ['Gowun Batang'] } })
    const composed = await callTool('sitebrew_compose_candidates', { projectId, brief: {}, runBrowserSmoke: false, contentCore: { ...brief('x').contentCore, candidates: {
      a: page('접수는 반드시 전화로 먼저 하셔야 합니다 부탁드려요.', '#fee'), b: page('예약은 항상 미리 전화로 해 주셔야 합니다 부탁드려요.', '#efe'), c: page('방문 전에 꼭 연락을 먼저 주셔야 합니다 부탁드려요.', '#eef') } } }, registry, noBrowser)
    const revised = await callTool('sitebrew_revise', { projectId, mode: 'L1', expectedRevision: composed.data.revision, payload: { design: { a: { css: 'body{background:#ffd}' } } } }, registry, noBrowser)
    const names = (list) => list.map(({ candidateId, route, sentences }) => candidateId + route + sentences.join('|')).sort()
    assert.equal(revised.data.awaitingOwner.length, 3)
    assert.deepEqual(names(revised.data.awaitingOwner), names(revised.data.qaReport.awaitingOwner))
  })
})

test('hours are read only when the text says one thing: a closed day stays closed, anything else shows the owner\'s text with no state', async () => {
  const { openNowPlan } = await import('../src/design/pieces.mjs')
  const week = (text, locale = 'ko', timezone) => { const plan = openNowPlan({ hours: text, ...(timezone ? { timezone } : {}) }, locale); return plan.config ? plan.config.week.map((range) => range ? range.join('-') : 'x').join(' ') : 'NO ' + plan.reason }
  const tueSun = '0-0'.replace('0-0', '420-1140')
  // Sunday first (0), Monday is 1.
  assert.equal(week('화–일 07:00 – 19:00 / 월요일 휴무'), [tueSun, 'x', tueSun, tueSun, tueSun, tueSun, tueSun].join(' '), 'the reported case')
  for (const text of ['화–일 07:00 – 19:00, 월 휴무', '매주 월요일 휴무, 화~일 07:00 - 19:00', '매일 07:00 – 19:00, 월요일 휴무', '매일 07:00 – 19:00\n월요일 휴무']) {
    assert.equal(week(text).split(' ')[1], 'x', text + ': Monday is closed')
    assert.equal(week(text).split(' ').filter((day) => day === 'x').length, 1, text)
  }
  assert.equal(week('Daily 9am-5pm, closed Mondays', 'en', 'Europe/London').split(' ')[1], 'x')
  assert.equal(week('월~금 09:00-18:00 · 토 10:00-14:00 · 일 휴무').split(' ')[0], 'x')
  // A bracket that only names the closed day, and "정기휴무", are written this way on real shop signs.
  for (const text of ['화~일 07:00-19:00 (월요일 휴무)', '화~일 07:00-19:00, 월 정기휴무']) {
    assert.equal(week(text), [tueSun, 'x', tueSun, tueSun, tueSun, tueSun, tueSun].join(' '), text)
  }
  // Not certain: the piece must not guess.
  for (const text of ['월 09:00-18:00, 월 휴무', '평일 09:00-18:00, 공휴일 10:00-14:00', '월–금 09:00–12:00 13:00–18:00', '평일 09:00-18:00 점심 12:00-13:00', '24시간 영업', '월 09:00-18:00 휴무']) {
    assert.match(week(text), /^NO /, text)
  }
  // Korean clock words and particles as owners write them.
  for (const text of ['매일 오전 7시부터 오후 7시까지, 매주 월요일은 쉬어요', '매일 오전 7시 – 오후 7시 / 월요일 휴무', '화~일 07:00부터 19:00까지, 월요일은 쉬어요']) {
    assert.equal(week(text), [tueSun, 'x', tueSun, tueSun, tueSun, tueSun, tueSun].join(' '), text)
  }
  assert.equal(week('매일 7시 – 19시'), Array(7).fill('420-1140').join(' '), '19시 says 24-hour, so 7시 to 19시 is read')
  assert.equal(week('월요일–토요일 8시–18시, 일요일 휴무'), ['x', ...Array(6).fill('480-1080')].join(' '))
  // "화요일부터 일요일까지" (day span with 부터/까지), a closing note in brackets, and the closed day after a comma.
  assert.equal(week('화요일부터 일요일까지 오전 10시부터 오후 7시까지, 월요일 휴무'), ['600-1140', 'x', ...Array(5).fill('600-1140')].join(' '))
  assert.equal(week('화요일부터 일요일까지 10:00–19:00 (월요일 휴무)'), ['600-1140', 'x', ...Array(5).fill('600-1140')].join(' '))
  // Days and times written as two comma-separated parts, in either order.
  assert.equal(week('Monday to Friday, 9 am to 5 pm', 'en', 'America/New_York'), ['x', ...Array(5).fill('540-1020'), 'x'].join(' '))
  assert.equal(week('9 am to 5 pm, Monday to Friday', 'en', 'America/New_York'), ['x', ...Array(5).fill('540-1020'), 'x'].join(' '))
  assert.match(week('매일 7시 – 7시'), /^NO /, 'two bare hours that could be either clock are not read')
  assert.equal(week('Daily 9am-5pm except public holidays', 'en', 'Europe/London'), Array(7).fill('540-1020').join(' '), 'the week is read; the holiday words are kept as a note')
  assert.equal(openNowPlan({ hours: 'Daily 9am-5pm except public holidays', timezone: 'Europe/London' }, 'en').config.holiday, 'except public holidays')
  assert.equal(openNowPlan({ hours: 'Mon–Fri 9am–5pm, closed public holidays', timezone: 'Europe/London' }, 'en').config.holiday, 'closed public holidays')
  assert.match(week('Closed on Sundays and public holidays', 'en', 'Europe/London'), /^NO /)
})

test('design folder: ordinary files in design/a|b|c are read as the candidates, one folder at a time, with the linked stylesheet and drawings taken in', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const write = (id, tint) => {
      const dir = join(root, 'design', id)
      mkdirSync(join(dir, 'visit'), { recursive: true })
      writeFileSync(join(dir, 'style.css'), `body{background:${tint};color:#222;font-family:'Gowun Batang',serif}main{padding:0 20px}`)
      writeFileSync(join(dir, 'loaf.svg'), '<?xml version="1.0"?><svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#c60"/></svg>')
      writeFileSync(join(dir, 'concept.txt'), 'Concept ' + id)
      const head = '<!doctype html><html><head><title>하루</title><link rel="stylesheet" href="style.css"></head><body>'
      writeFileSync(join(dir, 'index.html'), head + '<main><h1>하루 제과점</h1><img src="loaf.svg" alt="빵 그림"><p>매일 07:00 – 20:00 02-3446-8821</p><a href="/visit">오시는 길</a></main></body></html>')
      writeFileSync(join(dir, 'visit', 'index.html'), head + '<main><h1>오시는 길</h1><p>02-3446-8821</p></main></body></html>')
    }
    write('a', '#fee')
    const base = brief('x').contentCore
    const only = await callTool('sitebrew_compose_candidates', { projectId, dryRun: true, brief: {}, designFolder: 'design', contentCore: { ...base, candidates: undefined, pages: undefined } }, registry, noBrowser)
    assert.equal(only.ok, true, JSON.stringify(only).slice(0, 400))
    assert.deepEqual(only.data.designFolder.found.a.pages.sort(), ['/', '/visit'])
    assert.ok(only.data.designBlockers.a, 'candidate a is checked on its own')
    assert.equal(Object.keys(only.data.designBlockers).join(), 'a')
    write('b', '#efe'); write('c', '#eef')
    const composed = await callTool('sitebrew_compose_candidates', { projectId, brief: {}, designFolder: 'design', contentCore: { ...base, candidates: undefined, pages: undefined } }, registry, noBrowser)
    assert.equal(composed.ok, true, JSON.stringify(composed).slice(0, 400))
    const design = composed.data.ir.candidates.a.design
    assert.match(design.css, /Gowun Batang/, 'the linked stylesheet is part of the design')
    assert.match(design.pages['/'], /<svg role="img" aria-label="빵 그림"/, 'a local drawing is inlined with its label')
    assert.match(design.pages['/'], /\{\{facts\.hours\}\}|\{\{facts\.phone\}\}/, 'owner values became bindings')
    assert.equal(composed.data.ir.candidates.a.design.concept, 'Concept a')
    // Editing the files and asking again replaces the pages; a new page becomes a page of the site.
    writeFileSync(join(root, 'design', 'a', 'style.css'), "body{background:#ffd;color:#222;font-family:'Gowun Batang',serif}")
    writeFileSync(join(root, 'design', 'a', 'visit', 'index.html'), '<!doctype html><html><head><title>오시는 길</title></head><body><main><h1>오시는 길</h1><p>02-3446-8821</p></main></body></html>')
    mkdirSync(join(root, 'design', 'a', 'about'), { recursive: true })
    writeFileSync(join(root, 'design', 'a', 'about', 'index.html'), '<!doctype html><html><head><title>소개</title></head><body><main><h1>소개</h1><p>02-3446-8821</p></main></body></html>')
    const revised = await callTool('sitebrew_revise', { projectId, mode: 'L1', expectedRevision: composed.data.revision, payload: { designFolder: 'design' } }, registry, noBrowser)
    assert.equal(revised.ok, true, JSON.stringify(revised).slice(0, 400))
    assert.match(revised.data.ir.candidates.a.design.css, /#ffd/)
    assert.equal(revised.data.ir.pages.find(({ route }) => route === '/visit').title, '오시는 길', 'the page title follows the <title> in the files')
    assert.ok(revised.data.ir.candidates.a.design.pages['/about'])
    assert.ok(revised.data.ir.pages.some(({ route }) => route === '/about'))
    for (const bad of ['../outside', '/etc', 'nothing-here']) {
      await assert.rejects(callTool('sitebrew_compose_candidates', { projectId, dryRun: true, brief: {}, contentCore: base, designFolder: bad }, registry, noBrowser).then((r) => { if (!r.ok) throw new Error(r.blockers?.[0]?.code ?? 'failed') }))
    }
  })
})

test('adopt lists every family of a font-family list; the owner reads a waiting sentence with their values filled in; the summary counts real decisions', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const adopted = adoptSite({ pages: { '/': '<style>body{font-family:"Gowun Batang","Noto Serif KR",ui-serif,serif}</style><main><h1>x</h1></main>' } })
  assert.deepEqual(adopted.design.fonts.sort(), ['Gowun Batang', 'Noto Serif KR'])
  assert.equal(adopted.report.notTakenIn.filter(({ kind }) => kind === 'font').length, 0)
  const { callTool } = await import('../src/cli/facade.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    const html = '<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p><p>{{brand.name}}은 이웃과 함께 오래 자라온 작은 빵집이라서 누구나 편하게 들를 수 있어요.</p><p>접수는 반드시 전화로 먼저 하셔야 합니다 부탁드려요.</p></main>'
    const page = (tint) => ({ design: { pages: { '/': html }, css: `body{background:${tint}}`, fonts: ['Gowun Batang'] } })
    const composed = await callTool('sitebrew_compose_candidates', { projectId, brief: {}, runBrowserSmoke: false, contentCore: { ...brief('x').contentCore, candidates: { a: page('#fee'), b: page('#efe'), c: page('#eef') } } }, registry, noBrowser)
    const [first] = composed.data.awaitingOwner
    const plain = first.low.find((sentence) => /오래 자라온/.test(sentence))
    assert.ok(plain && !plain.includes('하루 제과점'), 'the key has no value in it')
    assert.match(first.shown[plain], /^하루 제과점은 이웃과/, 'the owner reads the name')
    assert.deepEqual(composed.data.ownerDecisions.a, { importantSentences: 1, importantKinds: ['rule'], plainDescriptionInOneAction: 1, decisions: 2 })
  })
})

test('adopt: a form that collects something (an order form with no email or message box) becomes the built-in form; a search box or a bare button does not', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const adopted = (form) => adoptSite({ pages: { '/': form } }).design.pages['/']
  assert.match(adopted('<form class="order" id="o" action="/x"><input name="name"><input type="tel" name="phone"><input type="date" name="day"><button>주문</button></form>'), /<form data-sb-form="contact" class="order" id="o">/)
  assert.doesNotMatch(adopted('<form><input type="search" name="q"><button>찾기</button></form>'), /data-sb-form/)
  assert.doesNotMatch(adopted('<form><button>닫기</button></form>'), /data-sb-form/)
})

test('order list: a row that says "from" or "extra" is shown but not counted; the brief can carry a time zone', async () => {
  const { orderTotal } = await import('../src/design/pieces/order-total.mjs')
  const { normalizeBrief } = await import('../src/core/brief.mjs')
  const view = { sections: { menu: { props: { items: [{ title: 'A', meta: '$4.50' }, { title: 'B', meta: '$6.00' }, { title: 'C', meta: '$50 extra' }, { title: 'D', meta: 'from $9' }, { title: 'E', meta: '€5' }] } } } }
  const host = { tag: 'div', attributes: { 'data-sb-piece': 'order-total', 'data-sb-from': 'menu' }, children: [] }
  const built = orderTotal.build(host, view, 'en')
  const config = JSON.parse(built.attributes['data-sb-order-config'])
  assert.deepEqual(config.rows.map(({ cents }) => cents), [450, 600, null, null, null], 'a currency different from the common one is shown, not counted')
  assert.equal(built.children[0].children.length, 5, 'every row stays on the list as written')
  assert.ok(orderTotal.available({ sections: { menu: { props: { items: [{ title: 'A', meta: '$4.50' }, { title: 'B', meta: 'from $9' }] } } } }, host).reason.includes('at least two rows'))
  assert.equal(normalizeBrief({ brief: { businessName: 'x', timezone: 'America/Chicago' }, contentCore: {} }).brief.verifiedFacts.timezone, 'America/Chicago')
})

test('a time zone the pieces count in is shown to the owner to confirm, only when a piece uses it', () => {
  const page = '<p data-sb-piece="open-now"></p>'
  const ir = (html) => ({ verifiedFacts: { timezone: 'America/Chicago' }, candidates: { a: { design: { pages: { '/': html } } } } })
  assert.equal(timezoneAssumption(ir(page)).timezone, 'America/Chicago')
  assert.match(timezoneAssumption(ir(page)).note, /inferred/)
  assert.equal(timezoneAssumption(ir('<p>Hours</p>')), null, 'no piece, nothing to confirm')
  assert.equal(timezoneAssumption({ verifiedFacts: {}, candidates: { a: { design: { pages: { '/': page } } } } }), null, 'no zone, no note')
})

test('an owner\'s own limit said again is not a proposal; a real claim next to it, and a rule about calling first, still are', async () => {
  const { addedSentences, sentenceRisk } = await import('../src/design/claims.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const owner = { notes: 'Please do not promise refunds or specific savings. 환불이나 절세 금액은 약속하지 않아요.', bio: '반려동물 진료를 하는 작은 병원입니다.' }
  const list = (html) => addedSentences(parseDesignHtml(html).tree, owner)
  assert.deepEqual(list('<p>We do not promise refunds or specific savings on this page.</p><p>환불은 약속하지 않아요.</p>'), [])
  // The same words as a claim, or with another claim in the same sentence, are not the owner's limit.
  assert.equal(list('<p>We guarantee refunds on every order, never mind the fine print.</p>').length, 1)
  assert.equal(list('<p>We do not promise refunds, but we offer a free trial for everyone.</p>').length, 1)
  assert.equal(list('<p>환불을 약속해요 그리고 누구나 이용해요.</p>').length, 1)
  // A limit the owner never set is not restated by anyone else.
  assert.equal(addedSentences(parseDesignHtml('<p>We do not promise refunds or specific savings on this page.</p>').tree, { bio: 'A small advisory firm.' }).length, 1)
  // Plain description of a vet's work is not a promise: pets, "first" in a treatment, "truly necessary".
  const vet = '반려동물의 상태를 먼저 살펴보고 꼭 필요한 검사만 권해요.'
  assert.equal(sentenceRisk(vet), 'low')
  assert.equal(sentenceRisk('아이가 아플 때 먼저 전화 주세요.'), 'high')
})

test('hours with a holiday note still draw the week: the owner\'s holiday words sit beside it, "open now" stays out, holiday hours are not guessed', async () => {
  const { openNowPlan, openNowConfig, pieceAvailability } = await import('../src/design/pieces.mjs')
  const facts = { hours: '평일 09:00 – 18:00, 토 09:00 – 13:00, 일요일·공휴일 휴무' }
  const plan = openNowPlan(facts, 'ko')
  assert.deepEqual(plan.config.week.map((range) => range ? range.join('-') : 'x'), ['x', ...Array(5).fill('540-1080'), '540-780'])
  assert.equal(plan.config.holiday, '공휴일 휴무')
  assert.equal(openNowConfig(facts, 'ko'), null, '"open now" cannot know a holiday')
  assert.equal(pieceAvailability({ verifiedFacts: facts, locale: 'ko' })['open-now'].available, false)
  assert.equal(pieceAvailability({ verifiedFacts: facts, locale: 'ko' })['hours-week'].available, true)
  const html = renderPreviewHtml(composeSiteIRFromBrief({ ...brief('<main><h1>{{brand.name}}</h1><ul class="week" data-sb-piece="hours-week"></ul></main>'),
    contentCore: { ...brief('').contentCore, verifiedFacts: facts, candidates: { a: { design: { pages: { '/': '<main><h1>{{brand.name}}</h1><ul class="week" data-sb-piece="hours-week"></ul></main>' }, css: 'h1{color:red}' } } } } }), { candidateId: 'a' })
  assert.equal((html.match(/<li data-day="/g) ?? []).length, 7)
  assert.match(html, /<li data-sb-holiday="">공휴일 휴무<\/li>/)
  for (const [text, locale, zone] of [['Mon–Fri 9am–5pm, Sundays & public holidays closed', 'en', 'Europe/London'], ['평일 09:00–18:00 (공휴일 제외)', 'ko'], ['평일 09:00-18:00, 공휴일 휴무', 'ko']]) {
    const read = openNowPlan({ hours: text, ...(zone ? { timezone: zone } : {}) }, locale)
    assert.ok(read.config?.holiday, text)
  }
  assert.match(openNowPlan({ hours: '평일 09:00-18:00, 공휴일 10:00-14:00' }, 'ko').reason, /holidays have their own hours/)
})

test('home page checks: a way to get in touch, the form on the home page when the site has one, the owner\'s facts on the page itself', async () => {
  const { contactRouteIssues, homeFormIssues } = await import('../src/design/home.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const tree = (html) => parseDesignHtml(html).tree
  const codes = (list) => list.map(({ code }) => code)
  const facts = { phone: '02-3446-8821' }
  assert.deepEqual(contactRouteIssues(tree('<a href="tel:02-3446-8821">전화</a>'), { facts }), [])
  assert.deepEqual(contactRouteIssues(tree('<p>02-3446-8821</p>'), { facts }), [])
  assert.deepEqual(contactRouteIssues(tree('<a href="/visit">오시는 길</a>'), { facts, contactRoutes: ['/', '/visit'] }), [])
  assert.deepEqual(codes(contactRouteIssues(tree('<p>빵을 구워요</p><a href="/menu">메뉴</a>'), { facts, contactRoutes: ['/', '/visit'] })), ['DESIGN_HOME_NO_CONTACT'])
  assert.deepEqual(contactRouteIssues(tree('<p>빵을 구워요</p>'), { facts: {} }), [], 'nothing to reach the owner by, nothing to demand')
  const form = '<form data-sb-form="contact"><input name="email" type="email"><button>보내기</button></form>'
  assert.deepEqual(codes(homeFormIssues(tree('<p>안녕</p>'), [tree(form)])), ['DESIGN_HOME_NO_FORM'])
  assert.deepEqual(homeFormIssues(tree(form), [tree(form)]), [])
  assert.deepEqual(homeFormIssues(tree('<p>안녕</p>'), [tree('<p>소개</p>')]), [], 'no form anywhere, nothing to ask')
  // Through the gate: a home page that leaves out what the owner gave blocks publishing and says which.
  const ir = composeSiteIRFromBrief(brief('<main><h1>{{brand.name}}</h1><p>매일 굽는 빵</p></main>'))
  const blocker = gate({ ...ir, selectedCandidate: 'a' }).blockers.find(({ code }) => code === 'DESIGN_HOME_INCOMPLETE')
  assert.deepEqual(blocker.missing.sort(), ['hours', 'phone'])
})

test('the stylesheet may style the holiday row, the piece markers and the form marker, nothing else from data-sb', async () => {
  const { scopeDesignCss } = await import('../src/design/css.mjs')
  assert.deepEqual(scopeDesignCss('.week li[data-sb-holiday]{color:#444}', 'a').issues, [], 'the holiday row can be styled')
  assert.deepEqual(scopeDesignCss('[data-sb-piece="open-now"]{color:red}form[data-sb-form]{gap:1rem}', 'a').issues, [], 'the piece and form markers can be styled')
  assert.deepEqual(scopeDesignCss('[data-sb-menu]>summary{color:red}[data-sb-print]{x:1}[data-sb-checklist-bar]{x:1}', 'a').issues, [], 'the markers of the built-in pieces can be styled')
  assert.equal(scopeDesignCss('[data-sb-open-config]{color:red}', 'a').issues.length, 1, 'other data-sb selectors stay out')
})

test('hours the owner wrote with am/pm are shown with am/pm; 24-hour hours stay 24-hour', async () => {
  const { openNowPlan } = await import('../src/design/pieces.mjs')
  const { hoursWeek } = await import('../src/design/pieces/hours-week.mjs')
  const row = (hours, locale) => {
    const plan = openNowPlan({ hours, timezone: 'America/Chicago' }, locale)
    return JSON.stringify(hoursWeek.build({ tag: 'ul', attributes: {}, children: [] }, plan, locale).children[1])
  }
  assert.match(row('Mon–Fri 9am–5:30pm', 'en'), /9:00 am – 5:30 pm/)
  assert.match(row('Mon–Fri 09:00–17:30', 'en'), /09:00 – 17:30/)
  assert.match(openNowPlan({ hours: 'Mon–Fri 9am–5pm', timezone: 'America/Chicago' }, 'en').config.clock12 ? 'x' : '', /x/)
})

test('trust trades: a contact form needs a consent box and a note that sending it is not a booking', async () => {
  const { formConsentIssues } = await import('../src/design/form-consent.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const tree = (html) => parseDesignHtml(html).tree
  const codes = (list) => list.map(({ code }) => code)
  const bare = '<form data-sb-form="contact"><input name="email" type="email"><button>Send</button></form>'
  assert.deepEqual(codes(formConsentIssues(tree(bare), 'care')), ['DESIGN_FORM_NO_CONSENT', 'DESIGN_FORM_NO_NOTE'])
  const full = '<form data-sb-form="contact"><label>메일 <input name="email" type="email"></label><label><input type="checkbox" name="consent" required> 상담 답변에만 씁니다</label><button>보내기</button></form><p>보내도 예약이 확정되지는 않아요.</p>'
  assert.deepEqual(formConsentIssues(tree(full), 'care'), [])
  assert.deepEqual(formConsentIssues(tree('<form data-sb-form="contact"><input type="checkbox" name="c" required><button>Send</button></form><p>This is not a booking or an engagement.</p>'), 'professional'), [])
  assert.deepEqual(formConsentIssues(tree(bare), 'food'), [], 'a bakery form is left alone')
  assert.deepEqual(formConsentIssues(tree('<p>No form here.</p>'), 'care'), [], 'no form, nothing to ask')
  // Through the gate: a clinic site whose form lacks both blocks publishing and says which.
  const ir = composeSiteIRFromBrief(brief('<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p>' + bare + '</main>'))
  ir.trade = 'care'
  const found = gate({ ...ir, selectedCandidate: 'a' }).blockers.filter(({ code }) => code.startsWith('DESIGN_FORM_NO_'))
  assert.deepEqual(codes(found), ['DESIGN_FORM_NO_CONSENT', 'DESIGN_FORM_NO_NOTE'])
})

test('hours written as sentences and a.m./p.m. are read; a map link built from the address is encoded, not rejected', async () => {
  const { openNowPlan } = await import('../src/design/pieces.mjs')
  const { bindDesignTree, parseDesignHtml } = await import('../src/design/html.mjs')
  const week = (hours) => openNowPlan({ hours, timezone: 'America/Chicago' }, 'en').config?.week.map((range) => range ? range.join('-') : 'x').join(' ')
  const monThu = ['x', ...Array(4).fill('540-1020'), 'x', 'x'].join(' ')
  assert.equal(week('Mon–Thu 9am–5pm. Closed Friday to Sunday.'), monThu)
  assert.equal(week('Monday to Thursday, 9 a.m. to 5 p.m. Closed Friday to Sunday.'), monThu)
  assert.equal(week('Closed Friday to Sunday.'), undefined, 'closed days with no times at all say nothing to draw')
  assert.equal(week('Mon–Fri 9am–5pm. Open 24 hours on Sunday.'), undefined, 'a sentence the reader cannot read still stops it')
  const bound = (html) => bindDesignTree(parseDesignHtml(html).tree, { facts: { address: '12 Main St, Portland OR' } })
  const map = bound('<a href="https://www.google.com/maps/search/?api=1&query={{facts.address}}">Map</a>')
  assert.deepEqual(map.unsafe, [])
  assert.equal(map.tree[0].attributes.href, 'https://www.google.com/maps/search/?api=1&query=12%20Main%20St%2C%20Portland%20OR')
  assert.deepEqual(bound('<a href="/{{facts.address}}">x</a>').unsafe.length, 1, 'a value in a path is still refused')
})

test('advice about law, medicine or money is high risk; a form choice that is not the owner\'s is a proposal', async () => {
  const { addedSentences, sentenceRisk } = await import('../src/design/claims.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  assert.equal(sentenceRisk('A power of attorney lets someone you trust sign for you.'), 'high')
  assert.equal(sentenceRisk('위임장은 대신 서명할 사람을 정하는 문서예요.'), 'high')
  assert.equal(sentenceRisk('We are a small office near the station.'), 'low')
  const owner = { services: [{ title: 'Phone consultation' }, { title: 'Office visit' }], bio: 'A small planning office.' }
  const found = (html) => addedSentences(parseDesignHtml(html).tree, owner)
  assert.deepEqual(found('<select><option>Phone consultation</option><option>Office visit</option><option>Other</option></select>'), [], 'the owner\'s own choices and one-word labels pass')
  assert.deepEqual(found('<select><option>In your home</option></select>'), ['In your home'])
})

test('what the owner said the business will not do must be said on a page; an urgent-symptom page needs an emergency line', async () => {
  const { limitsNotShown } = await import('../src/design/limit-shown.mjs')
  const { emergencyIssues } = await import('../src/design/emergency.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const tree = (html) => parseDesignHtml(html).tree
  const owner = { notes: 'Please do not promise refunds or specific savings. We prepare returns for individuals and small businesses.' }
  assert.equal(limitsNotShown(owner, [tree('<p>We prepare returns.</p>')]).length, 1)
  assert.deepEqual(limitsNotShown(owner, [tree('<p>We do not promise refunds or specific savings.</p>')]), [])
  assert.deepEqual(limitsNotShown(owner, [tree('<h1>Home</h1>'), tree('<p>Please do not promise refunds or specific savings, ever.</p>')]), [], 'any page of the candidate counts')
  assert.deepEqual(limitsNotShown({ bio: 'Free parking behind the shop.' }, [tree('<p>Hello</p>')]), [], 'a claim the owner made is not a limit')
  assert.deepEqual(limitsNotShown({ notes: '환불이나 절세 금액은 약속하지 않아요.' }, [tree('<p>환불이나 절세 금액은 약속하지 않아요.</p>')]), [])
  assert.equal(limitsNotShown({ notes: '환불이나 절세 금액은 약속하지 않아요.' }, [tree('<p>세금 신고를 도와드려요.</p>')]).length, 1)
  assert.deepEqual(emergencyIssues(tree('<p>증상이 급하면 전화로 문의해 주세요.</p>'), 'care').map(({ code }) => code), ['DESIGN_CARE_NO_EMERGENCY_NOTE'])
  assert.deepEqual(emergencyIssues(tree('<p>증상이 급하면 전화로 문의해 주세요. 응급 상황이면 119에 전화하세요.</p>'), 'care'), [])
  assert.deepEqual(emergencyIssues(tree('<p>Urgent? Call 911 or go to the nearest emergency room.</p>'), 'care'), [])
  assert.deepEqual(emergencyIssues(tree('<p>Urgent orders by phone.</p>'), 'food'), [], 'other trades are left alone')
  assert.deepEqual(emergencyIssues(tree('<p>동물이 급하면 전화로 문의해 주세요. 응급 상황이면 가까운 동물 응급실로 가세요.</p>'), 'care'), [], 'an animal clinic names an animal emergency room')
  assert.match(emergencyIssues(tree('<p>동물이 급하면 전화 주세요.</p>'), 'care')[0].detail, /동물 응급실/, 'and is not told to call a human emergency number')
  const { auditDesignClaims } = await import('../src/design/claims.mjs')
  assert.deepEqual(auditDesignClaims(tree('<p>응급 상황이면 119에 전화하세요.</p>'), {}), [], 'an emergency number is not an invented figure')
  assert.equal(auditDesignClaims(tree('<p>상담은 120분 걸려요.</p>'), {}).length, 1, 'other figures still are')
})

test('a design names a picture by its asset id; the id keeps working after the file is imported and moved', async () => {
  const { designTree, designAssets } = await import('../src/design/index.mjs')
  const { resolveCandidate } = await import('../src/core/ir.mjs')
  const ir = composeSiteIRFromBrief(brief('<main><h1>{{brand.name}}</h1><img src="/media/hero-photo" alt="desk"><img src="/media/ghost" alt=""></main>'))
  ir.assets = { 'hero-photo': { id: 'hero-photo', path: 'sitebrew-media/abc123.jpg', source: 'stock-free', slotType: 'decorative', mediaType: 'image/jpeg' } }
  const view = resolveCandidate(ir, 'a')
  const srcs = designTree(view, view.design.pages['/'])[0].children.filter((node) => node.tag === 'img').map((node) => node.attributes.src)
  assert.deepEqual(srcs, ['/media/sitebrew-media/abc123.jpg', '/media/ghost'])
  assert.deepEqual(designAssets(view, '/').unknown, ['/media/ghost'])
  // The file name alone finds the asset too (agents write /media/<hash>.jpg without the folder).
  const bare = composeSiteIRFromBrief(brief('<main><img src="/media/abc123.jpg" alt=""></main>'))
  bare.assets = ir.assets
  const bareView = resolveCandidate(bare, 'a')
  assert.deepEqual(designAssets(bareView, '/').unknown, [])
  assert.equal(designTree(bareView, bareView.design.pages['/'])[0].children[0].attributes.src, '/media/sitebrew-media/abc123.jpg')
  const unknown = gate({ ...ir, selectedCandidate: 'a' }).blockers.find(({ code }) => code === 'DESIGN_IMAGE_UNKNOWN')
  assert.deepEqual(unknown.known, [{ id: 'hero-photo', src: '/media/sitebrew-media/abc123.jpg' }])
  assert.equal(designAssets(view, '/').used.length, 1)
})

test('media import accepts "stock-free" for a free-licensed stock photo and still refuses unknown sources', async () => {
  const { importMediaSlot } = await import('../src/media/router.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  await withTemp(async (root) => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64')
    writeFileSync(join(root, 'photo.png'), png)
    const ir = composeSiteIRFromBrief(brief('<main><h1>x</h1></main>'))
    ir.assets = { hero: { id: 'hero', kind: 'image', slotType: 'decorative', source: 'empty', alt: 'desk', sectionIds: [], assetIds: [] } }
    const done = importMediaSlot(ir, root, { slotId: 'hero', filePath: 'photo.png', source: 'stock-free' })
    assert.equal(done.nextIR.assets.hero.source, 'stock-free')
    assert.match(done.nextIR.assets.hero.path, /^sitebrew-media\/[0-9a-f]{64}\.png$/)
    assert.throws(() => importMediaSlot(ir, root, { slotId: 'hero', filePath: 'photo.png', source: 'pexels' }))
  })
})

test('draft pictures point photos at the real file, so they do not show as broken images', async () => {
  const { withFileMedia } = await import('../src/qa/shot-media.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  await withTemp(async (root) => {
    mkdirSync(join(root, 'sitebrew-media'))
    writeFileSync(join(root, 'sitebrew-media', 'a b.jpg'), 'x')
    const out = withFileMedia({ a: [{ route: '/', html: '<img src="/media/sitebrew-media/a%20b.jpg"><img src="/media/ghost.jpg"><a href="/menu">x</a>' }] }, [root, null])
    assert.match(out.a[0].html, /<img src="file:\/\/[^"]*sitebrew-media\/a%20b\.jpg">/)
    assert.match(out.a[0].html, /<img src="\/media\/ghost\.jpg">/, 'a missing file is left alone')
    assert.match(out.a[0].html, /<a href="\/menu">/, 'page links are left alone')
  })
})

test('the owner is told in one word why an important sentence waits', async () => {
  const { riskReason } = await import('../src/design/claims.mjs')
  assert.equal(riskReason('We open at 9 and close at 6.'), 'figure')
  assert.equal(riskReason('A power of attorney lets someone sign for you.'), 'advice')
  assert.equal(riskReason('Please call us first.'), 'rule')
  assert.equal(riskReason('We give a refund on request.'), 'promise')
  assert.equal(riskReason('We are a small shop near the station.'), 'plain')
  const ir = composeSiteIRFromBrief(brief('<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p><p>우리는 항상 같은 날 답변을 드려요 정말 그래요.</p></main>'))
  const blocker = gate({ ...ir, selectedCandidate: 'a' }).blockers.find(({ code }) => code === 'DESIGN_ADDED_TEXT_UNREVIEWED')
  assert.deepEqual(Object.values(blocker.why), ['rule'])
})

test('a denial is not a promise; a statement about what the visitor needs to do or bring is an important sentence', async () => {
  const { auditDesignClaims, sentenceRisk, riskReason } = await import('../src/design/claims.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const found = (html, owner = {}) => auditDesignClaims(parseDesignHtml(html).tree, owner).map(({ text }) => text)
  assert.deepEqual(found('<p>We do not guarantee any result.</p>'), [], 'a denial needs no guarantee in the owner\'s words')
  assert.deepEqual(found('<p>결과를 보장하지 않아요.</p>'), [])
  assert.deepEqual(found('<p>환불은 약속하지 않아요.</p>'), ['환불'], 'a refund policy needs the owner\'s word')
  assert.deepEqual(found('<p>We guarantee results.</p>'), ['guarantee'])
  assert.ok(['refund', 'free delivery'].every((word) => found('<p>Not only a refund but free delivery.</p>').includes(word)), '"not only" is not a denial')
  assert.equal(sentenceRisk('We do not guarantee any result.'), 'low')
  assert.equal(sentenceRisk('We do not give refunds.'), 'high')
  assert.equal(sentenceRisk('We guarantee a result.'), 'high')
  assert.equal(sentenceRisk('오시기 전에 준비하실 것은 따로 없어요.'), 'high')
  assert.equal(riskReason('Nothing to bring on your first visit.'), 'rule')
  assert.equal(sentenceRisk('No appointment is needed.'), 'high')
})

test('checklist piece: a checkbox per item, a counter and a print button written by sitebrew; items with controls of their own are refused', async () => {
  const { pieceProblems, pieceAvailability } = await import('../src/design/pieces.mjs')
  const { resolveCandidate } = await import('../src/core/ir.mjs')
  const list = '<ul class="todo" data-sb-piece="checklist"><li>신분증</li><li>이전 검사 결과</li><li>복용 중인 약 목록</li></ul>'
  const ir = composeSiteIRFromBrief(brief('<main><h1>{{brand.name}}</h1>' + list + '</main>'))
  const html = renderPreviewHtml(ir, { candidateId: 'a' })
  assert.equal((html.match(/<input type="checkbox"/g) ?? []).length, 3)
  assert.match(html, /<li data-sb-checklist-bar="" hidden><output aria-live="polite">0 \/ 3<\/output> <button type="button" data-sb-print="">인쇄하기<\/button><\/li>/)
  assert.equal(pieceAvailability(resolveCandidate(ir, 'a')).checklist.available, true)
  const bad = composeSiteIRFromBrief(brief('<main><ul data-sb-piece="checklist"><li><input type="checkbox"> 이미 있어요</li><li>둘</li></ul><ul data-sb-piece="checklist"><li>하나뿐이에요</li></ul></main>'))
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  assert.equal(pieceProblems(parseDesignHtml(bad.candidates.a.design.pages['/']).tree, resolveCandidate(bad, 'a')).length, 2)
})

test('only a denial of an assurance is harmless; a denial about price, privacy, parking or treatment stays an important sentence', async () => {
  const { sentenceRisk, auditDesignClaims, addedSentences } = await import('../src/design/claims.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  for (const harmless of ['We do not guarantee results.', '결과를 보장하지 않아요.', 'We cannot promise any result.', '절세 금액은 약속하지 않아요.']) assert.equal(sentenceRisk(harmless), 'low', harmless)
  for (const claim of ['We do not charge for the first visit.', 'No hidden fees.', 'We never share your data.', "It doesn't hurt.", 'There are no extra charges.',
    '첫 방문 비용은 받지 않아요.', '아프지 않아요.', '개인정보는 공유하지 않아요.', '추가 비용이 없어요.', '숨은 비용은 없어요.', 'We do not offer free parking.', 'No parking on site.', '주차는 되지 않아요.',
    'We do not give refunds.', 'No warranty on repairs.', '환불은 해 드리지 않아요.', '보증 기간은 없어요.', 'We cannot promise a refund.', '환불은 약속하지 않아요.']) {
    assert.equal(sentenceRisk(claim), 'high', claim)
  }
  // The audit still blocks a denial that is really a claim; only an assurance denial passes without the owner's word.
  const blocked = (html) => auditDesignClaims(parseDesignHtml(html).tree, {}).map(({ text }) => text)
  assert.deepEqual(blocked('<p>We do not guarantee any result.</p>'), [])
  assert.ok(blocked('<p>We do not offer free parking.</p>').includes('free parking'))
  assert.ok(blocked('<p>주차는 되지 않아요.</p>').includes('주차'))
  // and such a sentence is a proposal the owner must settle.
  assert.equal(addedSentences(parseDesignHtml('<p>첫 방문 비용은 받지 않아요 그래서 걱정 마세요.</p>').tree, { bio: '작은 병원입니다.' }).length, 1)
})

test('menu piece: the links fold behind one Menu button, written by sitebrew; fewer than three links is refused', async () => {
  const { pieceProblems } = await import('../src/design/pieces.mjs')
  const { resolveCandidate } = await import('../src/core/ir.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const nav = '<header><a href="/">하루</a><nav data-sb-piece="menu"><a href="/a">소개</a><a href="/b">메뉴</a><a href="/c">오시는 길</a></nav></header>'
  const ir = composeSiteIRFromBrief(brief('<main><h1>x</h1></main>'.replace('<main>', nav + '<main>')))
  const html = renderPreviewHtml(ir, { candidateId: 'a' })
  assert.match(html, /<nav data-sb-piece="menu"><details data-sb-menu=""><summary>메뉴<\/summary><div><a href="\/a">소개<\/a>/)
  const view = resolveCandidate(ir, 'a')
  assert.deepEqual(pieceProblems(parseDesignHtml(view.design.pages['/']).tree, view), [])
  const few = parseDesignHtml('<nav data-sb-piece="menu"><a href="/a">a</a><a href="/b">b</a></nav>').tree
  assert.equal(pieceProblems(few, view).length, 1)
})

test('a day the hours never mention is closed, unless another fact of the owner names that day; then it is unknown', async () => {
  const { openNowPlan } = await import('../src/design/pieces.mjs')
  const { hoursWeek } = await import('../src/design/pieces/hours-week.mjs')
  const rows = (facts) => {
    const plan = openNowPlan({ hours: 'Mon–Fri 9am–5pm', timezone: 'America/Chicago', ...facts }, 'en')
    return { plan, saturday: JSON.stringify(hoursWeek.build({ tag: 'ul', attributes: {}, children: [] }, plan, 'en').children[5]) }
  }
  assert.match(rows({}).saturday, /Closed/)
  assert.equal(rows({}).plan.config.unlisted, undefined)
  const booked = rows({ notes: 'Saturday inspections are by booking only.' })
  assert.match(booked.saturday, /—/)
  assert.doesNotMatch(booked.saturday, /Closed/)
  assert.deepEqual(booked.plan.config.unlisted, [6])
  const ko = openNowPlan({ hours: '평일 09:00 – 18:00', timezone: 'Asia/Seoul', notes: '토요일은 예약제로 운영해요.' }, 'ko')
  assert.deepEqual(ko.config.unlisted, [6])
})

test('how the owner works is an important sentence; text about how the site is built is a blocker', async () => {
  const { sentenceRisk, riskReason } = await import('../src/design/claims.mjs')
  for (const claim of ['We look at the roof up close.', '우리는 지붕을 꼼꼼히 살펴봐요.', 'Our team checks every house.', '어린 아이들이 함께 배워요.']) {
    assert.equal(sentenceRisk(claim), 'high', claim)
    assert.equal(riskReason(claim), 'practice', claim)
  }
  assert.equal(sentenceRisk('We are a small office near the station.'), 'low')
  const ir = composeSiteIRFromBrief(brief('<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p><p>This site has no server, so the form opens your mail app.</p></main>'))
  assert.ok(gate({ ...ir, selectedCandidate: 'a' }).blockers.some(({ code }) => code === 'DESIGN_TECH_TEXT'))
  const fine = composeSiteIRFromBrief(brief('<main><h1>{{brand.name}}</h1><p>{{facts.hours}} {{facts.phone}}</p><p>Pressing send opens your mail app.</p></main>'))
  assert.ok(!gate({ ...fine, selectedCandidate: 'a' }).blockers.some(({ code }) => code === 'DESIGN_TECH_TEXT'))
})

test('design folder: a drawing taken in keeps the img\'s class and size, and a stylesheet written for img still sizes it', async () => {
  const { readDesignFolder } = await import('../src/design/folder.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  await withTemp(async (root) => {
    const dir = join(root, 'design', 'a')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'style.css'), '.row img{width:72px;height:auto}\n.big>img.hero,img{max-width:100%}.imgbox{x:1}')
    writeFileSync(join(dir, 'tag.svg'), '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>')
    writeFileSync(join(dir, 'concept.txt'), 'c')
    writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><ul class="row"><li><img class="tag" src="tag.svg" alt="HVAC"></li></ul></body></html>')
    const html = readDesignFolder(root, 'design').candidates.a.adopt.pages['/']
    assert.match(html, /<svg role="img" aria-label="HVAC" class="tag" viewBox/)
    assert.match(html, /\.row :is\(img,svg\)\{width:72px/)
    assert.match(html, /\.big>:is\(img,svg\)\.hero,:is\(img,svg\)\{max-width:100%\}\.imgbox\{x:1\}/, 'only the element name changes, not class names that contain img')
  })
})

test('claims about who the staff are (trained, qualified, vetted) wait for the owner, and block unless the owner said them', async () => {
  const { sentenceRisk, auditDesignClaims } = await import('../src/design/claims.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  for (const claim of ['Our helpers are trained in first aid.', 'Every caregiver is qualified and vetted.', '직원은 모두 훈련받은 전문가예요.', '숙련된 도우미가 방문해요.', '검증된 선생님만 모셔요.']) assert.equal(sentenceRisk(claim), 'high', claim)
  const blocked = (html, owner) => auditDesignClaims(parseDesignHtml(html).tree, owner).map(({ text }) => text)
  assert.deepEqual(blocked('<p>Our helpers are trained in first aid.</p>', {}), ['trained'])
  assert.deepEqual(blocked('<p>Our helpers are trained in first aid.</p>', { bio: 'Our helpers are trained in first aid.' }), [], 'the owner\'s own word passes')
})

test('craft layers are off unless switched on; when on, devices are allowed, their css ships under the agent\'s own, and the dry run lists the kit and opening ideas', async () => {
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const { prepareDesign } = await import('../src/design/index.mjs')
  const { resolveCandidate } = await import('../src/core/ir.mjs')
  const html = '<main><h1 data-sb-craft="marker">{{brand.name}}</h1><p data-sb-craft="nope">x</p></main>'
  const issuesOf = () => parseDesignHtml(html).issues.map(({ detail }) => detail.split('>')[0])
  const css = () => prepareDesign(resolveCandidate(composeSiteIRFromBrief(brief(html, 'h1{color:red}')), 'a'), '/').css
  const saved = process.env.SITEBREW_CRAFT
  try {
    delete process.env.SITEBREW_CRAFT
    assert.deepEqual(issuesOf(), ['<h1 data-sb-craft', '<p data-sb-craft'])
    assert.ok(!css().includes('--step-3'))
    process.env.SITEBREW_CRAFT = 'tokens,devices,ideas'
    assert.deepEqual(issuesOf(), ['<p data-sb-craft'], 'only the unknown device is refused')
    const shipped = css()
    assert.ok(shipped.includes('--step-3') && shipped.includes('data-sb-craft="marker"'))
    const { callTool } = await import('../src/cli/facade.mjs')
    const { ProjectRegistry } = await import('../src/core/project.mjs')
    const { withTemp } = await import('./helpers.mjs')
    await withTemp(async (root) => {
      const registry = new ProjectRegistry()
      const { projectId } = registry.registerProject({ projectDir: root })
      const result = await callTool('sitebrew_compose_candidates', { projectId, dryRun: true, brief: {}, contentCore: brief('x').contentCore }, registry)
      assert.ok(result.data.bindable.craftKit.devices.stamp)
      assert.ok(result.data.bindable.openingIdeas.ideas.some(({ id }) => id === 'plain-answer'))
      assert.equal(result.data.bindable.openingIdeas.sectionOrders.length, 3)
    })
  } finally {
    if (saved === undefined) delete process.env.SITEBREW_CRAFT
    else process.env.SITEBREW_CRAFT = saved
  }
})

test('a font named in the font: shorthand is checked like font-family, and a stylesheet may select the craft attribute', async () => {
  const { fontProblems } = await import('../src/design/index.mjs')
  const codes = (css, fonts) => fontProblems({ css, fonts }).map(({ code }) => code)
  assert.deepEqual(codes('h1{font:700 2rem/1.1 "Fraunces",serif}', []), ['DESIGN_FONT_NOT_LISTED'])
  assert.deepEqual(codes('h1{font:700 2rem/1.1 "Fraunces",serif}', ['Fraunces']), [])
  assert.deepEqual(codes('button{font:inherit}p{font:1rem system-ui}', []), [])
  assert.deepEqual(scopeDesignCss('[data-sb-craft="marker"]{color:red}', 'a').issues, [])
})

test('the dialect takes in plain SVG backgrounds, hex escapes in strings and unknown tags without their text, and still refuses anything that can load or run', () => {
  const ok = (css) => scopeDesignCss(css, 'a').issues.length === 0
  const svg = (inner) => `.a{background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E${inner}%3C/svg%3E")}`
  assert.ok(ok(svg('%3Crect width=\'4\' height=\'4\'/%3E')))
  assert.ok(!ok(svg('%3Cscript%3Ealert(1)%3C/script%3E')) && !ok(svg('%3Cimage href=\'http://x.test/a.png\'/%3E')))
  assert.ok(!ok('.a{background:url(https://x.test/a.png)}') && !ok('.a{background:url("data:image/png;base64,AAAA")}'))
  assert.ok(ok('.a::before{content:"\\25C6 "}') && !ok('.a{color:red\\}') && !ok('.a::before{content:"</style>"}'))
  assert.ok(ok('input{-webkit-appearance:none;-webkit-text-size-adjust:100%}'))
  const parsed = parseDesignHtml('<h1>Put it in <marquee>writing</marquee></h1><script>alert(1)</script><p>a<sup>1</sup></p>')
  assert.deepEqual(parsed.tree[0].children, ['Put it in ', 'writing'])
  assert.equal(JSON.stringify(parsed.tree).includes('alert'), false)
})

test('SVG shapes keep their fill rule and exponent numbers, so a ring cut out of a disc is still a ring', () => {
  const tree = parseDesignHtml('<svg viewBox="0 0 10 10"><path fill-rule="evenodd" d="M0 0L1e-3 5Z" transform="matrix(1 0 0 1 2 3)"/></svg>')
  assert.deepEqual(tree.issues, [])
  assert.equal(tree.tree[0].children[0].attributes['fill-rule'], 'evenodd')
})

test('a script-built page is frozen only where runs at different times agree: differing text is emptied, a differing structure refuses the freeze', async () => {
  const { mergeRuns } = await import('../src/design/prerender.mjs')
  const merged = mergeRuns('<div><h1>Dial</h1><p id="now">Open now</p></div>', '<div><h1>Dial</h1><p id="now">Closed now</p></div>')
  assert.equal(merged.html, '<div><h1>Dial</h1></div>')
  assert.deepEqual(merged.blanked, ['Open now'])
  assert.equal(mergeRuns('<p class="a open" data-s="yes">x</p>', '<p class="a closed" data-s="no">x</p>').html, '<p class="a">x</p>')
  assert.equal(mergeRuns('<p>x</p>', '<p>x</p><p>y</p>'), null)
})

test('a design\'s own font name is swapped for the catalog family it is part of, SVG ring text is kept, and a status line the freeze emptied is removed with its marker', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { mergeRuns } = await import('../src/design/prerender.mjs')
  const adopted = adoptSite({ pages: { '/': '<style>@font-face{font-family:"Hanken";src:url(h.woff2)}body{font:400 1rem/1.5 Hanken,sans-serif}</style><h1>x</h1>' } })
  assert.ok(adopted.design.css.includes('"Hanken Grotesk",sans-serif') && adopted.design.fonts.includes('Hanken Grotesk'))
  assert.equal(parseDesignHtml('<svg viewBox="0 0 9 9"><defs><path id="r" d="M0 0A4 4 0 1 1 9 0"/></defs><text><textPath href="#r">CALDER</textPath></text></svg>').issues.length, 0)
  assert.equal(mergeRuns('<div><p class="status">Open now</p></div>', '<div><p class="status">Closed now</p></div>').html, '')
})

test('links between the pages of an ordinary website become routes, and unrelated links stay as written', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { design } = adoptSite({ pages: { '/': '<a href="visit.html">v</a><a href="docs/">d</a><a href="https://x.test">x</a>', '/visit': '<a href="../index.html#top">h</a>', '/docs': 'x' } })
  assert.equal(design.pages['/'], '<a href="/visit">v</a><a href="/docs">d</a><a href="https://x.test">x</a>')
  assert.equal(design.pages['/visit'], '<a href="/#top">h</a>')
})

test('the freeze removes the whole status line when only a dot is left, and the page root fills the window', async () => {
  const { mergeRuns } = await import('../src/design/prerender.mjs')
  const html = (text) => `<div><p class="status"><span class="dot"></span><span data-s="1">${text}</span></p><p>keep</p></div>`
  assert.equal(mergeRuns(html('Open'), html('Closed')).html, '<div><p>keep</p></div>')
  const { baseDesignCss } = await import('../src/design/css.mjs')
  assert.match(baseDesignCss('a'), /\[data-sbd="a"\]\{min-height:100vh/)
})

test('the owner settles important sentences by kind: one decision covers every sentence of that kind and nothing else', async () => {
  const { reviewDesign } = await import('../src/core/l1.mjs')
  const { addedTextOf } = await import('../src/design/index.mjs')
  const { resolveCandidate } = await import('../src/core/ir.mjs')
  const html = '<main><h1>{{brand.name}}</h1><p>We always answer within one hour of your message.</p><p>A will names who carries out your wishes after you die.</p><p>The fee for a first meeting is 120 dollars.</p><p>Our lovely little place sits on a quiet street nearby.</p></main>'
  const ir = composeSiteIRFromBrief(brief(html, 'h1{color:red}'))
  const waiting = () => addedTextOf(resolveCandidate(ir, 'a')).flatMap(({ high, low }) => ({ high, low }))
  const before = waiting()
  assert.ok(before[0].high.length >= 3, 'rule, advice and figure sentences are important')
  const after = reviewDesign(ir, 'a', { action: 'accept-reason', reason: 'figure', ownerQuote: 'yes the fee is right' }, 'chat')
  const left = addedTextOf(resolveCandidate(after, 'a')).flatMap(({ high }) => high)
  assert.equal(left.length, before[0].high.length - 1, 'only the figure sentence was settled')
  assert.throws(() => reviewDesign(ir, 'a', { action: 'accept-reason', reason: 'plain', ownerQuote: 'okay fine' }, 'chat'), /review\.reason/)
})

test('a background written for body also reaches the real page behind the design, and only a page that holds it', () => {
  const { css, issues } = scopeDesignCss('body{margin:0;background:#123;background-attachment:fixed}.a{background:red}', 'a')
  assert.deepEqual(issues, [])
  assert.ok(css.includes('body:has([data-sbd="a"]){background:#123;background-attachment:fixed}'))
  assert.equal((css.match(/body:has/g) ?? []).length, 1, 'a class rule gets no page rule')
})

test('what the owner told the designer is context: it cannot be bound as public page text, and a limit said in the business\'s own voice still counts as shown', async () => {
  const { designData, designBlockers } = await import('../src/design/index.mjs')
  const { resolveCandidate } = await import('../src/core/ir.mjs')
  const html = (text) => `<main><h1>{{brand.name}}</h1><p>${text}</p><p>{{facts.hours}} {{facts.phone}}</p></main>`
  const ir = composeSiteIRFromBrief(brief(html('{{facts.context-notes}}')))
  ir.verifiedFacts['context-notes'] = 'Please do not promise results or refunds.'
  assert.ok(!('context-notes' in designData(resolveCandidate(ir, 'a')).facts))
  assert.ok(designBlockers(resolveCandidate(ir, 'a')).some(({ code, path }) => code === 'DESIGN_BINDING_MISSING' && /context-notes/.test(path)))
  const own = composeSiteIRFromBrief(brief(html('We do not promise results or refunds.')))
  own.verifiedFacts['context-notes'] = 'Please do not promise results or refunds.'
  const shown = designBlockers(resolveCandidate(own, 'a')).filter(({ code }) => code === 'DESIGN_LIMIT_NOT_SHOWN')
  assert.deepEqual(shown, [])
  const silent = composeSiteIRFromBrief(brief(html('We bake bread every morning.')))
  silent.verifiedFacts['context-notes'] = 'Please do not promise results or refunds.'
  assert.ok(designBlockers(resolveCandidate(silent, 'a')).some(({ code }) => code === 'DESIGN_LIMIT_NOT_SHOWN'), 'a page that omits the limit is still blocked')
})

test('claims: a time-of-day choice inside the stated hours is a slot, one outside them or without hours is still a figure', async () => {
  const { auditDesignClaims } = await import('../src/design/claims.mjs')
  const form = (times) => parseDesignHtml('<form><select>' + times.map((time) => '<option>' + time + '</option>').join('') + '</select></form>').tree
  const found = (times, hours) => auditDesignClaims(form(times), { name: 'x', hours }, { hours }).map(({ text }) => text)
  const hours = 'Monday to Friday, 9 am to 5 pm'
  assert.deepEqual(found(['10 AM', '2:00 PM', '4 pm'], hours), [])
  assert.deepEqual(found(['10 AM', '7 PM'], hours), ['7 PM'])
  assert.deepEqual(found(['10 AM'], undefined), ['10 AM'])
})

test('design folder: a plain drawing used as a stylesheet background is taken in, one with script is still refused', async () => {
  const { readDesignFolder } = await import('../src/design/folder.mjs')
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  await withTemp(async (root) => {
    const dir = join(root, 'design', 'a')
    mkdirSync(join(dir, 'css'), { recursive: true })
    mkdirSync(join(dir, 'img'))
    writeFileSync(join(dir, 'css', 'style.css'), 'body{background:url(../img/paper.svg)}.x{background:url(../img/bad.svg)}')
    writeFileSync(join(dir, 'img', 'paper.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path d="M0 8L8 0" stroke="#ccc"/></svg>')
    writeFileSync(join(dir, 'img', 'bad.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>')
    writeFileSync(join(dir, 'concept.txt'), 'c')
    writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><link rel="stylesheet" href="css/style.css"></head><body><p class="x">x</p></body></html>')
    const { design } = adoptSite({ pages: readDesignFolder(root, 'design').candidates.a.adopt.pages })
    const { scopeDesignCss } = await import('../src/design/css.mjs')
    const { css, issues } = scopeDesignCss(design.css, 'a')
    assert.match(css, /background:\s*url\("data:image\/svg\+xml,/)
    assert.equal(issues.length, 1, 'only the drawing with a script is refused: ' + JSON.stringify(issues))
  })
})

test('adopt: a folding button with its hidden panel becomes details, tabs show every panel, a far-away panel is shown open', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const page = '<div><button class="q" aria-expanded="false" aria-controls="a1" type="button"><span>Fees?</span></button><div id="a1" class="ans" hidden><p>Free call</p><div>x</div></div></div>' +
    '<div class="tabs"><div role="tablist"><button role="tab" aria-controls="p1">Wills</button><button role="tab" aria-controls="p2">Trusts</button></div><div role="tabpanel" id="p1"><p>w</p></div><div role="tabpanel" id="p2" hidden><h4>Own</h4><p>t</p></div></div>' +
    '<button aria-expanded="false" aria-controls="z">Far</button><p>mid</p><div id="z" hidden>far panel</div>'
  const { design, report } = adoptSite({ pages: { '/': page } })
  const html = design.pages['/']
  assert.match(html, /<details><summary class="q"><span>Fees\?<\/span><\/summary><div id="a1" class="ans"><p>Free call<\/p><div>x<\/div><\/div><\/details>/)
  assert.doesNotMatch(html, /role="tablist"|\shidden/)
  assert.match(html, /<div role="tabpanel" id="p1"><h3>Wills<\/h3><p>w<\/p>/)
  assert.match(html, /<div role="tabpanel" id="p2"><h4>Own<\/h4>/, 'a panel that has its own heading gets no second one')
  assert.deepEqual(report.swapped.map(({ kind }) => kind).sort(), ['dead-button', 'disclosure', 'disclosure-elsewhere', 'tabs'], 'the far-away button has no panel next to it, so it is disabled')
  const plainPage = adoptSite({ pages: { '/': '<button aria-expanded="false">Menu</button><p>Hello</p><div class="x">no panel</div>' } })
  assert.deepEqual(plainPage.report.swapped.map(({ kind }) => kind), ['dead-button'], 'a button with nothing to open does nothing, so it is disabled and reported; the rest of the page is left alone')
})

test('adopt: a drawer whose button sits in a face box, with its panel after the box, becomes details with the face as summary', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const page = '<ul><li class="drawer is-open"><div class="face"><button class="holder" aria-expanded="true" aria-controls="in1">Wills</button><span class="handle" aria-hidden="true"></span></div><div class="inside" id="in1"><p>one</p></div></li>' +
    '<li class="drawer"><div class="face"><button class="holder" aria-expanded="false" aria-controls="in2">Trusts</button></div><div class="inside" id="in2" hidden><p>two</p></div></li></ul>'
  const html = adoptSite({ pages: { '/': page } }).design.pages['/']
  assert.match(html, /<li class="drawer is-open"><details open><summary class="face"><span class="holder">Wills<\/span><span class="handle" aria-hidden="true"><\/span><\/summary><div class="inside" id="in1"><p>one<\/p><\/div><\/details><\/li>/)
  assert.match(html, /<details><summary class="face"><span class="holder">Trusts<\/span><\/summary><div class="inside" id="in2"><p>two<\/p><\/div><\/details>/, 'the closed drawer stays closed and loses its hidden attribute')
})

test('design folder: a drawing wrapped in a provenance blob is taken in as a stylesheet background once the blob is removed', async () => {
  const { readDesignFolder } = await import('../src/design/folder.mjs')
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { scopeDesignCss } = await import('../src/design/css.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  await withTemp(async (root) => {
    const dir = join(root, 'design', 'a')
    mkdirSync(dir, { recursive: true })
    const blob = 'A'.repeat(7000)
    writeFileSync(join(dir, 'pad.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 16" xmlns:c2pa="http://c2pa.org/manifest">\n  <rect width="28" height="16" fill="#e8b4ad"/>\n<!-- made by a tool -->\n<metadata><c2pa:manifest>${blob}</c2pa:manifest></metadata>\n</svg>`)
    writeFileSync(join(dir, 'concept.txt'), 'c')
    writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><style>body{background:url(pad.svg) repeat-x}</style></head><body><p>x</p></body></html>')
    const { design } = adoptSite({ pages: readDesignFolder(root, 'design').candidates.a.adopt.pages })
    const { css, issues } = scopeDesignCss(design.css, 'a')
    assert.equal(issues.length, 0, JSON.stringify(issues))
    assert.match(css, /url\("data:image\/svg\+xml,%3Csvg xmlns=/)
    assert.doesNotMatch(css, /c2pa|AAAA/)
  })
})

test('fonts: a font shorthand with a size function names the family after it, not parts of the function', async () => {
  const { shorthandFamilies } = await import('../src/design/font-shorthand.mjs')
  assert.deepEqual(shorthandFamilies('700 clamp(2.1rem, 2vw + 1rem, 3rem)/1.12 "Fraunces", serif'), ['Fraunces', 'serif'])
  assert.deepEqual(shorthandFamilies('clamp(2rem, calc(1rem + 3vw), 4rem)/1 var(--head)'), ['var(--head)'])
  assert.deepEqual(shorthandFamilies('italic 600 1.1rem/1.4 Lora, Georgia'), ['Lora', 'Georgia'])
})

test('html: pathLength on a drawn shape is kept, so a dash pattern written for it still draws the same arc', async () => {
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const { tree, issues } = parseDesignHtml('<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="32" pathLength="360" stroke-dasharray="240 120"/></svg>')
  assert.equal(tree[0].children[0].attributes.pathLength, '360')
  assert.equal(issues.length, 0)
  assert.ok(parseDesignHtml('<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="32" pathLength="javascript:1"/></svg>').issues.length > 0)
})

test('css: body::before (a margin stripe, a texture) lands on the design root, not on a body that cannot be inside it', async () => {
  const { scopeDesignCss } = await import('../src/design/css.mjs')
  const { css, issues } = scopeDesignCss('body::before{content:"";position:absolute;top:0;bottom:0;left:2rem;width:3px;background:#c00}html:after{content:""}.card{color:red}', 'a')
  assert.equal(issues.length, 0, JSON.stringify(issues))
  assert.match(css, /\[data-sbd="a"\]::before\{content:""/)
  assert.match(css, /\[data-sbd="a"\]:after\{/)
  assert.doesNotMatch(css, /body::before/)
})

test('adopt: the page title goes, a drawing\'s own title stays as its accessible name', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const page = '<!doctype html><html><head><title>Dials | Calder</title></head><body><svg viewBox="0 0 10 10" role="img" aria-labelledby="d1"><title id="d1">A dial of office hours</title><circle cx="5" cy="5" r="4"/></svg></body></html>'
  const { design, titles } = adoptSite({ pages: { '/': page } })
  assert.equal(titles['/'], 'Dials | Calder')
  assert.doesNotMatch(design.pages['/'], /Dials \| Calder/)
  assert.match(design.pages['/'], /<svg[^>]*aria-labelledby="d1"[^>]*><title id="d1">A dial of office hours<\/title>/)
  assert.equal(parseDesignHtml(design.pages['/']).tree[0].children[0].tag, 'title', 'the drawing keeps its title element after parsing')
  const bare = adoptSite({ pages: { '/': '<title>Hello</title><svg viewBox="0 0 10 10" role="img"><title>Drawing</title></svg>' } })
  assert.equal(bare.titles['/'], 'Hello')
  assert.match(bare.design.pages['/'], /<title>Drawing<\/title>/)
})

test('qa: the fixable blockers lead the list and are named once with where, the owner-only ones go last', async () => {
  const { orderBlockers } = await import('../src/qa/fix-first.mjs')
  const reasons = [
    { gate: 'truthGate', candidateId: 'a', code: 'TRUTH_PLACEHOLDER_TEXT', found: [{ text: '.example' }] },
    { gate: 'mobileOverflow', code: 'LOW_CONTRAST', width: 1440, samples: [{ scope: 'c', text: 'hours', ratio: 1.97 }] },
    { gate: 'mobileOverflow', code: 'LOW_CONTRAST', width: 375, samples: [{ scope: 'c', text: 'hours', ratio: 1.97 }] },
    { gate: 'antiSlop', code: 'PLACEHOLDER_TEXT', candidateId: 'a', route: '/' },
    { gate: 'mobileOverflow', code: 'TEXT_COVERED', width: 375, samples: [{ scope: 'b', text: 'Call us', by: 'div.bar' }] },
  ]
  const { ordered, fixFirst, line } = orderBlockers(reasons)
  assert.deepEqual(ordered.map(({ code }) => code), ['LOW_CONTRAST', 'LOW_CONTRAST', 'TEXT_COVERED', 'TRUTH_PLACEHOLDER_TEXT', 'PLACEHOLDER_TEXT'])
  assert.deepEqual(fixFirst.map(({ code, where }) => [code, where]), [['LOW_CONTRAST', ['c 1440px', 'c 375px']], ['TEXT_COVERED', ['b 375px']]])
  assert.match(line, /Fix first .*LOW_CONTRAST \(c 1440px; c 375px\) "hours" contrast 1\.97, TEXT_COVERED \(b 375px\) "Call us" under div\.bar\./)
  assert.equal(orderBlockers([{ code: 'TRUTH_PLACEHOLDER_TEXT' }]).line, '', 'only owner-gated blockers: nothing to fix first')
})

test('adopt: a button outside a form that only the designer\'s script gave a job is marked disabled and reported, form buttons are left alone', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const page = '<p>Tap a word</p><button type="button" class="word" data-pick="a" aria-pressed="false">meal</button><form><button type="submit">Send</button></form><details><summary>Q</summary><p>A</p></details>'
  const { design, report } = adoptSite({ pages: { '/': page } })
  assert.match(design.pages['/'], /<button disabled type="button" class="word" data-pick="a">meal<\/button>/)
  assert.match(design.pages['/'], /<form><button type="submit">Send<\/button>/)
  assert.deepEqual(report.swapped.filter(({ kind }) => kind === 'dead-button').map(({ count }) => count), [1])
})

test('one change of the phone or email reaches the visible text, every spelling, the links and the labels of an adopted page', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { parseDesignHtml, bindDesignTree } = await import('../src/design/html.mjs')
  const { contactLinkIssues } = await import('../src/design/contact-links.mjs')
  const facts = { phone: '(512) 555-0124', email: 'hello@calderfinch.example' }
  const page = '<header><a href="tel:+15125550124" aria-label="Call (512) 555-0124">(512) 555-0124</a> <a href="mailto:Hello@CalderFinch.example?subject=Hi">Hello@CalderFinch.example</a></header>' +
    '<main><p>Call 512.555.0124 or +1 512 555 0124 any weekday. In an emergency call <a href="tel:911">911</a>. Visit since 2012-05-30.</p><a href="tel:5125550199">Second line</a></main>'
  const { design, report } = adoptSite({ pages: { '/': page }, facts })
  const tree = parseDesignHtml(design.pages['/']).tree
  const { tree: filled } = bindDesignTree(tree, { facts: { phone: '(608) 555-0177', email: 'office@new.example' } })
  const out = JSON.stringify(filled)
  assert.equal(out.match(/512[\s.)-]*555[\s.-]*0124|5125550124/g)?.length ?? 0, 0, 'no trace of the old number anywhere in the rendered output: ' + out.slice(0, 600))
  assert.equal(/calderfinch/i.test(out), false, 'no trace of the old address')
  assert.equal((out.match(/tel:6085550177/g) ?? []).length, 1, 'the tel link carries the new number')
  assert.ok((out.match(/\(608\) 555-0177/g) ?? []).length >= 4, 'every spelling in the text and the label shows the new number')
  assert.deepEqual(contactLinkIssues(tree).map(({ href }) => href), ['tel:5125550199'], 'a link to a number that is not the owner\'s is named; 911 is not')
  assert.ok(report.bound.some(({ fact }) => fact === 'phone'))
  // The address written as an entity, with %40, or split by <wbr> is bound too; one left spelled out in a sentence is a blocker.
  const odd = adoptSite({ pages: { '/': '<p>Write to hello&#64;calderfinch.example or hello<wbr>@calderfinch.example</p><a href="mailto:hello%40calderfinch.example">mail</a>' }, facts }).design.pages['/']
  assert.equal(/calderfinch/i.test(odd), false, odd)
  const { contactTextIssues } = await import('../src/design/contact-links.mjs')
  assert.deepEqual(contactTextIssues(['This button opens an email to Hello@CalderFinch.example with your request filled in.', 'Call 512.555.0124'], facts).map(({ fact }) => fact), ['email', 'phone'])
  assert.deepEqual(contactTextIssues(['Open since 2012-05-30. Call 911.', 'Write to {{facts.email}}'], facts), [], 'bound text and unrelated numbers are fine')
})

test('prerender: an attribute that only differs between the wide and the narrow runs keeps its wide value, one that differs by time is dropped', async () => {
  const { mergeRuns } = await import('../src/design/prerender.mjs')
  const run = (box, state) => `<svg class="scene" viewBox="${box}" data-state="${state}"><circle r="4"/></svg>`
  const wide = '0 0 1500 460', narrow = '210 0 420 460'
  const merged = mergeRuns(run(wide, 'a'), run(narrow, 'b'), run(wide, 'c'), run(narrow, 'd'))
  assert.equal(merged.html, `<svg class="scene" viewBox="${wide}"><circle r="4"/></svg>`)
  assert.deepEqual(merged.widthKept, ['viewBox'])
  assert.deepEqual(merged.dropped, ['data-state'])
  const timed = mergeRuns(run(wide, 'a'), run(wide, 'b'), run(narrow, 'a'), run(narrow, 'b'))
  assert.equal(timed.html.includes('viewBox'), false, 'a value that changes within one width is not a width effect')
})

test('html: a range slider is kept as written (its look stays), a made-up input type is still refused', async () => {
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const kept = parseDesignHtml('<label for="h">Hour</label><input id="h" name="hour" type="range" min="8" max="17" step="1">')
  assert.equal(kept.issues.length, 0, JSON.stringify(kept.issues))
  assert.equal(kept.tree[1].attributes.type, 'range')
  assert.ok(parseDesignHtml('<input name="x" type="file">').issues.length > 0)
})

test('prerender: a tag that is hidden in some runs (a "Today" label on one row of a week) stays hidden', async () => {
  const { mergeRuns } = await import('../src/design/prerender.mjs')
  const row = (day, today) => `<li><span>${day}</span><span class="tag"${today ? '' : ' hidden'}>Today</span></li>`
  const week = (today) => ['Mon', 'Tue', 'Wed'].map((day, at) => row(day, at === today)).join('')
  const merged = mergeRuns(week(0), week(1), week(2), week(0))
  assert.equal((merged.html.match(/ hidden/g) ?? []).length, 3, 'every row keeps its hidden tag')
})

test('l1: the contact link follows the email or phone fact it was made from, an explicitly different link stays', async () => {
  const { l1Patch } = await import('../src/core/l1.mjs')
  const ir = { verifiedFacts: { email: 'hello@old.example', phone: '(512) 555-0124' }, forms: { contactLink: { type: 'mailto', value: 'hello@old.example' } }, brand: {}, sections: {} }
  assert.equal(l1Patch(ir, { patch: { verifiedFacts: { email: 'office@new.example', phone: '(512) 555-0124' } } }).forms.contactLink.value, 'office@new.example')
  const own = { ...ir, forms: { contactLink: { type: 'mailto', value: 'sales@elsewhere.example' } } }
  assert.equal(l1Patch(own, { patch: { verifiedFacts: { email: 'office@new.example' } } }).forms.contactLink.value, 'sales@elsewhere.example')
  const tel = { ...ir, forms: { contactLink: { type: 'tel', value: '5125550124' } } }
  assert.equal(l1Patch(tel, { patch: { verifiedFacts: { phone: '(608) 555-0177' } } }).forms.contactLink.value, '(608) 555-0177')
})

test('adopt: a button that does nothing is reported with the sentence that tells visitors to use it', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const page = '<p>Tap a word to add it to your call request. Nothing added yet.</p><button type="button" class="word">meal preparation</button><button type="button" class="word">companionship</button><p>We help at home.</p>'
  const { report } = adoptSite({ pages: { '/': page } })
  const items = report.notTakenIn.filter(({ kind }) => kind === 'button').map(({ item }) => item)
  assert.deepEqual(items, ['meal preparation | companionship', 'Tap a word to add it to your call request.'])
  assert.equal(adoptSite({ pages: { '/': '<p>Tap the button below.</p><form><button type="submit">Send</button></form>' } }).report.notTakenIn.length, 0, 'a form button works, so nothing is reported')
})

test('adopt: a type=button inside a form is a dead button, a submit button is not, and sentences left by a dropped script are named; a link carrying aria-pressed is a blocker', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const { linkAriaIssues } = await import('../src/design/contact-links.mjs')
  const page = '<section><form><p>Flip on what you need.</p><button type="button" class="chip">Mark up the plan</button><button type="submit">Send</button></form><p>Your checked items are collected for the call.</p></section><script>document.querySelector(".chip").onclick=()=>1</script>'
  const { design, report } = adoptSite({ pages: { '/': page } })
  assert.match(design.pages['/'], /<button disabled[^>]*class="chip"|<button disabled type="button"|<button disabled[^>]*type="button"/, 'the type=button chip is disabled')
  assert.doesNotMatch(design.pages['/'], /<button disabled[^>]*type="submit"/, 'the submit button stays')
  const items = report.notTakenIn.filter(({ kind }) => kind === 'button' || kind === 'sentence').map(({ item }) => item)
  assert.ok(items.includes('Flip on what you need.') && items.includes('Your checked items are collected for the call.'), JSON.stringify(items))
  assert.equal(linkAriaIssues(parseDesignHtml('<a href="/x" aria-pressed="true">Mark</a><a href="/y" aria-current="page">Home</a>').tree).length, 1)
  // The sentences stay on the design and block until they are gone from the page.
  const { staleInstructionIssues } = await import('../src/design/contact-links.mjs')
  assert.deepEqual(design.stale, ['Flip on what you need.', 'Your checked items are collected for the call.'])
  assert.equal(staleInstructionIssues(['Flip on what you need.', 'Open daily'], design.stale).length, 1)
  assert.deepEqual(staleInstructionIssues(['Open daily'], design.stale), [], 'once removed it no longer blocks')
})

test('adopt: a button that only ticked a checkbox of the page becomes a label for it, a button that names no checkbox stays a dead button', async () => {
  const { mapInteractions } = await import('../src/design/script-map.mjs')
  const html = '<div><button type="button" class="chip">Colour</button><button type="button">Nothing like it</button></div><form><label><input type="checkbox" name="svc" value="Haircut"> Haircut</label><label for="c2">Colour</label><input id="c2" type="checkbox"><button type="submit">Send</button></form>'
  const { html: out, carried } = mapInteractions(html)
  assert.match(out, /<label for="c2" class="chip">Colour<\/label>/)
  assert.match(out, /<button disabled type="button">Nothing like it<\/button>/)
  assert.match(out, /<button type="submit">Send<\/button>/)
  assert.deepEqual(carried.map(({ kind, count }) => [kind, count]), [['button-to-label', 1], ['dead-button', 1]])
})

test('adopt: wording and markup of the real salon cases: strand buttons become labels, orphan checkboxes and a replaced memo form leave stale sentences, real checkboxes in the form do not', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const script = '<script>document.querySelectorAll("[data-svc]").forEach(function(b){b.onclick=function(){}})</script>'
  // Buttons named "<service> 문의에 담기" tick the checkbox whose value is the data-svc value.
  const strands = '<div class="strands"><button type="button" class="strand" data-svc="커트" aria-pressed="false"><span class="w">커트</span><span class="add">문의에 담기</span> <span class="state">담김</span></button><button type="button" class="strand" data-svc="펌"><span class="w">펌</span></button></div>' +
    '<form><label><input type="checkbox" name="svc" value="커트"> 커트</label><label><input type="checkbox" name="svc" value="펌"> 펌</label><textarea name="m"></textarea><button type="submit">보내기</button></form>' + script
  const c = adoptSite({ pages: { '/': strands } })
  assert.equal((c.design.pages['/'].match(/<label for="/g) ?? []).length, 2, c.design.pages['/'])
  assert.doesNotMatch(c.design.pages['/'], /<button[^>]*data-svc/)
  // Checkboxes outside the form: the sentence that says they are collected below is stale.
  const outside = '<section><div><h2>시술</h2><p>체크하면 아래 예약 문의 장에 담깁니다.</p></div><ul><li><label><input type="checkbox" data-pick="커트"><span class="nm">커트</span><span class="hint">문의에 담기</span></label></li></ul></section><form><label><input type="checkbox" name="svc" value="커트"> 커트</label><button type="submit">보내기</button></form>' + script
  assert.deepEqual(adoptSite({ pages: { '/': outside } }).design.stale, ['체크하면 아래 예약 문의 장에 담깁니다.'])
  // A memo form the built-in form replaced no longer moves anything into another form.
  const memo = '<section class="memo"><div><h2>상담 때 이야기할 것</h2><p>적은 내용은 예약 문의 폼으로 옮겨집니다.</p></div><form data-memo><textarea id="m1"></textarea><button type="submit">예약 문의로 옮기기</button></form></section>' + script
  assert.deepEqual(adoptSite({ pages: { '/': memo } }).design.stale, ['적은 내용은 예약 문의 폼으로 옮겨집니다.'])
  // Real checkboxes inside the form make "Flip on what you need" true: nothing is reported.
  const real = '<section><p>Flip on what you need.</p><form><div class="sw"><input type="checkbox" id="j1" name="job" value="Lighting"><label for="j1">Lighting</label></div><textarea name="m"></textarea><button type="submit">Send</button></form></section>' + script
  assert.equal(adoptSite({ pages: { '/': real } }).design.stale, undefined)
})

test('Korean wording from the salon runs: "확정되는 것은 아닙니다" is the not-a-booking note, a bare "카드" is not a promise while card payment still is', async () => {
  const { formConsentIssues } = await import('../src/design/form-consent.mjs')
  const { riskReason } = await import('../src/design/claims.mjs')
  const tree = (text) => parseDesignHtml('<main><form data-sb-form="contact"><input type="checkbox" name="consent" required><button type="submit">보내기</button></form><p>' + text + '</p></main>').tree
  assert.deepEqual(formConsentIssues(tree('문의를 보내도 예약이 확정되는 것은 아닙니다.'), 'care', 'ko'), [], '아닙니다 is read')
  assert.deepEqual(formConsentIssues(tree('문의를 보내도 예약이 확정되지 않습니다.'), 'care', 'ko'), [])
  assert.deepEqual(formConsentIssues(tree('날짜와 시간이 정해지지는 않아요.'), 'care', 'ko'), [], '정해지지는 않아요 is read')
  assert.deepEqual(formConsentIssues(tree('일정이 잡히지 않습니다.'), 'care', 'ko'), [])
  assert.deepEqual(formConsentIssues(tree('감사합니다.'), 'care', 'ko').map(({ code }) => code), ['DESIGN_FORM_NO_NOTE'], 'a form with no such sentence still asks for it')
  for (const plain of ['예약 문의 카드에 적어 주세요.', '상담 카드를 먼저 읽어 보세요.']) assert.notEqual(riskReason(plain), 'promise', plain)
  for (const promise of ['카드 결제 가능합니다.', '신용카드를 받습니다.', '카드 사용이 가능해요.']) assert.equal(riskReason(promise), 'promise', promise)
})

test('a closed-day sentence restates the opening hours when the hours close that day, and still waits for the owner when they do not', async () => {
  const { addedSentences } = await import('../src/design/claims.mjs')
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const tree = (text) => parseDesignHtml('<main><p>' + text + '</p></main>').tree
  const hours = '화요일부터 일요일까지 오전 10시부터 오후 7시까지'
  assert.deepEqual(addedSentences(tree('월요일은 쉽니다.'), [{ hours }], { hours }), [], 'Monday is outside the hours: the sentence says what they say')
  assert.deepEqual(addedSentences(tree('화요일은 쉽니다.'), [{ hours }], { hours }), ['화요일은 쉽니다.'], 'Tuesday is open: the sentence contradicts them')
  assert.deepEqual(addedSentences(tree('월요일은 쉽니다.'), [{ hours: '' }], { hours: '' }), ['월요일은 쉽니다.'], 'no hours given: it is the designer\'s claim')
})

test('a11y repair: a list given another role, an empty link and a spoken name without the shown words are fixed; valid markup is untouched', async () => {
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const { repairA11y } = await import('../src/design/a11y-repair.mjs')
  const run = (html) => JSON.stringify(repairA11y(parseDesignHtml(html).tree))
  assert.doesNotMatch(run('<ol class="panes" role="img" aria-label="하루"><li>1</li></ol>'), /"role"/)
  assert.match(run('<a class="count" href="#ask" aria-live="polite"></a>'), /"tag":"span"/)
  assert.doesNotMatch(run('<button aria-label="일요일, 쉽니다"><b>일</b><em>쉽니다</em></button>'), /aria-label/)
  for (const valid of ['<ul role="list"><li>a</li></ul>', '<ul role="tablist"><li role="tab">a</li></ul>', '<a href="tel:+8242">전화</a>',
    '<a href="#x" aria-label="instagram"></a>', '<button aria-label="월요일, 오전 9시"><b>월</b></button>', '<button aria-label="닫기">×</button>', '<a href="/">Call <svg><title>phone</title></svg> us</a>']) {
    assert.equal(run(valid), JSON.stringify(parseDesignHtml(valid).tree), valid)
  }
})

test('statement claims: a use limit, a delivery claim and a promise to tell block; honest wording, owner words and accepted sentences do not', async () => {
  const { statementClaims } = await import('../src/design/statement-claims.mjs')
  const bad = ['이름과 연락처를 문의 답변에만 쓰는 데 동의해요.', '보내기를 누르면 메일 앱이 열리고, 적어 주신 내용이 이메일로 전달됩니다.',
    'If your car needs one of these, we will say so at the start.']
  assert.equal(statementClaims(bad).length, 3)
  const fine = ['문의에 답하는 데 이름과 연락처를 쓰는 데 동의해요.', '메일 앱에서 보내기를 눌러야 문의가 전달돼요.', 'Your mail app opens. Press send there to deliver your message.',
    'We will reply by email or phone to confirm a slot.', '상담 후 연락드릴게요.']
  assert.deepEqual(statementClaims(fine), [])
  assert.deepEqual(statementClaims([bad[0]], { ownerText: '연락처는 문의 답변에만 쓰겠습니다' }), [])
  assert.deepEqual(statementClaims([bad[2]], { accepted: [bad[2]] }), [])
  assert.deepEqual(statementClaims([bad[1]], { posts: true }), [], 'a form that posts to a service does deliver')
})

test('a number split by <br> is named so the guard writes it as one fact; a whole or bound number is not', async () => {
  const { parseDesignHtml } = await import('../src/design/html.mjs')
  const { splitPhoneIssues } = await import('../src/design/contact-links.mjs')
  const facts = { phone: '042-555-0137' }
  const issues = (html) => splitPhoneIssues(parseDesignHtml(html).tree, facts)
  assert.equal(issues('<main><a href="tel:{{facts.phone}}"><span>042<br>-555<br>-0137</span></a></main>').length, 1)
  assert.deepEqual(issues('<main><p>042-555-0137</p><a href="tel:{{facts.phone}}">{{facts.phone}}</a></main>'), [])
  assert.deepEqual(issues('<ul><li>9시</li><li>18시</li></ul>'), [])
})

test('adopt strips unquoted, slash-separated, and mixed-case on* event handlers and records them in notTakenIn', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const html = '<!doctype html><html><body onload=alert(1)>' +
    '<img/onerror=alert(2) alt="pic"><img src="/media/a.png"/onerror=alert(3)>' +
    '<div onClick=foo() onmouseover><p title="a > b">hello</p></div></body></html>'
  const { design, report } = adoptSite({ pages: { '/': html } })
  const out = design.pages['/']
  assert.doesNotMatch(out, /onload|onerror|onClick|onmouseover|alert\(|foo\(/i)
  assert.match(out, /title="a > b"/)
  const handlers = report.notTakenIn.filter(({ kind }) => kind === 'handler').map(({ item }) => item)
  assert.equal(handlers.length, 5)
  assert.ok(handlers.some((item) => item === 'onload=alert(1)'))
  assert.ok(handlers.some((item) => item === 'onerror=alert(2)'))
  assert.ok(handlers.some((item) => item === 'onerror=alert(3)'))
  assert.ok(handlers.some((item) => item === 'onClick=foo()'))
  assert.ok(handlers.some((item) => item === 'onmouseover'))
})

test('design css allows @supports, @container, @layer (including nested group rules and @keyframes) while forbidding rules nested inside @keyframes', () => {
  const valid = scopeDesignCss(
    '@layer base { .card > h2 { color: var(--ink); fill: url(#grad); } } ' +
    '@supports (display: grid) { @container (min-width: 300px) { .card > h2 { display: grid; } @keyframes fade { from { opacity: 0 } to { opacity: 1 } } } }',
    'a',
  )
  assert.deepEqual(valid.issues, [])
  assert.match(valid.css, /@layer base\{.*\[data-sbd="a"\] \.card > h2\{color:var\(--ink\);fill:url\(#grad\)\}\}/s)
  assert.match(valid.css, /@supports \(display: grid\)\{@container \(min-width: 300px\)\{.*\[data-sbd="a"\] \.card > h2\{display:grid\}.*@keyframes fade\{from\{opacity:0\}to\{opacity:1\}\}\}\}/s)

  const nestedInKeyframes = scopeDesignCss('@keyframes bad { @media (min-width: 1px) { from { opacity: 0 } } }', 'a')
  assert.ok(nestedInKeyframes.issues.some(({ code }) => code === 'DESIGN_AT_RULE_REJECTED'))
  assert.doesNotMatch(nestedInKeyframes.css, /@media/)

  const badKeyframeSel = scopeDesignCss('@keyframes spin { .bad { color: red; } }', 'a')
  assert.ok(badKeyframeSel.issues.some(({ code }) => code === 'DESIGN_SELECTOR_REJECTED'))
  assert.doesNotMatch(badKeyframeSel.css, /color:red|\.\{/)

  const validKeyframeMulti = scopeDesignCss('@keyframes spin { from, 50.5%, to { opacity: 1 } }', 'a')
  assert.deepEqual(validKeyframeMulti.issues, [])
  assert.equal(validKeyframeMulti.css, '@keyframes spin{from,50.5%,to{opacity:1}}')
})

test('adoptSite exempts Korean font CDN stylesheets (cdn.jsdelivr.net Pretendard/SUIT, pinned and unpinned) and extracts their font family names', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { koreanFontCdn } = await import('../src/core/font-sources.mjs')
  const html = `<!doctype html><html><head>
    <link rel="stylesheet" href="${koreanFontCdn.Pretendard}">
    <link rel="stylesheet" href="${koreanFontCdn['SUIT Variable']}">
    <link rel="stylesheet" href="https://cdn.example.net/other.css">
    <style>body{font-family:Pretendard,sans-serif}</style>
  </head><body><main><h1>안녕</h1></main></body></html>`
  const { design, report } = adoptSite({ pages: { '/': html } })
  assert.deepEqual(design.fonts.sort(), ['Pretendard', 'SUIT Variable'])
  const stylesheets = report.notTakenIn.filter(({ kind }) => kind === 'stylesheet').map(({ item }) => item)
  assert.deepEqual(stylesheets, ['https://cdn.example.net/other.css'])

  const unpinned = `<!doctype html><html><head>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard/dist/web/static/pretendard.css">
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/sun-typeface/SUIT/fonts/variable/woff2/SUIT-Variable.css">
  </head><body><main><h1>안녕</h1></main></body></html>`
  const unpinnedResult = adoptSite({ pages: { '/': unpinned } })
  assert.deepEqual(unpinnedResult.report.notTakenIn, [])
  assert.deepEqual(unpinnedResult.design.fonts.sort(), ['Pretendard', 'SUIT Variable'])
})

test('responsive <picture>, <source>, srcset, sizes, decoding, fetchpriority, and <wbr> work across adopt, parse, asset resolution, compile, and withFileMedia', async () => {
  const { adoptSite } = await import('../src/design/adopt.mjs')
  const { buildNextjsOutput } = await import('../src/compiler/nextjs.mjs')
  const { nodeHtml } = await import('../src/compiler/node-html.mjs')
  const { designAssets, designTree } = await import('../src/design/index.mjs')
  const { resolveCandidate } = await import('../src/core/ir.mjs')
  const { withFileMedia } = await import('../src/qa/shot-media.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')

  const raw = '<main><picture>' +
    '<source media="(min-width: 768px)" type="image/webp" srcset="/media/hero-wide 1200w, /media/narrow.webp 600w" sizes="100vw" width="1200" height="800">' +
    '<img src="/media/hero-fallback" srcset="/media/hero-fallback 1x, /media/hero-2x.jpg 2x" sizes="(max-width: 600px) 100vw, 50vw" alt="빵" width="800" height="600" loading="lazy" decoding="async" fetchpriority="high">' +
    '</picture><p>긴<wbr>단어</p></main>'
  const adopted = adoptSite({ pages: { '/': raw } })
  assert.match(adopted.design.pages['/'], /<picture>/)
  assert.match(adopted.design.pages['/'], /<source\b/)

  const parsed = parseDesignHtml(adopted.design.pages['/'])
  assert.deepEqual(parsed.issues, [])

  const badSrcset = parseDesignHtml('<picture><source srcset="https://evil.test/x.webp 1x"><img src="/media/a.jpg" srcset="/media/a.jpg 1x, https://evil.test/b.jpg 2x" alt="x"></picture>')
  assert.equal(badSrcset.issues.filter(({ code }) => code === 'DESIGN_ATTR_REJECTED').length, 2)

  await withTemp(async (root) => {
    mkdirSync(join(root, 'sitebrew-media'), { recursive: true })
    const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64')
    for (const file of ['wide.webp', 'narrow.webp', 'fallback.jpg', 'hero-2x.jpg']) {
      writeFileSync(join(root, 'sitebrew-media', file), tinyPng)
    }
    const ir = composeSiteIRFromBrief(brief(raw))
    const mkAsset = (id, path, mediaType) => ({
      id, kind: 'image', slotType: 'decorative', source: 'stock-free', path, mediaType, alt: '빵', previewOnly: false, sectionIds: [], assetIds: [],
    })
    ir.assets = {
      'hero-wide': mkAsset('hero-wide', 'sitebrew-media/wide.webp', 'image/webp'),
      narrow: mkAsset('narrow', 'sitebrew-media/narrow.webp', 'image/webp'),
      'hero-fallback': mkAsset('hero-fallback', 'sitebrew-media/fallback.jpg', 'image/jpeg'),
      'hero-2x': mkAsset('hero-2x', 'sitebrew-media/hero-2x.jpg', 'image/jpeg'),
    }
    const view = resolveCandidate(ir, 'a')
    assert.deepEqual(designAssets(view, '/').unknown, [])
    assert.equal(designAssets(view, '/').used.length, 4)
    const resolvedTree = designTree(view, view.design.pages['/'])
    const pictureNode = resolvedTree[0].children[0]
    assert.equal(pictureNode.tag, 'picture')
    assert.equal(pictureNode.children[0].attributes.srcSet, '/media/sitebrew-media/wide.webp 1200w, /media/sitebrew-media/narrow.webp 600w')

    const out = buildNextjsOutput({
      projectRoot: root,
      projectId: ir.projectId,
      ir: { ...ir, selectedCandidate: 'a' },
      manifest: {},
      outputMode: 'static',
      siteUrl: 'https://example.com/sub',
      registry: { resolveProject: () => ({ mediaRoot: root }) },
      env: {},
    })
    const doc = JSON.parse(out.files['lib/site-model.json'])[0]
    const renderedHtml = doc.design.tree.map(nodeHtml).join('')
    assert.match(renderedHtml, /<source\b[^>]*srcset="\/media\/sitebrew-media\/wide\.webp 1200w, \/media\/sitebrew-media\/narrow\.webp 600w"/)
    assert.doesNotMatch(renderedHtml, /<source\b[^>]*\balt=/)
    assert.doesNotMatch(renderedHtml, /<\/source>|<\/wbr>/)

    const preview = renderPreviewHtml(ir, { candidateId: 'a' })
    const fileMedia = withFileMedia({ a: [{ route: '/', html: preview }] }, [root]).a[0].html
    assert.match(fileMedia, /<source\b[^>]*srcset="file:\/\/[^"]*sitebrew-media\/wide\.webp 1200w, file:\/\/[^"]*sitebrew-media\/narrow\.webp 600w"/)
    assert.match(fileMedia, /<img\b[^>]*srcset="file:\/\/[^"]*sitebrew-media\/fallback\.jpg 1x, file:\/\/[^"]*sitebrew-media\/hero-2x\.jpg 2x"/)
  })
})
