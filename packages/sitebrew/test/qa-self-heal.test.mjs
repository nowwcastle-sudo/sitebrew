import assert from 'node:assert/strict'
import test from 'node:test'
import { generateCandidateDeltas } from '../src/core/grammar.mjs'
import { composeSiteIRFromBrief, resolveCandidate } from '../src/core/ir.mjs'
import { resolveDesignTokens } from '../src/core/tokens.mjs'
import { runPreflight } from '../src/core/preflight.mjs'
import { inspectAiSlop } from '../src/qa/ai-slop.mjs'
import { contrastRatio, themeContrast } from '../src/qa/gates.mjs'
import { renderCandidates, runSelfHeal } from '../src/qa/self-heal.mjs'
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
  assert.equal(slop.keepAllMissing, true)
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

test('hard gate failure blocks high-scoring drafts and browser evidence is required', async () => {
  const ir = makeIR()
  const valid = runSelfHeal({ ir, browserResult: dom(), env: {} })
  assert.equal(valid.status, 'pass', JSON.stringify(valid.hardGates))
  assert.equal(valid.score, 100)
  const unmeasured = await runBrowserSmoke({})
  assert.deepEqual(unmeasured, { status: 'unmeasured', reason: 'NO_BROWSER',
    viewports: { 1440: 'unmeasured', 768: 'unmeasured', 375: 'unmeasured' } })
  assert.equal(runSelfHeal({ ir, browserResult: unmeasured }).status, 'unchecked')
  assert.equal(runSelfHeal({ ir, browserResult: dom(1) }).hardGates.mobileOverflow.status, 'fail')
  assert.equal(runSelfHeal({ ir, browserResult: dom(0, 43) }).hardGates.mobileOverflow.status, 'fail')
  ir.assets.photo = { id: 'photo', slotType: 'real-required', source: 'ai-gen', path: 'photo.svg', alt: 'Studio', previewOnly: true }
  const blocked = runSelfHeal({ ir, browserResult: dom(), env: {} })
  assert.equal(blocked.status, 'blocked')
  assert.ok(blocked.score >= 90)
  assert.equal(blocked.hardGates.truthGate.allowPreview, true)
  assert.equal(blocked.hardGates.realRequiredMedia.status, 'fail')
})

test('headless smoke returns actual DOM measurements when an installed browser runs', { timeout: 45000 }, async (t) => {
  const chromePath = runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0)) return t.skip('No runnable headless browser')
  const html = '<!doctype html><html><head><style>body{margin:0} button{width:44px;height:44px}</style></head>' +
    '<body><button>Go</button></body></html>'
  const report = await runBrowserSmoke({ chromePath, timeoutMs: 30000, htmlByViewport: { 1440: html, 768: html,
    375: html.replace('<button>', '<button style="width:420px">') } })
  assert.equal(report.status, 'fail', JSON.stringify(report))
  assert.equal(report.viewports[1440].status, 'pass')
  assert.equal(report.viewports[768].status, 'pass')
  assert.equal(report.viewports[375].clientWidth, 375)
  assert.ok(report.viewports[375].scrollWidth > 375)
})
