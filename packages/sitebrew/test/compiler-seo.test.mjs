import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { compileSiteToNextjs, TARGET_NEXT_VERSION } from '../src/compiler/nextjs.mjs'
import { ogLocale, pageDescription } from '../src/compiler/og-i18n.mjs'
import { buildRenderDocument } from '../src/compiler/render-model.mjs'
import { buildRenderTree } from '../src/compiler/render-tree.mjs'
import { searchReadiness } from '../src/compiler/search-ready.mjs'
import { STATIC_PREVIEW_DIR, staticHtmlPath } from '../src/compiler/static-export.mjs'
import { composeSiteIRFromBrief, resolveCandidate } from '../src/core/ir.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { prepareDeploy } from '../src/deploy/gate.mjs'
import { withTemp } from './helpers.mjs'

const read = (root, path) => readFileSync(join(root, path), 'utf8')

function setupProject(root, briefExtra = {}, coreExtra = {}) {
  const registry = new ProjectRegistry()
  const info = registry.registerProject({ projectDir: root })
  const ir = composeSiteIRFromBrief({
    projectId: info.projectId,
    brief: { brand: { name: '솔빛 공방' }, ...briefExtra },
    contentCore: {
      locale: 'ko',
      headline: '손으로 빚는 도자기',
      ...coreExtra,
    },
  })
  registry.commitRevision({ projectRoot: info.projectRoot, expectedRevision: 0, nextIR: ir })
  return { ...info, registry, expectedRevision: 1, ir }
}

test('TARGET_NEXT_VERSION is 16.5.3 and compiled package.json uses React 19.3.1', () =>
  withTemp((root) => {
    assert.equal(TARGET_NEXT_VERSION, '16.5.3')
    const opts = setupProject(root)
    const result = compileSiteToNextjs({ ...opts, outputMode: 'static' })
    assert.equal(result.ok, true)
    const pkg = JSON.parse(read(root, 'package.json'))
    assert.equal(pkg.dependencies.next, '16.5.3')
    assert.equal(pkg.dependencies.react, '19.3.1')
    assert.equal(pkg.dependencies['react-dom'], '19.3.1')
  }))

test('pageDescription never emits empty or title-identical descriptions and ogLocale maps locales', () => {
  assert.equal(ogLocale('ko'), 'ko_KR')
  assert.equal(ogLocale('en'), 'en_US')
  assert.equal(ogLocale('en-GB'), 'en_GB')
  assert.equal(ogLocale('ja'), 'ja_JP')

  const view = {
    locale: 'ko',
    brand: { name: '솔빛 공방' },
    verifiedFacts: { address: '서울 마포구 월드컵로 1', hours: '평일 10:00-18:00', phone: '02-555-0142' },
  }
  const omitted = pageDescription(view, { title: '솔빛 공방' })
  assert.ok(omitted.length > 0)
  assert.notEqual(omitted.toLowerCase(), '솔빛 공방')
  assert.match(omitted, /서울 마포구 월드컵로 1/)
  assert.match(omitted, /평일 10:00-18:00/)
  assert.match(omitted, /02-555-0142/)

  const sameAsTitle = pageDescription(view, { title: '서비스', description: ' 서비스 ' })
  assert.notEqual(sameAsTitle.trim().toLowerCase(), '서비스')
  assert.match(sameAsTitle, /솔빛 공방 · 서비스/)

  const noFacts = pageDescription({ locale: 'en', brand: { name: 'Solbit' }, verifiedFacts: {} }, { title: 'Solbit' }, 'en')
  assert.ok(noFacts.length > 'Solbit'.length)
  assert.notEqual(noFacts.toLowerCase(), 'solbit')
})

test('OpenGraph and canonical emit completely with and without siteUrl, and searchReadiness includes naver-talk/booking in sameAs', () =>
  withTemp((root) => {
    const facts = {
      address: '서울 마포구 월드컵로 1',
      phone: '02-555-0142',
      email: 'hi@solbit.kr',
      hours: '평일 10:00-18:00',
      'social-instagram': 'https://instagram.com/solbit',
      'kakao-channel': 'https://pf.kakao.com/_ZeUTxl/chat',
      'naver-place': 'https://naver.me/FLEP2ctv',
      'naver-talk': 'https://talk.naver.com/ct/wc1234',
      'naver-booking': 'https://booking.naver.com/booking/12/bizes/99999',
    }
    const { jsonLd } = searchReadiness({ locale: 'ko', brand: { name: '솔빛 공방' }, verifiedFacts: facts }, { siteUrl: 'https://solbit.kr' })
    assert.deepEqual(jsonLd.sameAs, [
      'https://instagram.com/solbit',
      'https://pf.kakao.com/_ZeUTxl',
      'https://booking.naver.com/booking/12/bizes/99999',
      'https://talk.naver.com/ct/wc1234',
      'https://naver.me/FLEP2ctv',
    ])
    for (const forbidden of ['aggregateRating', 'review', 'priceRange', 'geo', 'image']) {
      assert.equal(Object.hasOwn(jsonLd, forbidden), false)
    }

    const optsNoUrl = setupProject(root, {}, {
      verifiedFacts: facts,
      pages: [
        { id: 'home', route: '/', title: '솔빛 공방', sectionIds: ['hero'] },
        { id: 'services', route: '/services', title: '솔빛 공방', description: '솔빛 공방', sectionIds: ['services'] },
      ],
      sections: {
        hero: { id: 'hero', kind: 'block', componentId: 'hero/band', assetIds: [], factRefs: ['address', 'phone', 'hours'], props: { headline: '솔빛 공방' } },
        services: { id: 'services', kind: 'block', componentId: 'features/cards-grid', assetIds: [], factRefs: [], props: { items: [{ title: '도예 체험', description: '기초' }] } },
      },
    })
    const compiledNoUrl = compileSiteToNextjs({ ...optsNoUrl, outputMode: 'static' })
    assert.equal(compiledNoUrl.ok, true)
    const pageNoUrl = read(root, 'app/page.tsx')
    assert.match(pageNoUrl, /rel="canonical" href=\{"\/"\}/)
    assert.match(pageNoUrl, /property="og:title"/)
    assert.match(pageNoUrl, /property="og:description"/)
    assert.match(pageNoUrl, /property="og:type" content="website"/)
    assert.match(pageNoUrl, /property="og:locale" content=\{"ko_KR"\}/)
    assert.match(pageNoUrl, /property="og:url" content=\{"\/"\}/)
    assert.match(pageNoUrl, /property="og:image" content="\/og-card\.svg"/)
    const staticHomeNoUrl = read(root, join(STATIC_PREVIEW_DIR, 'index.html'))
    assert.match(staticHomeNoUrl, /<meta name="description" content="[^"]+">/)
    assert.match(staticHomeNoUrl, /<meta property="og:type" content="website">/)
    assert.match(staticHomeNoUrl, /<meta property="og:locale" content="ko_KR">/)
    assert.match(staticHomeNoUrl, /<meta property="og:url" content="\/">/)
    assert.match(staticHomeNoUrl, /<meta property="og:image" content="\/og-card\.svg">/)
  }))

test('render-tree guarantees sequential headings (no h1->h3 skip) and alt on every img', () => {
  const tree = buildRenderTree({
    candidateId: 'a',
    locale: 'ko',
    brandName: '솔빛 공방',
    mode: 'light',
    page: { id: 'home', route: '/', title: '솔빛 공방' },
    header: { id: 'header', kind: 'block', componentId: 'header', props: {}, assets: [], facts: {} },
    footer: { id: 'footer', kind: 'block', componentId: 'footer', props: {}, assets: [], facts: {} },
    sections: [
      { id: 'hero', kind: 'block', componentId: 'hero/band', props: { headline: '솔빛 공방' },
        assets: [{ id: 'a1', source: 'user-file', path: 'x.jpg', slotType: 'decorative' }], facts: {} },
      { id: 'services', kind: 'block', componentId: 'features/cards-grid',
        props: { items: [{ title: '원데이 클래스', description: '90분 수업' }] }, assets: [], facts: {} },
    ],
    navLinks: [{ route: '/', label: '홈', active: true }, { route: '/services', label: '수업', active: false }],
    labels: { nav: '주 메뉴', emptyMedia: {} },
  })
  const tags = []
  const imgs = []
  const walk = (node) => {
    if (typeof node === 'string') return
    tags.push(node.tag)
    if (node.tag === 'img') imgs.push(node)
    node.children.forEach(walk)
  }
  tree.forEach(walk)
  for (const landmark of ['header', 'nav', 'main', 'footer']) assert.ok(tags.includes(landmark), landmark)
  const headings = tags.filter((t) => /^h[1-6]$/.test(t)).map((t) => Number(t[1]))
  assert.equal(headings.filter((l) => l === 1).length, 1)
  assert.ok(!headings.some((lvl, i) => i > 0 && lvl > headings[i - 1] + 1), 'heading skipped: ' + JSON.stringify(headings))
  assert.equal(imgs.length, 1)
  assert.equal(imgs[0].attributes.alt, '')
})

test('static compile emits self-contained .sitebrew/static-preview/ outside fileOwnership and clean on server compile', () =>
  withTemp((root) => {
    mkdirSync(join(root, 'photos'))
    writeFileSync(join(root, 'photos/studio.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"/>')
    const opts = setupProject(root, {}, {
      pages: [
        { id: 'home', route: '/', title: '솔빛 공방', sectionIds: ['hero'] },
        { id: 'services', route: '/services', title: '수업 안내', sectionIds: ['services'] },
        { id: 'contact', route: '/contact', title: '오시는 길', sectionIds: ['contact'] },
      ],
      sections: {
        hero: { id: 'hero', kind: 'block', componentId: 'hero/band', assetIds: ['studio'], factRefs: ['address', 'phone', 'hours'], props: { headline: '솔빛 공방' } },
        services: { id: 'services', kind: 'block', componentId: 'features/cards-grid', assetIds: [], factRefs: [], props: { title: '프로그램', items: [{ title: '물레', description: '기초' }] } },
        contact: { id: 'contact', kind: 'block', componentId: 'contact/split-form', assetIds: [], factRefs: ['address', 'phone'], props: { title: '문의' } },
      },
      assets: {
        studio: { id: 'studio', slotType: 'real-required', source: 'user-file', path: 'photos/studio.svg', alt: '공방 내부', previewOnly: false },
      },
      verifiedFacts: {
        address: '서울 마포구 월드컵로 1',
        phone: '02-555-0142',
        email: 'hi@solbit.kr',
        hours: '평일 10:00-18:00',
        'social-instagram': 'https://instagram.com/solbit',
        'kakao-channel': 'https://pf.kakao.com/_ZeUTxl/chat',
        'naver-place': 'https://naver.me/FLEP2ctv',
      },
    })

    const staticResult = compileSiteToNextjs({ ...opts, outputMode: 'static', siteUrl: 'https://solbit.kr' })
    assert.equal(staticResult.ok, true)
    assert.equal(staticHtmlPath('/'), 'index.html')
    assert.equal(staticHtmlPath('/services'), 'services.html')
    assert.equal(staticHtmlPath('/contact'), 'contact.html')

    for (const rel of ['index.html', 'services.html', 'contact.html', 'styles.css', 'robots.txt', 'sitemap.xml', 'og-card.svg', 'textures/glass-grain-light.webp', 'media/photos/studio.svg']) {
      assert.ok(existsSync(join(root, STATIC_PREVIEW_DIR, rel)), 'missing static preview file: ' + rel)
    }

    const robots = read(root, join(STATIC_PREVIEW_DIR, 'robots.txt'))
    assert.match(robots, /^User-agent: \*\nAllow: \/\nSitemap: https:\/\/solbit\.kr\/sitemap\.xml\n$/)
    const sitemap = read(root, join(STATIC_PREVIEW_DIR, 'sitemap.xml'))
    assert.match(sitemap, /<loc>https:\/\/solbit\.kr\/<\/loc>/)
    assert.match(sitemap, /<loc>https:\/\/solbit\.kr\/services<\/loc>/)
    assert.match(sitemap, /<loc>https:\/\/solbit\.kr\/contact<\/loc>/)

    const indexHtml = read(root, join(STATIC_PREVIEW_DIR, 'index.html'))
    assert.match(indexHtml, /<html lang="ko"/)
    assert.match(indexHtml, /<meta name="viewport" content="width=device-width, initial-scale=1">/)
    assert.match(indexHtml, /<link rel="canonical" href="https:\/\/solbit\.kr\/">/)
    assert.match(indexHtml, /<meta property="og:title" content="솔빛 공방">/)
    assert.match(indexHtml, /<meta property="og:description" content="[^"]+">/)
    assert.match(indexHtml, /<meta property="og:type" content="website">/)
    assert.match(indexHtml, /<meta property="og:locale" content="ko_KR">/)
    assert.match(indexHtml, /<meta property="og:url" content="https:\/\/solbit\.kr\/">/)
    assert.match(indexHtml, /<meta property="og:image" content="https:\/\/solbit\.kr\/og-card\.svg">/)
    assert.match(indexHtml, /<script type="application\/ld\+json">/)
    assert.match(indexHtml, /<header\b/)
    assert.match(indexHtml, /<nav\b/)
    assert.match(indexHtml, /<main\b/)
    assert.match(indexHtml, /<footer\b/)

    const { manifest } = opts.registry.readProject(root)
    assert.equal(Object.keys(manifest.fileOwnership).some((path) => path.includes('.sitebrew')), false)
    assert.equal(manifest.compilation.files.some((path) => path.includes('.sitebrew')), false)
    const prepared = prepareDeploy({ projectRoot: root, projectId: opts.projectId, target: 'cloudflare-pages', visibility: 'production', expectedRevision: 2, registry: opts.registry })
    assert.equal(prepared.ok, true, JSON.stringify(prepared.blockers))

    const serverResult = compileSiteToNextjs({ ...opts, expectedRevision: 2, outputMode: 'server', nodeVersion: '24.13.0' })
    assert.equal(serverResult.ok, true)
    assert.equal(existsSync(join(root, STATIC_PREVIEW_DIR)), false)
  }))

test('multilingual design sites emit per-locale Next.js layouts, per-locale static scripts and locale-accurate piece labels', () =>
  withTemp((root) => {
    const html = '<main><h1>{{brand.name}}</h1><p>{{facts.phone}}</p><ul data-sb-piece="hours-week"></ul><div data-sb-piece="open-now"></div></main>'
    const opts = setupProject(root, {}, {
      locales: ['ko', 'en'],
      verifiedFacts: {
        hours: '매일 09:00 – 18:00',
        phone: '02-555-0142',
        timezone: 'Asia/Seoul',
      },
      candidates: {
        a: { design: { pages: { '/': html }, css: 'h1{color:red}', fonts: ['Gowun Batang'] } },
      },
    })
    const view = resolveCandidate(opts.ir, 'a')
    const koDoc = buildRenderDocument(view, '/', { locale: 'ko' })
    const enDoc = buildRenderDocument(view, '/', { locale: 'en' })
    assert.equal(koDoc.design.runtime.locale, 'ko')
    assert.equal(enDoc.design.runtime.locale, 'en')
    assert.match(JSON.stringify(koDoc.design.tree), /월요일/)
    assert.match(JSON.stringify(enDoc.design.tree), /Monday/)

    const result = compileSiteToNextjs({ ...opts, outputMode: 'static', siteUrl: 'https://solbit.kr' })
    assert.equal(result.ok, true)
    assert.equal(existsSync(join(root, 'app/layout.tsx')), false)
    assert.equal(existsSync(join(root, 'app/page.tsx')), false)
    const koLayout = read(root, 'app/(ko)/layout.tsx')
    const enLayout = read(root, 'app/en/layout.tsx')
    assert.match(koLayout, /import '\.\.\/utilities\.css'/)
    assert.match(koLayout, /import '\.\.\/globals\.css'/)
    assert.match(koLayout, /<html lang=\{"ko"\}>/)
    assert.match(koLayout, /Gowun\+Batang/)
    assert.match(enLayout, /import '\.\.\/utilities\.css'/)
    assert.match(enLayout, /import '\.\.\/globals\.css'/)
    assert.match(enLayout, /<html lang=\{"en"\}>/)
    assert.match(enLayout, /Gowun\+Batang/)
    assert.doesNotMatch(koLayout, /BEFORE_PAINT_THEME_SCRIPT|initialThemeAttr/)
    assert.doesNotMatch(enLayout, /BEFORE_PAINT_THEME_SCRIPT|initialThemeAttr/)
    assert.match(koLayout, /"ko"|지금 영업 중/)
    assert.match(enLayout, /"en"|Open now/)
    assert.ok(existsSync(join(root, 'app/(ko)/page.tsx')))
    assert.doesNotMatch(read(root, 'app/en/page.tsx'), /<div lang=/)

    const koStatic = read(root, join(STATIC_PREVIEW_DIR, 'index.html'))
    const enStatic = read(root, join(STATIC_PREVIEW_DIR, 'en.html'))
    assert.match(koStatic, /<html lang="ko">/)
    assert.match(enStatic, /<html lang="en">/)
    assert.match(koStatic, /지금 영업 중/)
    assert.match(enStatic, /Open now/)
  }))
