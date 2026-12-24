import assert from 'node:assert/strict'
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
import { createGeminiImageProvider, createXaiImageProvider } from '../src/media/providers.mjs'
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
    // Food, care, wellness and professional trades stay light: dark reads as tech there.
    assert.equal(candidates.c.brandOverrides?.mode, archetypePreset === 'restaurant' ? undefined : 'dark')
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
  const compiled = await callTool('sitebrew_compile', { projectId, expectedRevision: 1, outputMode: 'static', acceptDefaultCandidate: true }, registry)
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

test('media waterfall keeps local files first and keeps missing, real and product slots honest', () => withTemp(async (root) => {
  const custom = join(root, 'custom')
  mkdirSync(custom)
  const image = (label) => '<svg xmlns="http://www.w3.org/2000/svg"><title>' + label + '</title></svg>'
  writeFileSync(join(root, 'user.svg'), image('User'))
  writeFileSync(join(custom, 'user.svg'), image('Custom ignored'))
  writeFileSync(join(custom, 'custom.svg'), image('Custom'))
  const makeSlot = (id, slotType = 'real-required') =>
    ({ id, path: id + '.svg', slotType, source: 'user-file', previewOnly: false, alt: 'Artwork' })
  const assets = { user: makeSlot('user'), custom: makeSlot('custom'), generated: makeSlot('generated'),
    stock: makeSlot('stock', 'decorative'), fallback: makeSlot('fallback'), 'product-detail': makeSlot('product-detail', 'decorative'),
    ambient: { ...makeSlot('ambient', 'decorative'), source: 'empty', path: null } }
  const ir = composeSiteIRFromBrief({ projectId: 'media', brief: { assets } })
  const seen = []
  const result = await routeMediaSlots({ ir, projectRoot: root, env: {}, customMediaDir: custom,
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
    ['user-file', false], ['custom-media', true], ['ai-gen', true], ['pexels', false], ['empty', true],
    ['empty', false], ['empty', false],
  ])
  assert.deepEqual(seen, ['ai:generated', 'ai:stock', 'stock:stock', 'ai:fallback', 'ai:product-detail', 'ai:ambient', 'stock:ambient'])
  for (const slot of [routed.fallback, routed['product-detail'], routed.ambient]) {
    assert.equal(slot.path, null)
    assert.equal(slot.mimeType, null)
  }
  assert.equal(Object.keys(result.filesToWrite).length, 3)
  assert.equal(assets.fallback.source, 'user-file')
}))

const imageFixture = readFileSync(new URL('../assets/textures/glass-grain-light.webp', import.meta.url))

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

const providerIR = (slotType = 'real-required') => composeSiteIRFromBrief({ projectId: 'media', brief: { assets: {
  picture: { id: 'picture', path: 'picture.jpg', slotType, source: 'user-file',
    previewOnly: false, alt: 'Color workshop' },
} } })

test('built-in OpenAI routes a pinned image with Truth Gate protection and redacts provider failures', () => withTemp(async (projectRoot) => {
  const secret = 'test-openai-private'
  const image = imageFixture
  let reply = [200, { data: [{ b64_json: image.toString('base64') }] }]
  const config = { ir: providerIR(), projectRoot, env: { OPENAI_API_KEY: secret },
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
    assert.equal(fallback.ir.assets.picture.source, 'empty')
    assert.equal(fallback.providerWarnings.length, 1)
    assert.ok(!JSON.stringify(fallback).includes(secret))
  }
}))

test('built-in Pexels pins both requests, preserves credit, and rejects an unlisted image origin', () => withTemp(async (projectRoot) => {
  const image = imageFixture
  const photoUrl = 'https://www.pexels.com/photo/123/'
  let downloadUrl = 'https://images.pexels.com/photos/123/plate.webp'
  const hosts = []
  const config = { ir: providerIR('decorative'), projectRoot, env: { PEXELS_API_KEY: 'test-pexels-private' },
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
  assert.equal(result.ir.assets.picture.previewOnly, false)
  assert.deepEqual(result.ir.assets.picture.attribution, { provider: 'pexels', photographer: 'Studio Artist', photoUrl,
    license: 'Pexels License', licenseUrl: 'https://www.pexels.com/license/' })
  for (const url of ['https://evil.example/x.jpg', 'https://127.0.0.1/x.jpg']) {
    downloadUrl = url
    hosts.length = 0
    const blocked = await routeMediaSlots(config)
    assert.deepEqual(hosts, ['api.pexels.com'])
    assert.equal(blocked.providerWarnings[0].code, 'SSRF_BLOCKED')
    assert.equal(blocked.ir.assets.picture.source, 'empty')
    assert.equal(blocked.ir.assets.picture.previewOnly, false)
  }
}))

test('Gemini sends its key in the pinned request header and validates inline raster bytes', async () => {
  const apiKey = 'test-gemini-private'
  let bytes = imageFixture
  const provider = createGeminiImageProvider({ apiKey, ...mockProvider((options, body) => {
    assert.equal(options.hostname, 'generativelanguage.googleapis.com')
    assert.match(options.path, /^\/v1beta\/models\/[^?:]+:generateContent$/)
    assert.equal(options.method, 'POST')
    assert.equal(options.headers['x-goog-api-key'], apiKey)
    assert.equal(JSON.parse(body).generationConfig.responseModalities[0], 'IMAGE')
    return [200, { candidates: [{ content: { parts: [{ text: 'image follows' },
      { inlineData: { mimeType: 'image/webp', data: bytes.toString('base64') } }] } }] }]
  }) })
  const { assets, brand } = providerIR()
  assert.deepEqual((await provider({ slot: assets.picture, brand })).bytes, bytes)
  bytes = Buffer.from('not a raster image')
  await assert.rejects(provider({ slot: assets.picture, brand }), { code: 'MEDIA_PROVIDER_INVALID_IMAGE' })
})

test('xAI accepts verified base64 or a pinned CDN URL, without forwarding the API key', async () => {
  const apiKey = 'test-xai-private'
  let payload = { b64_json: imageFixture.toString('base64') }
  const hosts = []
  const provider = createXaiImageProvider({ apiKey, ...mockProvider((options, body) => {
    hosts.push(options.hostname)
    if (options.hostname === 'imgen.x.ai') {
      assert.equal(options.headers.Authorization, undefined)
      return [200, imageFixture]
    }
    assert.equal(options.hostname, 'api.x.ai')
    assert.equal(options.path, '/v1/images/generations')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer ' + apiKey)
    assert.equal(JSON.parse(body).response_format, 'b64_json')
    return [200, { data: [payload] }]
  }) })
  const { assets, brand } = providerIR()
  const request = { slot: assets.picture, brand }
  assert.deepEqual((await provider(request)).bytes, imageFixture)
  payload = { url: 'https://imgen.x.ai/image.webp' }
  assert.deepEqual((await provider(request)).bytes, imageFixture)
  assert.deepEqual(hosts, ['api.x.ai', 'api.x.ai', 'imgen.x.ai'])
  payload = { url: 'https://imgen.x.ai.evil.example/probe.webp' }
  await assert.rejects(provider(request), { code: 'SSRF_BLOCKED' })
  payload = { b64_json: Buffer.from('not a raster image').toString('base64') }
  await assert.rejects(provider(request), { code: 'MEDIA_PROVIDER_INVALID_IMAGE' })
})

test('configured Gemini and xAI follow a failing OpenAI response ahead of stock', () => withTemp(async (projectRoot) => {
  const hosts = []
  const result = await routeMediaSlots({ ir: providerIR('decorative'), projectRoot,
    env: { OPENAI_API_KEY: 'test-openai', GEMINI_API_KEY: 'test-gemini', XAI_API_KEY: 'test-xai', PEXELS_API_KEY: 'test-pexels' },
    ...mockProvider(({ hostname }) => {
      hosts.push(hostname)
      return hostname === 'api.x.ai' ? [200, { data: [{ b64_json: imageFixture.toString('base64') }] }] : [503, {}]
    }),
  })
  assert.deepEqual(hosts, ['api.openai.com', 'generativelanguage.googleapis.com', 'api.x.ai'])
  assert.deepEqual(result.providerWarnings.map(({ code }) => code), ['MEDIA_PROVIDER_FAILED', 'MEDIA_PROVIDER_FAILED'])
  assert.equal(result.ir.assets.picture.source, 'ai-gen')
}))
