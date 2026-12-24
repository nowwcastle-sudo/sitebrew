import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { generateCandidateDeltas } from '../src/core/grammar.mjs'
import { CANDIDATE_IDS, composeSiteIRFromBrief, resolveCandidate } from '../src/core/ir.mjs'
import { resolveDesignTokens } from '../src/core/tokens.mjs'
import { runPreflight } from '../src/core/preflight.mjs'
import { inspectAiSlop } from '../src/qa/ai-slop.mjs'
import { contrastRatio, themeContrast } from '../src/qa/gates.mjs'
import { renderCandidates, runSelfHeal, scoreDraft } from '../src/qa/self-heal.mjs'
import { runBrowserSmoke } from '../src/qa/smoke.mjs'

const makeIR = (brief = {}) => composeSiteIRFromBrief({
  projectId: 'qa', brief: { name: '솔빛', headline: '공예 작업실', ...brief }, deltas: generateCandidateDeltas({ brief }),
})
const dom = (extra = 0, minHitTarget = 44) => ({ viewports: Object.fromEntries([1440, 768, 375]
  .map((width) => [width, { clientWidth: width, scrollWidth: width + (width === 375 ? extra : 0), minHitTarget }])) })

test('color math and card, copy and Korean checks use concrete thresholds', () => {
  assert.equal(contrastRatio('#000', '#fff'), 21)
  assert.ok(contrastRatio('oklch(0 0 0)', 'oklch(100% 0 0)') > 20.99)
  assert.ok(contrastRatio('#777', '#fff') < 4.5)
  assert.equal(contrastRatio('unknown', '#fff'), null)
  const grid = { componentId: 'components/sections/card-grid', props: { columns: 3, cards: [{}, {}, {}] } }
  const slop = inspectAiSlop({ sections: [grid, grid, { componentId: 'hero' }, grid],
    renderedTexts: ['혁신적인 솔루션', 'Unleash the power'], css: 'word-break: normal', locale: 'ko-KR' })
  assert.deepEqual(slop.matchedPhrases, ['혁신적인 솔루션', 'unleash the power'])
  assert.equal(slop.consecutiveCardGrids, 1)
  assert.equal(slop.cardsShare, 1)
  assert.equal(slop.keepAllMissing, true)
  assert.equal(slop.clean, false)
  assert.equal(inspectAiSlop({ sections: [...Array(3).fill(grid), ...Array(7).fill({ componentId: 'quote' })] })
    .violations.some(({ code }) => code === 'NUMBERED_CARD_GRIDS'), false)
})

test('repairs cloned grammar, typography, heading structure and theme with bounded passes', () => {
  const ir = makeIR({ brand: { colors: { ink: '#aaa', surface: '#aaa' } } })
  ir.candidates.b = structuredClone(ir.candidates.a)
  const original = structuredClone(ir)
  const rendered = renderCandidates(ir)
  rendered.a[0].html = rendered.a[0].html.replace('</main>', '<h1>Extra heading</h1></main>')
    .replace(/word-break:\s*keep-all/g, 'word-break: normal')
  const report = runSelfHeal({ ir, renderedByCandidate: rendered, browserResult: dom(), env: {} })
  assert.deepEqual(ir, original)
  assert.ok(report.passesRun > 0 && report.passesRun <= 2)
  for (const code of ['CANDIDATE_GRAMMAR', 'CONTRAST', 'KOREAN_KEEP_ALL', 'H1_GRAMMAR']) {
    assert.ok(report.fixesApplied.some((item) => item.code === code), code)
  }
  assert.equal(report.hardGates.a11y.status, 'pass')
  assert.equal(report.hardGates.candidateDistance.status, 'pass')
  assert.equal(report.hardGates.mobileOverflow.browserMeasurement, 'unmeasured')
  assert.equal(report.status, 'unchecked')
  assert.equal(report.gatesPassed, report.gatesTotal - 1)
  assert.deepEqual(report.blockingReasons, [])
})

test('contrast repair handles either inactive theme or both while preserving passing tokens', () => {
  for (const failing of [['dark'], ['light'], ['light', 'dark']]) {
    const mode = failing.includes('light') ? 'dark' : 'light'
    const ir = makeIR({ brand: { mode, colors: {
      light: { accent: '#eeeedd' }, dark: { accent: '#242424' },
    } } })
    for (const theme of failing) {
      Object.assign(ir.brand.colors[theme], { ink: '#ccc', surface: '#ccc', 'success-foreground': '#999' })
    }
    const before = resolveDesignTokens(resolveCandidate(ir, 'a'))
    const report = runSelfHeal({ ir, browserResult: dom(), env: {} })
    assert.equal(report.hardGates.a11y.status, 'pass', JSON.stringify(report.hardGates.a11y))
    const after = resolveDesignTokens(resolveCandidate(report.ir, 'a'))
    for (const theme of ['light', 'dark']) {
      if (!failing.includes(theme)) assert.deepEqual(after[theme], before[theme])
      assert.equal(after[theme].accent, before[theme].accent)
    }
    assert.ok(themeContrast(after).every(({ ratio, minimum }) => ratio >= minimum))
  }
})

test('hard gate failure blocks drafts and missing browser evidence leaves them unchecked', async () => {
  const ir = makeIR()
  const valid = runSelfHeal({ ir, browserResult: dom(), env: {} })
  assert.equal(valid.status, 'pass', JSON.stringify(valid.hardGates))
  assert.equal(valid.score, 100)
  assert.equal(valid.gatesPassed, valid.gatesTotal)
  assert.deepEqual(valid.blockingReasons, [])
  const unmeasured = await runBrowserSmoke({})
  assert.deepEqual(unmeasured, { status: 'unmeasured', reason: 'NO_BROWSER',
    viewports: { 1440: 'unmeasured', 768: 'unmeasured', 375: 'unmeasured' } })
  assert.equal(runSelfHeal({ ir, browserResult: unmeasured }).status, 'unchecked')
  assert.equal(runSelfHeal({ ir, browserResult: dom(1) }).hardGates.mobileOverflow.status, 'fail')
  assert.equal(runSelfHeal({ ir, browserResult: dom(0, 43) }).hardGates.mobileOverflow.status, 'fail')
  ir.assets.photo = { id: 'photo', slotType: 'real-required', source: 'ai-gen', path: 'photo.svg', alt: 'Studio', previewOnly: true }
  const blocked = runSelfHeal({ ir, browserResult: dom(), env: {} })
  assert.equal(blocked.status, 'blocked')
  assert.equal(blocked.score, 100 * blocked.gatesPassed / blocked.gatesTotal)
  assert.equal(blocked.gatesPassed, blocked.gatesTotal - 2)
  assert.ok(blocked.blockingReasons.some(({ gate }) => gate === 'realRequiredMedia'))
  assert.ok(blocked.blockingReasons.some(({ code }) => code === 'TRUTH_UNVERIFIED_REAL_MEDIA'))
  assert.equal(blocked.hardGates.truthGate.allowPreview, true)
  assert.equal(blocked.hardGates.realRequiredMedia.status, 'fail')
})

test('three QA readers have zero imports from the compiler or candidate grammar', () => {
  for (const file of ['gates.mjs', 'ai-slop.mjs', 'smoke.mjs']) {
    const source = readFileSync(new URL('../src/qa/' + file, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /(?:\bfrom\s*|\bimport\s*\(?\s*)['"][^'"]*(?:\/compiler\/|\/grammar\.mjs['"])/,
      file)
  }
})

test('frozen v1.0.0-pocketbrew Negative Golden fixture MUST FAIL new PR 4 QA gates', () => {
  const fixture = (file) => readFileSync(new URL('./fixtures/negative/v1.0.0-pocketbrew/' + file, import.meta.url), 'utf8')
  const legacy = JSON.parse(fixture('site.ir.json'))
  const frozen = Object.fromEntries(CANDIDATE_IDS.map((id) => [id, fixture('candidate-' + id + '.html')]))
  assert.equal(legacy.schemaVersion, '1.0.0')
  const failed = scoreDraft({ ir: legacy, renderedByCandidate: frozen, browserResult: dom(), env: {}, outputTarget: 'static' })
  assert.equal(failed.status, 'blocked')
  for (const gate of ['heroDiversity', 'sectionDiversity', 'themeDiversity', 'antiSlop']) {
    assert.equal(failed.hardGates[gate].status, 'fail', JSON.stringify(failed))
    assert.ok(failed.blockingReasons.some((reason) => reason.gate === gate), gate)
  }
  const hasReason = (code, predicate = () => true) => assert.ok(
    failed.blockingReasons.some((reason) => reason.code === code && predicate(reason)), code)
  hasReason('CLONED_HERO_TOPOLOGY')
  hasReason('HERO_TOPOLOGY_MISSING')
  hasReason('CLONED_SECTION_TOPOLOGIES')
  hasReason('NUMBERED_CARD_GRIDS', ({ cardsShare }) => cardsShare > 0.30)
  hasReason('DUAL_MODE_CSS', ({ missingModes }) => missingModes.includes('dark'))
  hasReason('PROCEDURAL_MEDIA', ({ assetId, source }) => assetId === 'cc0-product-grid' && source === 'cc0')

  const { candidates, ...contentCore } = legacy
  contentCore.sections.hero.assetIds = []
  contentCore.assets = {}
  // The fixture has a working contact form, so the v2 site also needs its privacy policy page.
  contentCore.pages = [...contentCore.pages, { id: 'privacy', route: '/privacy', title: '개인정보처리방침', sectionIds: ['privacy'], legal: true }]
  contentCore.sections.privacy = { id: 'privacy', kind: 'block', componentId: 'content/editorial', assetIds: [], factRefs: [],
    props: { headline: '개인정보처리방침', body: '문의 내용은 답변을 위해서만 쓰고 1년 뒤 삭제합니다.' } }
  const ir = composeSiteIRFromBrief({ projectId: 'pocketbrew-v2', contentCore,
    deltas: generateCandidateDeltas({ contentCore }) })
  assert.equal(ir.schemaVersion, '2.0.0')
  const passed = scoreDraft({ ir, renderedByCandidate: renderCandidates(ir), browserResult: dom(), env: {} })
  assert.equal(passed.status, 'pass', JSON.stringify(passed.hardGates))
  assert.equal(passed.gatesPassed, passed.gatesTotal)
  assert.deepEqual(passed.blockingReasons, [])
})

test('QA measures rendered hero and dark mode evidence independently of the candidate deltas', () => {
  const ir = makeIR()
  const renderedByCandidate = renderCandidates(ir)
  const a = renderedByCandidate.a[0].html
  renderedByCandidate.b[0].html = a
  const score = () => scoreDraft({ ir, renderedByCandidate, browserResult: dom(), env: {} })
  assert.ok(score().blockingReasons.some(({ code }) => code === 'CLONED_HERO_TOPOLOGY'))
  assert.ok(score().blockingReasons.some(({ code }) => code === 'HERO_TOPOLOGY_MISMATCH'))

  for (const pages of Object.values(renderedByCandidate)) {
    pages[0].html = pages[0].html.replace(/(<html\b[^>]*?) data-sb-theme="dark"/, '$1 data-sb-theme="light"')
      .replace(' data-sb-theme-toggle="true"', '')
  }
  assert.ok(score().blockingReasons.some(({ code }) => code === 'DARK_MODE_NOT_EXPOSED'))
  ir.candidates.b = structuredClone(ir.candidates.a)
  ir.candidates.b.axes.texture = 'X8'
  ir.candidates.b.brandOverrides = { mode: 'dark' }
  assert.deepEqual(score().hardGates.candidateDistance.pairs.ab.diffAxes, ['texture'])
  assert.equal(score().hardGates.candidateDistance.status, 'fail')
  for (const pages of Object.values(renderedByCandidate)) {
    pages[0].html = pages[0].html.replace('class="sb-section sb-hero"', 'class="sb-section"')
  }
  assert.ok(score().blockingReasons.some(({ code }) => code === 'HERO_TOPOLOGY_MISSING'))
})

test('developer hints block only static export and placeholder copy and product media block previews', () => {
  const ir = makeIR()
  const renderedByCandidate = renderCandidates(ir)
  const page = renderedByCandidate.a[0]
  page.html = page.html.replace('</body>',
    '<dialog id="media-key-guide">이미지 채우는 방법</dialog><p>PREVIEW ONLY · 대화창에 사진 올리기</p></body>')
  const score = (options) => scoreDraft({ ir, renderedByCandidate, browserResult: dom(), env: {}, ...options })
  assert.equal(score().status, 'pass')
  for (const option of [{ outputTarget: 'static' }, { strictExport: true }]) {
    const strict = score(option)
    assert.equal(strict.status, 'blocked')
    assert.deepEqual(strict.blockingReasons.find(({ code }) => code === 'STUDIO_HINT_LEAK').hints,
      ['PREVIEW ONLY', '대화창에 사진 올리기', '이미지 채우는 방법', 'media-key-guide'])
  }
  page.html = page.html.replace('</h1>', ' — Dummy text</h1>').replace('</section>',
    '<img src="assets/cc0-pack/decorative.webp" alt="Coffee maker"></section>')
  ir.sections.hero.assetIds = ['illustration']
  ir.assets.illustration = { id: 'illustration', slotType: 'decorative', source: 'brand-svg', path: 'illustration.svg',
    alt: 'Coffee maker', previewOnly: false }
  assert.equal(score().status, 'blocked')
  assert.ok(score().blockingReasons.some(({ code }) => code === 'PLACEHOLDER_TEXT'))
  for (const id of ['illustration', 'assets/cc0-pack/decorative.webp']) {
    assert.ok(score().blockingReasons.some(({ code, assetId }) => code === 'PROCEDURAL_MEDIA' && assetId === id))
  }
})

const smokePage = ({ title = 'Portable coffee', lang = 'en', css = '', content = '' } = {}) =>
  '<!doctype html><html lang="' + lang + '"><head><style>body{margin:0} button{width:44px;height:44px}' + css +
  '</style></head><body><main><h1>' + title + '</h1><button>Go</button>' + content + '</main></body></html>'
const smokeViews = (html, mobile = html) => ({ 1440: html, 768: html, 375: mobile })

test('headless smoke returns actual DOM measurements when an installed browser runs', { timeout: 45000 }, async (t) => {
  const chromePath = runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0)) return t.skip('No runnable headless browser')
  const html = smokePage()
  const started = performance.now()
  const report = await runBrowserSmoke({ chromePath, htmlByViewport: smokeViews(html, smokePage({ css: 'button{width:420px}' })) })
  t.diagnostic('Single Chrome pass: ' + Math.round(performance.now() - started) + ' ms')
  assert.equal(report.status, 'fail', JSON.stringify(report))
  assert.equal(report.viewports[1440].status, 'pass')
  assert.equal(report.viewports[768].status, 'pass')
  assert.equal(report.viewports[375].clientWidth, 375)
  assert.ok(report.viewports[375].scrollWidth > 375)
  assert.deepEqual(report.viewports[1440].heroFold, { h1: true, cta: true })
  assert.deepEqual(report.viewports[375].fonts, { status: 'loaded', count: 0 })
})

test('headless smoke fails Korean h1 wrapping past four lines only at 375px', { timeout: 45000 }, async (t) => {
  const chromePath = runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0)) return t.skip('No runnable headless browser')
  const html = smokePage({ lang: 'ko', title: '가나다 라마바 사아자 차카타 파하가 나다라 마바사 아자차 카타파',
    css: '@media(max-width:400px){h1{width:48px;font:24px/1.2 system-ui;word-break:keep-all}}' })
  const report = await runBrowserSmoke({ chromePath, htmlByViewport: smokeViews(html) })
  t.diagnostic('ko h1Lines at 375: ' + report.viewports[375].h1Lines)
  assert.equal(report.viewports[1440].status, 'pass', JSON.stringify(report))
  assert.equal(report.viewports[375].status, 'fail')
  assert.ok(report.viewports[375].h1Lines > 4)
  assert.deepEqual(report.viewports[375].reasons, ['H1_TOO_MANY_LINES'])
})

test('headless smoke ignores a scrollable table and catches rect overflow under a clipped root', { timeout: 45000 }, async (t) => {
  const chromePath = runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0)) return t.skip('No runnable headless browser')
  const page = (content) => smokePage({ content,
    css: 'html,body{overflow-x:clip} aside{max-width:100%;overflow-x:auto} table{width:1600px}' })
  const table = '<table><tr><td>Wide product table</td></tr></table>'
  const allowed = page('<aside><div>' + table + '</div></aside>')
  const report = await runBrowserSmoke({ chromePath, htmlByViewport: smokeViews(allowed, page(
    '<div style="position:fixed;left:360px;width:100px">Overflow</div><aside>' + table + '</aside>')) })
  for (const width of [1440, 768]) {
    assert.equal(report.viewports[width].status, 'pass', JSON.stringify(report))
    assert.equal(report.viewports[width].scrollWidth, report.viewports[width].clientWidth)
  }
  assert.deepEqual(report.viewports[375].reasons, ['HORIZONTAL_OVERFLOW'])
  assert.equal(report.viewports[375].scrollWidth, 460)
})

test('headless smoke fails a hidden heading and a CTA below the mobile fold', { timeout: 45000 }, async (t) => {
  const chromePath = runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0)) return t.skip('No runnable headless browser')
  const html = smokePage({ css: '@media(min-width:1000px){h1{visibility:hidden}}' })
  const mobile = smokePage({ css: 'button{position:fixed;top:820px}' })
  const report = await runBrowserSmoke({ chromePath, htmlByViewport: smokeViews(html, mobile) })
  assert.deepEqual(report.viewports[1440].reasons, ['H1_BELOW_FOLD'])
  assert.deepEqual(report.viewports[375].reasons, ['CTA_BELOW_FOLD'])
  assert.deepEqual(report.viewports[375].heroFold, { h1: true, cta: false })
})
