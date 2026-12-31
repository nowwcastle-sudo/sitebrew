import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { callTool } from '../src/cli/facade.mjs'
import { compileSiteToNextjs } from '../src/compiler/nextjs.mjs'
import { buildRenderDocument } from '../src/compiler/render-model.mjs'
import { analyzeOwnershipConflicts } from '../src/compiler/ownership.mjs'
import { BEFORE_PAINT_THEME_SCRIPT, THEME_TOGGLE_RUNTIME_SCRIPT } from '../src/compiler/theme-script.mjs'
import { resolveCandidate } from '../src/core/ir.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { resolveDesignTokens, resolveFontLinks } from '../src/core/tokens.mjs'
import { renderPreviewHtml } from '../src/studio/shell.mjs'
import { composeArgs, multiPageArgs, withTemp } from './helpers.mjs'

// A site with a working contact form must publish a privacy policy (개인정보 보호법 제30조).
const withPrivacyPage = (projectId) => {
  const args = multiPageArgs(projectId)
  args.contentCore.pages.push({ id: 'privacy', route: '/privacy', title: '개인정보처리방침', sectionIds: ['privacy'], legal: true })
  args.contentCore.sections.privacy = { id: 'privacy', kind: 'block', componentId: 'content/editorial', assetIds: [], factRefs: [],
    props: { headline: '개인정보처리방침', body: '문의 내용은 답변을 위해서만 쓰고 1년 뒤 삭제합니다.' } }
  return args
}

async function project(root, input = composeArgs) {
  const registry = new ProjectRegistry()
  const { projectId, projectRoot } = registry.registerProject({ projectDir: root })
  const composed = await callTool('sitebrew_compose_candidates', input(projectId), registry)
  assert.equal(composed.ok, true, JSON.stringify(composed.blockers))
  return { registry, projectRoot, projectId, expectedRevision: 1, ir: composed.data.ir }
}

test('static deliver omits empty media and collapses the hero to an editorial layout', () => withTemp(async (root) => {
  const opts = await project(root, multiPageArgs)
  assert.equal(opts.ir.assets.workshop.source, 'empty')
  assert.match(renderPreviewHtml(opts.ir), /data-sb-empty-media="true"[^>]+data-sb-slot-type="real-required"/)
  const result = compileSiteToNextjs({ ...opts, outputMode: 'static' })
  assert.equal(result.ok, true)
  const home = result.data.parityModel.documents.find((document) => document.page.route === '/')
  assert.deepEqual(home.sections[0].assets, [])
  const { buildRenderTree } = await import(pathToFileURL(join(root, 'components/sitebrew/render-tree.mjs')))
  const body = JSON.stringify(buildRenderTree(home))
  assert.match(body, /hero\/editorial-statement/)
  assert.doesNotMatch(body, /sb-media-empty|sb-open-media-guide|실제 제품\/현장|공방 내부|hero-aside/)
  assert.equal(existsSync(join(root, 'public/media/photos/workshop.svg')), false)
}))

test('preview and compiled Next.js share routes, DOM identities, theme, facts and accessible form descriptors',
  async () => withTemp(async (root) => {
    mkdirSync(join(root, 'photos'))
    writeFileSync(join(root, 'photos/workshop.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>')
    const opts = await project(root, withPrivacyPage)
    const { ir, registry } = opts
    const result = compileSiteToNextjs({ ...opts, outputMode: 'static', nodeVersion: '22.12.0' })
    assert.equal(result.ok, true)
    assert.equal(result.data.revision, 2)
    assert.deepEqual(result.data.routes, ['/', '/pricing', '/contact', '/privacy', '/en', '/en/pricing', '/en/contact', '/en/privacy'])
    const read = (path) => readFileSync(join(root, path), 'utf8')
    const docs = JSON.parse(read('lib/site-model.json'))
    const tree = await import('../src/compiler/render-tree.mjs')
    const ids = (node) => typeof node === 'string' ? [] :
      [node.attributes, ...node.children.flatMap(ids)]
    for (const { alternates, ...doc } of docs.filter(({ locale }) => locale === 'ko')) {
      const route = doc.page.route
      assert.equal(alternates.ko, route)
      assert.deepEqual(doc, buildRenderDocument(resolveCandidate(ir, 'a'), route))
      const html = renderPreviewHtml(ir, { candidateId: 'a', route })
      assert.ok(html.startsWith('<!doctype html>'))
      assert.ok(html.includes('<title>' + doc.page.title + '</title>'))
      assert.ok(html.includes(read('app/globals.css')))
      assert.deepEqual(doc.navLinks.map(({ label }) => label), ['솔빛 공방', 'Workshop pricing', '문의', '개인정보처리방침'])
      assert.equal(doc.navLinks.find(({ active }) => active).route, route)
      assert.ok(html.includes('href="/preview/a/pricing"'))
      for (const attributes of tree.buildRenderTree(doc).flatMap(ids)) {
        const identity = Object.entries(attributes)
          .filter(([key]) => ['data-sb-page', 'data-sb-section', 'data-sb-component', 'data-sb-element'].includes(key))
          .map(([key, value]) => key + '="' + value + '"').join(' ')
        assert.ok(html.includes(identity), identity)
      }
      assert.doesNotMatch(html, /<form[^>]*action="mailto:/i)
      const routeFile = route === '/' ? 'app/(ko)/page.tsx' : 'app/(ko)' + route + '/page.tsx'
      assert.match(read(routeFile), /export const metadata/)
    }
    const home = renderPreviewHtml(ir, { route: '/' })
    assert.equal(existsSync(join(root, 'app/layout.tsx')), false)
    const koLayout = read('app/(ko)/layout.tsx')
    const enLayout = read('app/en/layout.tsx')
    assert.match(home, /<html[^>]+data-sb-theme="light"/)
    assert.match(home, /type="button" data-sb-theme-toggle="true"/)
    assert.match(koLayout, /import '\.\.\/utilities\.css'/)
    assert.match(koLayout, /import '\.\.\/globals\.css'/)
    assert.match(koLayout, /<html lang=\{"ko"\}/)
    assert.match(enLayout, /import '\.\.\/utilities\.css'/)
    assert.match(enLayout, /import '\.\.\/globals.css'/)
    assert.match(enLayout, /<html lang=\{"en"\}/)
    for (const layout of [koLayout, enLayout]) {
      assert.match(layout, /\.\.\.initialThemeAttr\} suppressHydrationWarning/)
      assert.match(layout, /<head>[\s\S]*<script dangerouslySetInnerHTML/)
    }
    assert.doesNotMatch(read('app/en/page.tsx'), /<div lang=/)
    assert.match(read('components/sitebrew/ThemeToggle.tsx'), /^'use client'/)
    assert.doesNotMatch(read('components/sitebrew/SiteRenderer.tsx'), /['"]use client/)
    const fonts = resolveFontLinks(resolveDesignTokens(resolveCandidate(ir)))
    assert.ok(fonts.length)
    for (const href of fonts) {
      assert.ok(home.includes('<link rel="stylesheet" href="' + href.replaceAll('&', '&amp;') + '">'))
      assert.ok(koLayout.includes(href))
      assert.ok(enLayout.includes(href))
    }
    assert.doesNotMatch(read('app/globals.css'), /@import|url\(\s*['"]?https?:/i)
    for (const path of ['heroes', 'sections', 'chrome', 'index']) {
      assert.equal(read('components/sitebrew/topologies/' + path + '.mjs'),
        readFileSync(new URL('../src/compiler/topologies/' + path + '.mjs', import.meta.url), 'utf8'))
    }
    for (const mode of ['light', 'dark']) {
      const texture = 'textures/glass-grain-' + mode + '.webp'
      assert.deepEqual(readFileSync(join(root, 'public', texture)), readFileSync(new URL('../assets/' + texture, import.meta.url)))
    }
    assert.doesNotMatch(home, /PREVIEW ONLY/)
    assert.match(home, /src="\/media\/photos\/workshop.svg"/)
    assert.match(home, /10:00–18:00/)
    assert.deepEqual(docs[0].sections[0].facts, { hours: '10:00–18:00' })
    const withMissing = resolveCandidate(ir, 'a')
    withMissing.sections.hero.factRefs.push('unverified')
    assert.deepEqual(buildRenderDocument(withMissing).sections[0].facts, { hours: '10:00–18:00' })
    assert.deepEqual(docs[1].sections[0].facts, { price: 0 })
    const contact = renderPreviewHtml(ir, { route: '/contact' })
    assert.match(contact, /href="mailto:hello@solbit.test"/)
    assert.match(contact, /<form[^>]*action="https:\/\/formspree.io\/f\/workshop"/)
    assert.match(contact, /aria-live="polite"/)
    assert.match(read('next.config.mjs'), /output: 'export'.*unoptimized: true/)
    assert.match(read('app/globals.css'), /word-break: keep-all/)
    assert.deepEqual(result.data.parityModel.documents, docs)
    assert.equal(read('public/media/photos/workshop.svg'), read('photos/workshop.svg'))
    assert.equal(read('components/sitebrew/render-tree.mjs'),
      readFileSync(new URL('../src/compiler/render-tree.mjs', import.meta.url), 'utf8'))
    assert.deepEqual(registry.readProject(root).manifest.handoff.optbrew, {
      siteDir: '.', locale: 'ko', locales: ['ko', 'en'], routes: result.data.routes,
      brandEntity: { name: '솔빛 공방', archetypePreset: 'general' },
      verifiedFacts: ir.verifiedFacts, readyForAudit: true, truthGatePassed: true,
    })
    assert.throws(() => buildRenderDocument(resolveCandidate(ir), '/missing'), { code: 'INVALID_ROUTE' })
    assert.throws(() => resolveDesignTokens({ ...resolveCandidate(ir), brand: { colors: { primary: 'red; color: blue' } } }),
      { code: 'INVALID_INPUT' })
  }))

test('theme boots before paint and the keyboard shortcut skips editable fields', () => {
  const target = () => {
    const listeners = new Map()
    return { addEventListener: (type, listener) => listeners.set(type, listener),
      emit: (type, event = {}) => listeners.get(type)(event) }
  }
  const button = target()
  let pressed
  button.setAttribute = (attribute, value) => { if (attribute === 'aria-pressed') pressed = value }
  const dataset = { sbTheme: 'light' }
  const document = { ...target(), documentElement: { dataset }, querySelector: () => button }
  const items = new Map([['sb-theme', 'dark']])
  const localStorage = { getItem: (key) => items.get(key), setItem: (key, value) => items.set(key, value) }
  const ctx = { document, localStorage, matchMedia: () => ({ ...target(), matches: false }), AbortController }
  assert.ok(BEFORE_PAINT_THEME_SCRIPT.split('\n').length <= 12)
  assert.ok(THEME_TOGGLE_RUNTIME_SCRIPT.split('\n').length <= 25)
  assert.doesNotThrow(() => runInNewContext(BEFORE_PAINT_THEME_SCRIPT, { document, get localStorage() { throw new Error() } }))
  assert.equal(dataset.sbTheme, 'light')
  runInNewContext(BEFORE_PAINT_THEME_SCRIPT, ctx)
  assert.equal(dataset.sbTheme, 'dark')
  runInNewContext(THEME_TOGGLE_RUNTIME_SCRIPT, ctx)
  assert.equal(pressed, 'true')
  document.emit('keydown', { key: 'd', target: { closest: () => ({}) } })
  assert.equal(dataset.sbTheme, 'dark')
  document.emit('keydown', { key: 'D', target: { closest: () => null } })
  assert.deepEqual([dataset.sbTheme, items.get('sb-theme'), pressed], ['light', 'light', 'false'])
  localStorage.setItem = () => { throw new Error() }
  assert.doesNotThrow(() => button.emit('click'))
  assert.deepEqual([dataset.sbTheme, pressed], ['dark', 'true'])
})

test('compile checks Node and detects all output collisions before writing; intact output can be recompiled and undone',
  async (t) => withTemp(async (root) => {
    const opts = await project(root)
    const read = (path) => readFileSync(join(root, path), 'utf8')
    const manifestPath = '.sitebrew/project.json'
    const before = read(manifestPath)
    const compile = (expectedRevision, outputMode = 'static', nodeVersion = '24.13.0') =>
      compileSiteToNextjs({ ...opts, expectedRevision, outputMode, nodeVersion })
    const gated = compile(1, 'server', '22.12.0')
    assert.equal(gated.ok, false)
    assert.equal(gated.blockers[0].code, 'SERVER_REQUIRES_NODE_24_13')
    assert.equal(read(manifestPath), before)
    assert.equal(existsSync(join(root, 'app')), false)

    writeFileSync(join(root, 'package.json'), '{}')
    assert.throws(() => compile(1), (error) => error.code === 'FILE_OWNERSHIP_CONFLICT' &&
      error.details.conflicts.some(({ path, reason }) => path === 'package.json' && reason === 'unowned'))
    assert.equal(read(manifestPath), before)
    for (const owner of ['user', 'custom']) {
      const marked = JSON.parse(before)
      marked.fileOwnership['package.json'] = { owner, sha256: '0'.repeat(64) }
      assert.throws(() => analyzeOwnershipConflicts({ projectRoot: root, manifest: marked, files: { 'package.json': '' } }),
        (error) => error.code === 'FILE_OWNERSHIP_CONFLICT' && error.details.conflicts[0].reason === owner)
    }

    // Use a separate registered root so the unowned file above stays intact.
    const clean = join(root, 'clean')
    mkdirSync(clean)
    const cleanOpts = await project(clean)
    const fresh = (expectedRevision, outputMode) =>
      compileSiteToNextjs({ ...cleanOpts, expectedRevision, outputMode, nodeVersion: '24.13.0' })
    assert.equal(fresh(1, 'static').data.revision, 2)
    assert.equal(fresh(2, 'server').data.revision, 3)
    assert.equal(cleanOpts.registry.readProject(clean).manifest.outputMode, 'server')
    assert.doesNotMatch(read('clean/next.config.mjs'), /output:/)
    const started = performance.now()
    const restored = cleanOpts.registry.undoRevision({ projectRoot: clean, expectedRevision: 3 })
    assert.equal(restored.manifest.outputMode, 'static')
    assert.equal(restored.ir.revision, 4)
    t.diagnostic('Compiled output rollback: ' + Math.round(performance.now() - started) + ' ms')
    assert.match(read('clean/next.config.mjs'), /output: 'export'/)
    writeFileSync(join(clean, 'app/page.tsx'), '// Local edit\n')
    assert.throws(() => fresh(4, 'static'), (error) => error.code === 'FILE_OWNERSHIP_CONFLICT' &&
      error.details.conflicts.some(({ path, reason }) => path === 'app/page.tsx' && reason === 'hash_drift'))
    assert.equal(read('clean/app/page.tsx'), '// Local edit\n')
    assert.equal(cleanOpts.registry.readProject(clean).ir.revision, 4)
  }))
