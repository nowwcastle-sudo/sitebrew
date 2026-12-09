import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { callTool } from '../src/cli/facade.mjs'
import { candidateDistances, computeCandidateDistance, generateCandidateDeltas, listActiveRecipes,
  WIDGET_REGISTRY } from '../src/core/grammar.mjs'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { handleWidgetEvent } from '../src/compiler/widgets.mjs'
import { TOPOLOGY_FAMILIES } from '../src/compiler/topologies/index.mjs'
import { generateBrandSvg } from '../src/media/brand-svg.mjs'
import { CC0_PACK, CC0_WEBP_PACK, readCc0PackAsset } from '../src/media/cc0-pack.mjs'
import { routeMediaSlots } from '../src/media/router.mjs'
import { renderPreviewHtml } from '../src/studio/shell.mjs'
import { withTemp } from './helpers.mjs'

test('active recipes and effective axes enforce distance while keeping reference and caller style overrides', () => {
  const recipes = listActiveRecipes()
  assert.ok(recipes.length >= 3)
  assert.ok(recipes.every(({ id, name, mood, axes, archetypes, colorLogic, signature }) =>
    id !== 'r11-nocturne' && name && mood.length && axes && archetypes && colorLogic && signature.length))
  const options = { brief: { archetypePreset: 'saas' }, referenceDna: {
    colors: ['#123456', '#abc'], fonts: ['Local Sans'], mode: 'dark', radiusHint: 'lg',
  }, deltas: { b: { copyDelta: { headline: 'Heading' }, brandOverrides: { colors: { secondary: '#def' } } } } }
  const d = generateCandidateDeltas(options)
  assert.deepEqual(d, generateCandidateDeltas(options))
  assert.ok(recipes.find(({ id }) => id === d.a.recipeId).archetypes.includes('saas'))
  assert.equal(new Set(Object.values(d).map(({ recipeId }) => recipeId)).size, 3)
  assert.deepEqual(d.b.brandOverrides.colors, { primary: '#123456', secondary: '#def' })
  assert.equal(d.b.brandOverrides.mode, 'dark')
  assert.equal(d.b.brandOverrides.radius, 'lg')
  assert.equal(d.b.brandOverrides.fonts.display, 'Local Sans')
  assert.equal(d.b.copyDelta.headline, 'Heading')
  assert.equal(d.c.widget.componentId, 'widget-pricing-calculator')
  assert.ok(Object.values(candidateDistances(d)).every(({ minAxesMet }) => minAxesMet))
  assert.throws(() => generateCandidateDeltas({ deltas: { a: { axes: { mode: 'dark' } } } }), { code: 'INVALID_INPUT' })
  const metrics = computeCandidateDistance(d.a, { ...d.a, axes: { surface: 'C8' }, brandOverrides: { mode: 'dark' } })
  assert.deepEqual(metrics, { diffAxes: ['surface', 'mode'], minAxesMet: true, materialBonus: true })
})

test('auto candidates span hero families, keep structural distance and reserve Nocturne for dashboards', () => {
  for (const archetypePreset of ['general', 'saas', 'dashboard', 'restaurant', 'portfolio', 'public']) {
    const candidates = generateCandidateDeltas({ brief: { archetypePreset } })
    const styles = Object.values(candidates)
    assert.equal(new Set(styles.map(({ heroTopology }) => heroTopology)).size, 3)
    assert.ok(new Set(styles.map(({ heroTopology }) => TOPOLOGY_FAMILIES[heroTopology])).size >= 2)
    assert.equal(candidates.c.brandOverrides.mode, 'dark')
    assert.equal(styles.some(({ recipeId }) => recipeId === 'r11-nocturne'), archetypePreset === 'dashboard')
    for (const { diffAxes } of Object.values(candidateDistances(candidates))) {
      assert.ok(diffAxes.filter((axis) => axis !== 'mode').length >= 2)
    }
  }
  const light = { brandOverrides: { mode: 'light' } }
  assert.equal(generateCandidateDeltas({ deltas: { c: light } }).b.brandOverrides.mode, 'dark')
  assert.ok(Object.values(generateCandidateDeltas({ deltas: { a: light, b: light, c: light } }))
    .every(({ brandOverrides }) => brandOverrides.mode === 'light'))
})

test('the five widgets share semantic markup and identities between preview and generated Next.js', () => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId, projectRoot } = registry.registerProject({ projectDir: root })
  const data = {
    'widget-pricing-calculator': { plans: [{ name: 'Standard', monthly: 25, yearly: 250 }] },
    'widget-menu-filter': { categories: ['Tea'], items: [{ name: 'Oolong', category: 'Tea' }] },
    'widget-schedule-slots': { slots: [{ weekday: 'Monday', time: '09:00', available: true }] },
    'widget-faq-search': { items: [{ question: 'Opening hours?', answer: 'Nine to five' }] },
    'widget-before-after': { metrics: [{ label: 'Hours', before: 10, after: 3 }] },
  }
  const sections = Object.fromEntries(Object.keys(WIDGET_REGISTRY).map((id) =>
    [id, { id, kind: 'widget', componentId: id, props: data[id], factRefs: [], assetIds: [] }]))
  const composed = await callTool('sitebrew_compose_candidates', {
    projectId, brief: { locale: 'en' }, contentCore: {
      sections, pages: [{ id: 'home', title: 'Studio tools', route: '/', sectionIds: Object.keys(sections) }],
    },
  }, registry)
  assert.equal(composed.ok, true, JSON.stringify(composed.blockers))
  const html = renderPreviewHtml(composed.data.ir)
  for (const id of Object.keys(data)) assert.ok(html.includes('data-sb-widget="' + id + '"'))
  for (const token of ['<fieldset', '<button', '<table', '<details', 'type="search"', '<dl', 'data-sb-value-yearly="250"']) {
    assert.ok(html.includes(token), token)
  }
  assert.match(html, /function handleWidgetEvent/)
  const compiled = await callTool('sitebrew_compile', { projectId, expectedRevision: 1, outputMode: 'static' }, registry)
  assert.equal(compiled.ok, true)
  const { buildRenderTree } = await import(pathToFileURL(join(projectRoot, 'components/sitebrew/render-tree.mjs')))
  const render = buildRenderTree(compiled.data.parityModel.documents[0])
  const flatten = (node) => typeof node === 'string' ? [] : [node, ...node.children.flatMap(flatten)]
  const rendered = render.flatMap(flatten).filter((node) => node.attributes['data-sb-widget'])
  assert.deepEqual(rendered.map((node) => node.attributes['data-sb-widget']), Object.keys(data))
  const renderer = readFileSync(join(root, 'components/sitebrew/SiteRenderer.tsx'), 'utf8')
  assert.doesNotMatch(renderer, /['"]use client|handleWidgetEvent/)
  assert.match(renderer, /<WidgetBoundary/)
  const boundary = readFileSync(join(root, 'components/sitebrew/WidgetBoundary.tsx'), 'utf8')
  assert.match(boundary, /^'use client'/)
  assert.match(boundary, /onClick=\{handleWidgetEvent\} onInput=\{handleWidgetEvent\}/)
}))

test('the shared widget handler changes values and filters without evaluating page data', () => {
  class Element {}
  const handle = runInNewContext('(' + handleWidgetEvent.toString() + ')', { Element })
  const price = { textContent: '25', getAttribute: () => '250' }
  const item = { hidden: false, textContent: 'Open every Monday' }
  const button = { dataset: { sbChoice: 'yearly' }, textContent: 'Yearly', setAttribute: () => {} }
  const widget = { querySelectorAll: (selector) => ({
    'button[data-sb-choice]': [button], '[data-sb-value-yearly]': [price], '[data-sb-search-item]': [item],
  })[selector] ?? [] }
  const target = Object.assign(new Element(), { closest: (selector) => selector === '[data-sb-widget]' ? widget : button,
    value: 'FRIDAY', matches: () => true })
  handle({ target, type: 'click' })
  assert.equal(price.textContent, '250')
  handle({ target, type: 'input' })
  assert.equal(item.hidden, true)
  target.value = 'monday'
  handle({ target, type: 'input' })
  assert.equal(item.hidden, false)
})

test('media priority preserves the real-required boundary for every fallback and escapes SVG labels', () => withTemp(async (root) => {
  const custom = join(root, 'custom')
  mkdirSync(custom)
  const image = (label) => generateBrandSvg({ label })
  writeFileSync(join(root, 'user.svg'), image('User'))
  writeFileSync(join(custom, 'user.svg'), image('Custom ignored'))
  writeFileSync(join(custom, 'custom.svg'), image('Custom'))
  const makeSlot = (id, source = 'user-file', slotType = 'real-required') =>
    ({ id, path: id + '.svg', slotType, source, previewOnly: false, alt: 'Artwork' })
  const assets = { user: makeSlot('user'), custom: makeSlot('custom'), generated: makeSlot('generated'),
    stock: makeSlot('stock'), fallback: makeSlot('fallback'), 'cc0-studio-calm': makeSlot('cc0-studio-calm', 'cc0', 'decorative') }
  const ir = composeSiteIRFromBrief({ projectId: 'media', brief: { assets } })
  const seen = []
  const result = await routeMediaSlots({ ir, projectRoot: root, env: { HIGGSFIELD_DIR: custom },
    aiGenerator: ({ slot }) => {
      seen.push('ai:' + slot.id)
      return slot.id === 'generated' ? { path: slot.path, bytes: Buffer.from(image('Generated')) } : null
    },
    pexelsProvider: ({ slot }) => {
      seen.push('stock:' + slot.id)
      return slot.id === 'stock' ? { path: slot.path, bytes: Buffer.from(image('Stock')) } : null
    },
  })
  const routed = result.ir.assets
  assert.deepEqual(Object.values(routed).map(({ source, previewOnly }) => [source, previewOnly]), [
    ['user-file', false], ['custom-media', true], ['ai-gen', true], ['pexels', true], ['brand-svg', true], ['cc0', false],
  ])
  assert.deepEqual(seen, ['ai:generated', 'ai:stock', 'stock:stock', 'ai:fallback', 'stock:fallback',
    'ai:cc0-studio-calm', 'stock:cc0-studio-calm'])
  assert.equal(assets.fallback.source, 'user-file')
  assert.equal(Object.keys(CC0_PACK).length, 3)
  assert.equal(routed['cc0-studio-calm'].mimeType, 'image/webp')
  assert.equal(routed['cc0-studio-calm'].license, 'CC0-1.0')
  const svg = generateBrandSvg({ motif: 'editorial-grid', label: '<script> & "work" <foreignObject>',
    brand: { colors: { primary: 'url(https://art.test/shape)' } } })
  assert.match(svg, /&lt;script&gt;/)
  assert.doesNotMatch(svg, /<script|<foreignObject|https:|\bhref=/i)
  assert.equal(svg, generateBrandSvg({ motif: 'editorial-grid', label: '<script> & "work" <foreignObject>' }))
}))

test('all six CC0 artworks are lossless WebP and match the asset manifest', () => {
  const manifest = JSON.parse(readFileSync(new URL('../assets/manifest.json', import.meta.url), 'utf8'))
  assert.equal(Object.keys(CC0_WEBP_PACK).length, 6)
  for (const id of Object.keys(CC0_WEBP_PACK)) {
    const { path, bytes, mimeType, license } = readCc0PackAsset(id)
    assert.equal(mimeType, 'image/webp')
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
    assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8L')
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    assert.equal(manifest.files[path], sha256)
    assert.deepEqual(manifest.cc0Pack[path], { sha256, bytes: bytes.length, license })
    assert.equal(license, 'CC0-1.0')
  }
})

function mockProvider(handler) {
  return {
    lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    requestImpl(options, callback) {
      const request = new EventEmitter()
      request.destroy = () => {}
      request.end = (body) => {
        options.lookup(options.hostname, {}, (error, ip, family) => {
          assert.ifError(error)
          assert.equal(ip, '93.184.216.34')
          assert.equal(family, 4)
        })
        assert.equal(options.headers['Accept-Encoding'], 'identity')
        const [statusCode, payload] = handler(options, body)
        const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(JSON.stringify(payload))
        callback(Object.assign(Readable.from([bytes]), { statusCode, headers: {} }))
      }
      return request
    },
  }
}

const providerIR = () => composeSiteIRFromBrief({ projectId: 'media', brief: { assets: {
  picture: { id: 'picture', path: 'picture.jpg', slotType: 'real-required', source: 'user-file',
    previewOnly: false, alt: 'Color workshop' },
} } })

test('built-in OpenAI routes a pinned image with Truth Gate protection and redacts provider failures', () => withTemp(async (projectRoot) => {
  const secret = 'test-openai-private'
  const image = readCc0PackAsset('cc0-studio-calm').bytes
  let reply = [200, { data: [{ b64_json: image.toString('base64') }] }]
  const config = { ir: providerIR(), projectRoot, env: { OPENAI_API_KEY: secret, SITEBREW_AI_IMAGES: '1' },
    ...mockProvider((options, body) => {
      assert.equal(options.hostname, 'api.openai.com')
      assert.equal(options.path, '/v1/images/generations')
      assert.equal(options.method, 'POST')
      assert.equal(options.headers.Authorization, 'Bearer ' + secret)
      assert.equal(options.headers.Host, 'api.openai.com')
      assert.equal(JSON.parse(body).model, 'gpt-image-1')
      return reply
    }) }
  const result = await routeMediaSlots(config)
  const asset = result.ir.assets.picture
  assert.equal(asset.source, 'ai-gen')
  assert.equal(asset.previewOnly, true)
  assert.deepEqual(result.filesToWrite[asset.path], image)
  for (const bad of [[500, { error: secret }], [200, { data: [{ b64_json: Buffer.from(secret).toString('base64') }] }]]) {
    reply = bad
    const fallback = await routeMediaSlots(config)
    assert.equal(fallback.ir.assets.picture.source, 'brand-svg')
    assert.equal(fallback.providerWarnings.length, 1)
    assert.ok(!JSON.stringify(fallback).includes(secret))
  }
}))

test('built-in Pexels pins both requests, preserves credit, and rejects an unlisted image origin', () => withTemp(async (projectRoot) => {
  const image = readCc0PackAsset('cc0-clinic-care').bytes
  const photoUrl = 'https://www.pexels.com/photo/123/'
  let downloadUrl = 'https://images.pexels.com/photos/123/plate.webp'
  const hosts = []
  const config = { ir: providerIR(), projectRoot, env: { PEXELS_API_KEY: 'test-pexels-private' },
    ...mockProvider((options) => {
      hosts.push(options.hostname)
      if (options.hostname === 'images.pexels.com') {
        assert.equal(options.headers.Authorization, undefined)
        return [200, image]
      }
      assert.equal(options.headers.Authorization, 'test-pexels-private')
      assert.match(options.path, /query=Color\+workshop&per_page=1$/)
      return [200, { photos: [{ photographer: 'Studio Artist', url: photoUrl, src: { large: downloadUrl } }] }]
    }) }
  const result = await routeMediaSlots(config)
  assert.deepEqual(hosts, ['api.pexels.com', 'images.pexels.com'])
  assert.equal(result.ir.assets.picture.source, 'pexels')
  assert.equal(result.ir.assets.picture.previewOnly, true)
  assert.deepEqual(result.ir.assets.picture.attribution, { provider: 'pexels', photographer: 'Studio Artist', photoUrl,
    license: 'Pexels License', licenseUrl: 'https://www.pexels.com/license/' })
  for (const url of ['https://evil.example/x.jpg', 'https://127.0.0.1/x.jpg']) {
    downloadUrl = url
    hosts.length = 0
    const blocked = await routeMediaSlots(config)
    assert.deepEqual(hosts, ['api.pexels.com'])
    assert.equal(blocked.providerWarnings[0].code, 'SSRF_BLOCKED')
    assert.equal(blocked.ir.assets.picture.source, 'brand-svg')
    assert.equal(blocked.ir.assets.picture.previewOnly, true)
  }
}))
