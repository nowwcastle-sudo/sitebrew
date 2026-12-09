import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { compileSiteToNextjs } from '../src/compiler/nextjs.mjs'
import { buildRenderDocument, computeDeltaMetrics } from '../src/compiler/render-model.mjs'
import { buildRenderTree, designAttributes } from '../src/compiler/render-tree.mjs'
import { HERO_TOPOLOGIES, SECTION_TOPOLOGIES, TOPOLOGY_FAMILIES } from '../src/compiler/topologies/index.mjs'
import { generateCandidateDeltas, listActiveRecipes } from '../src/core/grammar.mjs'
import { CANDIDATE_IDS, composeSiteIRFromBrief, resolveCandidate } from '../src/core/ir.mjs'
import { runPreflight } from '../src/core/preflight.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { buildThemeCss, resolveDesignTokens, resolveFontLinks, resolveLayoutSkeleton } from '../src/core/tokens.mjs'
import { contrastRatio, htmlBody, themeContrast } from '../src/qa/gates.mjs'
import { runBrowserSmoke } from '../src/qa/smoke.mjs'
import { renderPreviewHtml } from '../src/studio/shell.mjs'
import { withTemp } from './helpers.mjs'

test('empty decorative media has a localized editorial surface and a nonce-bound parent action', () => {
  const ir = composeSiteIRFromBrief({ projectId: 'empty-media', brief: { locale: 'en', headline: 'A studio',
    assets: { ambient: { id: 'ambient', source: 'empty', path: null, alt: 'Visual', previewOnly: false, slotType: 'decorative' } },
  } })
  ir.sections.hero.assetIds = ['ambient']
  const body = htmlBody(renderPreviewHtml(ir, { candidateId: 'a' }))
  assert.match(body, /<figure[^>]*class="sb-media-frame sb-media-empty"[^>]*data-sb-slot-type="decorative"/)
  assert.match(body, /This image slot is empty/)
  assert.match(body, /<button[^>]*data-sb-open-media-guide="ambient"/)
  assert.doesNotMatch(body, /<img|<svg|contenteditable/)
  const preview = renderPreviewHtml(ir, { candidateId: 'a', enablePinScript: true,
    pinNonce: 'nonce', controlOrigin: 'http://127.0.0.1:4123' })
  assert.match(preview, /type: 'sitebrew:open-media-guide', pinNonce: config.pinNonce/)
  assert.match(preview, /assetId: guide.dataset.sbOpenMediaGuide }, config.controlOrigin/)
})

const semanticKeys = ['background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground',
  'primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'muted', 'muted-foreground',
  'accent', 'accent-foreground', 'border', 'input', 'ring', 'buttonBg', 'buttonFg',
  ...['destructive', 'success', 'warning', 'info'].flatMap((key) => [key, key + '-foreground'])]
const assertAA = (tokens) => {
  const checks = themeContrast(tokens)
  assert.deepEqual([...new Set(checks.map(({ mode }) => mode))], ['light', 'dark'])
  for (const check of checks) {
    assert.ok(check.ratio >= Math.max(4.5, check.minimum), JSON.stringify(check))
  }
}

test('all 16 bundled recipes expose both complete themes and AA status and CTA colors', () => {
  const recipes = listActiveRecipes({ includeDashboardOnly: true })
  assert.equal(recipes.length, 16)
  assert.equal(listActiveRecipes().length, 15)
  const display = new Set(), skeletons = new Set()
  for (const recipe of recipes) {
    const view = { recipeId: recipe.id, brand: { mode: 'system' }, locale: 'ko' }
    const tokens = resolveDesignTokens(view)
    assert.equal(tokens.recipeName, recipe.name)
    assert.deepEqual(tokens.mood, recipe.mood)
    assert.deepEqual(tokens.signature, recipe.signature)
    assert.equal(tokens.colorLogic, recipe.colorLogic)
    assert.ok(tokens.hero && tokens.motion)
    assert.equal(Object.keys(tokens.axes).length, 9)
    const css = buildThemeCss(tokens)
    assert.doesNotMatch(css, /@import|@apply|\.cn-|url\(\s*['"]?(?:https?:|\/\/)/i)
    assert.match(css, /:root\[data-sb-theme="light"\]\s*\{\s*color-scheme: light/)
    assert.match(css, /:root\[data-sb-theme="dark"\]\s*\{\s*color-scheme: dark/)
    assert.match(css, /@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-sb-theme\]\)/)
    display.add(tokens.fonts.display)
    assert.ok(tokens.recipeFonts.display.family)
    assert.ok(tokens.fontWeights.display > 0)
    assert.ok(tokens.recipeFonts.body.family)
    assert.match(tokens.fonts.body, /system-ui, sans-serif$/)
    for (const mode of ['light', 'dark']) {
      const palette = tokens[mode]
      for (const key of semanticKeys) assert.equal(typeof palette[key], 'string', recipe.id + ' ' + mode + ' ' + key)
      assert.equal(palette['primary-fg'], palette.buttonFg)
      assert.equal(palette.primary, palette.buttonBg)
      for (const surface of [palette.bg, palette.card]) assert.ok(contrastRatio(palette.focus, surface) >= 3)
    }
    assertAA(tokens)
    for (const primary of ['#f2dc9e', 'rgb(23 34 53)', 'oklch(.41 .1 230)', '#777777']) {
      const adjusted = resolveDesignTokens({ ...view, brand: { mode: 'system', colors: { primary } } })
      assert.equal(adjusted.light.buttonBg, primary)
      assert.equal(adjusted.dark.buttonBg, primary)
      assertAA(adjusted)
    }
    const layouts = CANDIDATE_IDS.map((candidateId) => resolveLayoutSkeleton({ candidateId }, tokens))
    assert.equal(new Set(layouts).size, 3)
    for (const layout of layouts) skeletons.add(layout)
  }
  assert.equal(display.size, 16)
  assert.deepEqual([...skeletons].sort(), ['band', 'bento', 'editorial', 'framed', 'split'])
  const field = resolveDesignTokens({ recipeId: 'r10-console' }).light
  assert.ok(field['field-1'] && field['field-1-foreground'])
  const civic = resolveDesignTokens({ recipeId: 'r6-civic' })
  assert.equal(civic.fontWeights.displayKo, 700)
  assert.match(civic.fonts.displayKo, /^'Pretendard GOV'/)
  for (const mode of ['light', 'dark']) {
    const tokens = resolveDesignTokens({ recipeId: 'r3-woodblock', brand: { mode, colors: {
      primary: '#f4ddb1', 'primary-foreground': '#142318',
    }, fonts: { display: 'Georgia', body: 'Arial, sans-serif' } } })
    assert.equal(tokens[mode].buttonFg, '#142318')
    assert.ok([1, 2, 3, 4].every((index) => tokens[mode]['block-' + index]))
    assert.deepEqual([tokens.fonts.display, tokens.fonts.displayKo, tokens.fonts.body], ['Georgia', 'Georgia', 'Arial, sans-serif'])
    assertAA(tokens)
  }
})

test('dark defaults retain explicit light and dark selectors, offline motion, grain and fallback fonts', () => {
  const tokens = resolveDesignTokens({ recipeId: 'r11-nocturne', axes: { texture: 'X8' } })
  assert.equal(tokens.mode, 'dark')
  const css = buildThemeCss(tokens)
  assert.match(css, /:root\[data-sb-theme="light"\]\s*\{\s*color-scheme: light/)
  assert.match(css, /:root\[data-sb-theme="dark"\]\s*\{\s*color-scheme: dark/)
  assert.match(css, /:root:not\(\[data-sb-theme\]\)\s*\{\s*color-scheme: dark/)
  for (const item of ['[data-sb-texture="X7"]', '[data-sb-texture="X8"]', '--sb-grain-light', '--sb-grain-dark',
    '@keyframes wf-fade-rise', '[data-paused]', '@media (prefers-reduced-motion: reduce)',
    '"Pretendard Fallback"', '"Noto Serif KR Fallback"', 'size-adjust:', 'local(']) assert.ok(css.includes(item), item)
  assert.doesNotMatch(css, /@theme|@import|@apply|\.cn-|url\(\s*['"]?(?:https?:|\/\/)/i)
})

test('font links resolve known family names and deduplicate approved URLs', () => {
  const tokens = resolveDesignTokens({ recipeId: 'r1-measure', brand: { fonts: {
    display: "'Martian Mono', Pretendard, 'unknown font'", displayKo: 'Pretendard, SUIT',
  } } })
  const links = resolveFontLinks(tokens)
  assert.equal(new Set(links).size, links.length)
  assert.ok(links.some((url) => url.startsWith('https://fonts.googleapis.com/css2?family=Martian+Mono')))
  assert.ok(links.some((url) => url.endsWith('/pretendard-dynamic-subset.css')))
  assert.ok(links.some((url) => url.endsWith('/SUIT.css')))
  assert.ok(links.every((url) => url.startsWith('https://fonts.googleapis.com/css2?') ||
    /^https:\/\/cdn\.jsdelivr\.net\/gh\/(?:orioncactus\/pretendard@v1\.3\.9|sun-typeface\/SUIT@2)\//.test(url)))
  assert.deepEqual(resolveFontLinks({ fonts: { display: 'https://outside.example/font.css, constructor, __proto__' } }), [])
})

test('flat brand surfaces are scoped by polarity, and explicit colors win by mode', () => {
  const base = resolveDesignTokens({ recipeId: 'r1-measure' })
  const flatLight = { surface: '#fdf9f3', ink: '#202024', card: '#fffbf3', 'card-foreground': '#24242a' }
  const flatDark = { background: '#101521', foreground: '#fafafa' }
  for (const mode of ['light', 'dark', 'system']) {
    const light = resolveDesignTokens({ brand: { mode, colors: flatLight } })
    assert.equal(light.light.bg, flatLight.surface)
    assert.equal(light.light.fg, flatLight.ink)
    assert.equal(light.light.card, flatLight.card)
    assert.deepEqual(light.dark, base.dark)
    assertAA(light)
    const dark = resolveDesignTokens({ brand: { mode, colors: flatDark } })
    assert.equal(dark.dark.bg, flatDark.background)
    assert.equal(dark.dark['card-fg'], flatDark.foreground)
    assert.deepEqual(dark.light, base.light)
    assertAA(dark)
  }
  const scoped = resolveDesignTokens({ brand: { colors: { ...flatLight, primary: '#777',
    light: { background: '#fff' }, dark: { surface: '#222', ink: '#fff', secondary: '#777', accent: '#eec' } } } })
  assert.equal(scoped.light.bg, '#fff')
  assert.equal(scoped.dark.bg, '#222')
  assert.equal(scoped.light.primary, scoped.dark.primary)
  assertAA(scoped)
})

function richIR(projectId, selectedCandidate = 'a') {
  const section = (id, componentId, props, extra = {}) =>
    ({ id, componentId, kind: 'block', props, factRefs: [], assetIds: [], ...extra })
  const contentCore = {
    locale: 'ko', brand: { name: '초록결 공방', mode: 'system' },
    pages: [
      { id: 'home', route: '/', title: '공방 소개', sectionIds: ['hero', 'features', 'metrics', 'pricing', 'quotes', 'faq', 'schedule'] },
      { id: 'contact', route: '/contact', title: '방문 문의', sectionIds: ['contact'] },
    ],
    verifiedFacts: { hours: '10:00–18:00', location: '서울 종로구' },
    forms: {
      contactLink: { type: 'mailto', value: 'studio@example.test' },
      submitForm: { enabled: true, provider: 'formspree', endpoint: 'https://forms.example.test/send' },
    },
    sections: {
      header: section('header', 'header', { body: '예약제로 운영합니다.' }),
      hero: section('hero', 'hero/band', {
        eyebrow: '도자기 공방', headline: '손으로 빚고 유약을 입히는 나만의 도자기 수업',
        subheadline: '흙의 촉감부터 첫 가마까지', body: '도구와 흙은 공방에서 준비합니다.',
        ctaLabel: '방문 문의', ctaHref: '/contact', secondaryCtaLabel: '공방 소개', secondaryCtaHref: '/',
      }, { factRefs: ['hours'] }),
      features: section('features', 'features/cards', { eyebrow: '작업 과정', title: '진행 순서', features: [
        { title: '손으로 성형하기', description: '손끝의 압력으로 그릇을 빚습니다.', tag: '성형', href: '/contact', linkLabel: '수업 문의' },
        { title: '유약 고르기', description: '색과 질감을 고릅니다.', meta: '유약 도구 제공' },
        { title: '가마에 굽기', description: '굽는 과정은 공방에서 맡습니다.' },
      ] }),
      metrics: section('metrics', 'data/strip', { title: '작업 안내', stats: [
        { label: '수업 시간', value: '90분', note: '정리 시간 포함' }, { label: '가마 단계', value: 2 },
      ] }),
      pricing: section('pricing', 'pricing/tiers', { title: '수업 종류', tiers: [
        { name: '기본', price: '₩35,000', features: ['흙과 도구'], ctaLabel: '기본 문의', ctaHref: '/contact' },
        { name: '심화', price: '₩55,000', featured: true, features: ['유약 실습'], ctaLabel: '심화 문의', ctaHref: '/contact' },
      ] }),
      quotes: section('quotes', 'proof/quotes', { title: '참가자 후기', quotes: [
        { quote: '처음인데도 컵을 완성했어요.', author: '참가자 가', role: '주말 수업' },
      ] }),
      faq: section('faq', 'faq/list', { title: '자주 묻는 질문', faqs: [
        { question: '초보도 참여할 수 있나요?', answer: '첫 방문부터 함께 만들 수 있습니다.' },
      ] }),
      schedule: section('schedule', 'widget-schedule-slots', { title: '시간 선택', slots: [
        { label: '토요일 오전', available: true }, { label: '일요일 오후', available: false },
      ] }, { kind: 'widget' }),
      contact: section('contact', 'form/contact', { headline: '수업과 공방 방문 문의' }, { factRefs: ['location'] }),
      footer: section('footer', 'footer', { body: '작은 도자기를 만드는 공방입니다.' }, { factRefs: ['location'] }),
    },
  }
  const deltas = generateCandidateDeltas({ contentCore, deltas: {
    a: { recipeId: 'r15-atelier' },
    b: { recipeId: 'r9-clay' },
    c: { recipeId: 'r14-concrete', axes: { display: 'D2' } },
  } })
  return composeSiteIRFromBrief({ projectId, contentCore: { ...contentCore, selectedCandidate }, deltas })
}

const allAttributes = (node) => typeof node === 'string' ? [] : [node.attributes, ...node.children.flatMap(allAttributes)]

test('all 22 topologies keep text in VDOM nodes and preserve component identities', () => {
  const base = richIR('topology-audit')
  const input = '<script data-topology-probe>ignored()</script>'
  const theme = buildThemeCss(resolveDesignTokens(resolveCandidate(base)))
  const check = (node, region, topology) => {
    if (typeof node === 'string') return
    assert.deepEqual(Object.keys(node).sort(), ['attributes', 'children', 'tag'])
    assert.notEqual(node.tag, 'script')
    assert.equal(node.attributes['data-sb-section'], region.id)
    assert.equal(node.attributes['data-sb-component'], region.componentId)
    assert.equal(node.attributes['data-sb-topology'], topology)
    assert.equal(typeof node.attributes['data-sb-element'], 'string')
    assert.ok(!Object.keys(node.attributes).some((key) => /innerhtml|^on/i.test(key)))
    node.children.forEach((child) => check(child, region, topology))
  }
  assert.equal(Object.keys(HERO_TOPOLOGIES).length, 9)
  assert.equal(Object.keys(SECTION_TOPOLOGIES).length, 13)
  assert.equal(new Set(Object.values(TOPOLOGY_FAMILIES)).size, 6)
  for (const topology of [...Object.keys(HERO_TOPOLOGIES), ...Object.keys(SECTION_TOPOLOGIES)]) {
    const ir = structuredClone(base)
    const hero = topology.startsWith('hero/')
    const region = ir.sections[hero ? 'hero' : 'features']
    region.props.headline = input
    if (hero) ir.candidates.a.heroTopology = topology
    else ir.candidates.a.sectionOverrides[region.id] = { topologyId: topology }
    const doc = buildRenderDocument(resolveCandidate(ir))
    const { children } = buildRenderTree(doc).find(({ tag }) => tag === 'main')
    const node = children.find(({ attributes }) => attributes['data-sb-section'] === region.id)
    check(node, region, topology)
    assert.ok(JSON.stringify(node).includes(input))
    assert.ok(theme.includes('[data-sb-topology="' + topology + '"]'))
    const html = renderPreviewHtml(ir)
    assert.doesNotMatch(html, /<script data-topology-probe>/)
    assert.ok(html.includes('&lt;script data-topology-probe&gt;'))
    if (topology === 'hero/editorial-statement') {
      assert.doesNotMatch(html, /<img\b/)
      assert.match(html, /<hr\b[^>]*sb-editorial-rule/)
    }
  }
  base.candidates.a.sectionOverrides.features = { hidden: true }
  base.sections.header.hidden = true
  assert.doesNotMatch(renderPreviewHtml(base), /data-sb-section="(?:features|header)"/)
})

test('the three rich candidates share markup identities, generated models and CSS with Next.js', async (t) => {
  const layouts = new Set(), recipes = new Set(), axes = new Set(), heroTopologies = new Set()
  const started = performance.now()
  const previews = CANDIDATE_IDS.map((candidateId) => renderPreviewHtml(richIR('visual'), { candidateId }))
  assert.ok(performance.now() - started <= 15000)
  for (const [i, candidateId] of CANDIDATE_IDS.entries()) {
    await withTemp(async (root) => {
      const registry = new ProjectRegistry()
      const { projectId, projectRoot } = registry.registerProject({ projectDir: root })
      const ir = richIR(projectId, candidateId)
      const { ratio } = computeDeltaMetrics(ir)
      assert.ok(ratio <= 0.30, String(ratio))
      registry.commitRevision({ projectRoot, expectedRevision: 0, nextIR: ir })
      const result = compileSiteToNextjs({ registry, projectId, projectRoot, expectedRevision: 1, outputMode: 'static' })
      assert.ok(result.ok, result.summary)
      const read = (path) => readFileSync(join(root, path), 'utf8')
      const docs = JSON.parse(read('lib/site-model.json'))
      const generated = await import(pathToFileURL(join(root, 'components/sitebrew/render-tree.mjs')).href)
      const view = resolveCandidate(ir, candidateId)
      for (const doc of docs) {
        assert.deepEqual(doc, buildRenderDocument(view, doc.page.route))
        const html = doc.page.route === '/' ? previews[i] : renderPreviewHtml(ir, { candidateId, route: doc.page.route })
        const body = htmlBody(html)
        assert.ok(html.includes(read('app/globals.css')))
        for (const [key, value] of Object.entries(designAttributes(doc))) {
          assert.ok(html.match(/<body[^>]*>/)[0].includes(key + '="' + value + '"'))
          assert.ok(read('app/layout.tsx').includes(JSON.stringify(key) + ':' + JSON.stringify(value)))
        }
        const tree = buildRenderTree(doc)
        assert.deepEqual(generated.buildRenderTree(doc), tree)
        for (const attrs of tree.flatMap(allAttributes)) {
          const identity = Object.entries(attrs).filter(([key]) => /^data-sb-(page|section|component|element)$/.test(key))
            .map(([key, value]) => key + '="' + value + '"').join(' ')
          if (identity) assert.ok(body.includes(identity), identity)
        }
        assert.match(body, /class="sb-container sb-footer-grid"/)
        assert.match(body, /mailto:studio@example.test/)
        assert.match(body, /서울 종로구/)
        if (doc.page.route === '/') {
          for (const hook of ['sb-grid', 'sb-hero-copy', 'sb-facts-strip', 'sb-cta-secondary', 'sb-metrics-strip', 'sb-pricing-grid',
            'sb-tier-featured', 'sb-quotes-grid', 'sb-faq-list', 'sb-slot-grid']) assert.ok(body.includes(hook), hook)
          assert.match(body, /data-sb-section="hero" data-sb-component="hero\/band" data-sb-element="headline"/)
          assert.ok(body.includes('data-sb-topology="' + doc.heroTopology + '"'))
          assert.match(body, /data-sb-choice="slot-0" aria-pressed="false"/)
        } else {
          assert.match(body, /class="sb-contact-panel sb-surface"/)
          assert.match(body, /<form\b[^>]*action="https:\/\/forms.example.test\/send"/)
          assert.match(body, /<output\b[^>]*aria-live="polite"/)
        }
      }
      layouts.add(docs[0].layoutSkeleton)
      heroTopologies.add(docs[0].heroTopology)
      recipes.add(docs[0].recipeId)
      axes.add(JSON.stringify(docs[0].axes))
      t.diagnostic(candidateId.toUpperCase() + ' ' + docs[0].recipeId + ' ' + docs[0].layoutSkeleton + ' delta=' + ratio.toFixed(3))
    })
  }
  for (const values of [layouts, recipes, axes, heroTopologies]) assert.equal(values.size, 3)
})

test('Chrome measures all three rich candidates with no overflow and 44px targets', { timeout: 120000 }, async (t) => {
  const chromePath = runPreflight().data.browser.path
  if (!chromePath || (process.platform === 'linux' && process.getuid() === 0)) return t.skip('No runnable headless browser')
  const widths = [1440, 768, 375]
  const ir = richIR('visual-smoke')
  for (const candidateId of CANDIDATE_IDS) {
    const pages = ir.pages.map(({ route }) => renderPreviewHtml(ir, { candidateId, route }))
    const report = await runBrowserSmoke({ chromePath, timeoutMs: 30000,
      htmlByViewport: Object.fromEntries(widths.map((width) => [width, pages])) })
    assert.equal(report.status, 'pass', candidateId + ': ' + JSON.stringify(report))
    for (const width of widths) {
      const { clientWidth, scrollWidth, minHitTarget } = report.viewports[width]
      assert.ok(scrollWidth <= clientWidth && minHitTarget >= 44)
    }
    t.diagnostic(candidateId.toUpperCase() + ' ' + widths.map((width) => {
      const { clientWidth, scrollWidth, minHitTarget } = report.viewports[width]
      return width + 'px=' + scrollWidth + '/' + clientWidth + ', hit=' + minHitTarget
    }).join(' | '))
  }
})
