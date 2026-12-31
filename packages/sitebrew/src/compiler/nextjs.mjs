import { readFileSync, readdirSync } from 'node:fs'
import { validateSiteIR, resolveCandidate } from '../core/ir.mjs'
import { mediaType, readMediaAsset } from '../core/media.mjs'
import { isSafeRelativePath, readLocalInputFile } from '../core/safe-path.mjs'
import { checkL2Source, isCustomComponentPath, resolveL2Assets } from '../core/l2-source.mjs'
import { errorWithCode, projectRegistry } from '../core/project.mjs'
import { buildThemeCss, catalogFamilies, resolveDesignTokens, resolveFontLinks } from '../core/tokens.mjs'
import { runTruthGate } from '../core/truth.mjs'
import { analyzeOwnershipConflicts } from './ownership.mjs'
import { buildRenderDocument } from './render-model.mjs'
import { designAttributes } from './render-tree.mjs'
import { escapeStyleText } from '../design/css.mjs'
import { DESIGN_RESET_CSS, designHead } from '../design/head.mjs'
import { canonicalSiteUrl, localizedRoute, ogAndCrawlFiles, ogLocale, optbrewHandoff, pageDescription, routeHref } from './og-i18n.mjs'
import { formStatus } from '../core/form-status.mjs'
import { formFiles } from './forms.mjs'
import { launchAddonManifest, validateLaunchAddonPreflight } from './launch-addon.mjs'
import { BEFORE_PAINT_THEME_SCRIPT } from './theme-script.mjs'
import { jsonLdText, searchReadiness } from './search-ready.mjs'
import { FONT_CSS, usedWeights } from './font-host.mjs'
import { buildStaticPreviewFiles, clearStaticPreview, writeStaticPreview } from './static-export.mjs'

export const TARGET_NEXT_VERSION = '16.5.3'

const json = (value) => JSON.stringify(value, null, 2) + '\n'

const themeToggle = `'use client'

import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { bindThemeToggle } from './theme-script.mjs'

export default function ThemeToggle({ attributes, children }: {
  attributes: Record<string, string | boolean | number>; children: ReactNode
}) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => bindThemeToggle(button.current), [])
  return <button ref={button} {...attributes}>{children}</button>
}
`

const widgetBoundary = `'use client'

import type { ReactNode } from 'react'
import { handleWidgetEvent } from './widgets.mjs'

export default function WidgetBoundary({ attributes, children }: {
  attributes: Record<string, string | boolean | number>; children: ReactNode
}) {
  return <div {...attributes} onClick={handleWidgetEvent} onInput={handleWidgetEvent}>{children}</div>
}
`

const renderer = (hasForm, hasCustom) => `
import { createElement } from 'react'
import type { ReactNode } from 'react'
import { buildRenderTree, mediaUrl } from './render-tree.mjs'
import { nodeHtml } from './node-html.mjs'
import ThemeToggle from './ThemeToggle'
import WidgetBoundary from './WidgetBoundary'
import type siteModel from '@/lib/site-model.json'
${hasCustom ? "import CustomModule from './custom-registry'\n" : ''}
${hasForm ? "import ContactForm, { type SubmitConfig } from './ContactForm'\n" : ''}
type Document = ${hasForm ? "Omit<(typeof siteModel)[number], 'submitForm'> & { submitForm: SubmitConfig | null }" : '(typeof siteModel)[number]'}

type ElementNode = { tag: string; attributes: Record<string, string | boolean | number>; children: Node[] }
type Node = string | ElementNode

export default function SiteRenderer({ document, basePath }: { document: Document; basePath: string }) {
  function render(node: Node, key: number): ReactNode {
    if (typeof node === 'string') return node
    ${hasCustom ? "const id = node.attributes['data-sb-l2-module']\n" +
      "    if (typeof id === 'string') return <div key={key} {...node.attributes}><CustomModule id={id}>{node.children.map(render)}</CustomModule></div>\n    " : ''}
    ${hasForm ? "if (node.tag === 'form' && node.attributes['data-sb-provider'] && document.submitForm) {\n" +
      "      const status = node.children.at(-1) as ElementNode\n" +
      "      const submit = node.children.at(-2) as ElementNode\n" +
      "      return <ContactForm key={key} config={document.submitForm} attributes={node.attributes}\n" +
      "        submitAttributes={submit.attributes} statusAttributes={status.attributes}>\n" +
      "        {node.children.slice(0, -2).map(render)}\n" +
      "      </ContactForm>\n    }\n    " : ''}const props = { ...node.attributes, key }
    const children = node.children.map(render)
    if ('data-sb-theme-toggle' in node.attributes) return <ThemeToggle key={key} attributes={node.attributes}>{children}</ThemeToggle>
    if ('data-sb-widget' in node.attributes) return <WidgetBoundary key={key} attributes={node.attributes}>{children}</WidgetBoundary>
    // A built-in piece is finished by the page script before React hydrates, so React must leave its children alone.
    if ('data-sb-piece' in node.attributes) return createElement(node.tag, { ...props, suppressHydrationWarning: true, dangerouslySetInnerHTML: { __html: node.children.map(nodeHtml).join('') } })
    return createElement(node.tag, props, ...children)
  }

  return <>{(buildRenderTree(document, {
    routeUrl: (route: string) => basePath + route,
    assetUrl: (path: string) => basePath + mediaUrl(path),
  }) as Node[]).map(render)}</>
}
`

function pageFile(route, prefixSegments = []) {
  const segments = route === '/' ? [] : route.slice(1).split('/')
  if (segments.some((part) => !/^[\p{L}\p{N}-][\p{L}\p{N}._~-]*$/u.test(part) || !isSafeRelativePath(part))) {
    throw errorWithCode('INVALID_ROUTE', 'Next.js output requires literal route segments.', { route })
  }
  return ['app', ...prefixSegments, ...segments, 'page.tsx'].join('/')
}

// Next's metadata field for the search-console ownership tags (they must sit in <head>, which this field guarantees).
const verificationMetadata = ({ google, naver } = {}) => google || naver
  ? { verification: { ...(google ? { google } : {}), ...(naver ? { other: { 'naver-site-verification': naver } } : {}) } } : {}

function sourceFiles(view, documents, css, outputMode, siteUrl, custom, tokens, search, hostedFonts) {
  const isStatic = outputMode === 'static'
  const basePath = siteUrl ? new URL(siteUrl).pathname.replace(/\/$/, '') : ''
  const locales = [...new Set(documents.map(({ locale }) => locale))]
  const multiLocale = locales.length > 1
  const primary = view.locale
  const gone = new Set([...(hostedFonts?.hostedLinks ?? []), ...(hostedFonts?.droppedLinks ?? [])])
  const textures = ['light', 'dark'].map((mode) => 'glass-grain-' + mode + '.webp')
  const grainCss = ':root {' + ['light', 'dark'].map((mode, index) =>
    '--sb-grain-' + mode + ': url(' + JSON.stringify(basePath + '/textures/' + textures[index]) + ');').join(' ') + '}'
  const topologies = new URL('./topologies/', import.meta.url)
  const fontsFor = (designObj) => {
    const allFonts = designObj ? designObj.fonts : resolveFontLinks(tokens)
    // Hosted families are served from the site itself; a family that could not be fetched keeps its CDN link.
    return hostedFonts?.css ? [basePath + '/' + FONT_CSS.replace(/^public\//, ''), ...allFonts.filter((link) => !gone.has(link))] : allFonts
  }
  const renderLayout = ({ locale, mainDoc, designObj, fontLinksList, cssPrefix }) => {
    const main = mainDoc.page
    const mainDescription = pageDescription(view, main, locale)
    const meta = JSON.stringify({ title: main.title, description: mainDescription, ...verificationMetadata(search.verification) })
    const fontsJson = JSON.stringify(fontLinksList)
    const langJson = JSON.stringify(locale)
    return designObj ? `import type { ReactNode } from 'react'
import '${cssPrefix}utilities.css'
import '${cssPrefix}globals.css'

export const metadata = ${meta}
const fontLinks: string[] = ${fontsJson}

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang={${langJson}}>
    <head>
      {fontLinks.map((href) => <link key={href} rel="stylesheet" href={href} />)}
      <style>{${JSON.stringify(escapeStyleText(designObj.css))}}</style>
    </head>
    <body>{children}<script dangerouslySetInnerHTML={{ __html: ${JSON.stringify(designObj.script)} }} /></body>
  </html>
}
` : `import type { ReactNode } from 'react'
import '${cssPrefix}utilities.css'
import '${cssPrefix}globals.css'

export const metadata = ${meta}
const initialThemeAttr = ${JSON.stringify(tokens.mode === 'system' ? {} : { 'data-sb-theme': tokens.mode })}
const fontLinks: string[] = ${fontsJson}

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang={${langJson}} {...initialThemeAttr} suppressHydrationWarning>
    <head>
      <script dangerouslySetInnerHTML={{ __html: ${JSON.stringify(BEFORE_PAINT_THEME_SCRIPT)} }} />
      {fontLinks.map((href) => <link key={href} rel="stylesheet" href={href} />)}
      <style>{${JSON.stringify(escapeStyleText(grainCss))}}</style>
    </head>
    <body className="sb-body" {...${JSON.stringify(designAttributes(mainDoc))}}>{children}</body>
  </html>
}
`
  }
  const layoutFiles = {}
  if (multiLocale) {
    for (const loc of locales) {
      const locDocs = documents.filter((doc) => doc.locale === loc)
      const locMainDoc = locDocs.find(({ page }) => page.route === localizedRoute('/', loc, primary)) ?? locDocs[0]
      const locDesign = locDocs.every(({ design: item }) => item) ? designHead(locMainDoc.design) : null
      const layoutPath = loc === primary ? `app/(${primary})/layout.tsx` : `app/${loc}/layout.tsx`
      layoutFiles[layoutPath] = renderLayout({
        locale: loc, mainDoc: locMainDoc, designObj: locDesign, fontLinksList: fontsFor(locDesign), cssPrefix: '../',
      })
    }
  } else {
    const mainDoc = documents.find(({ page }) => page.route === '/') ?? documents[0]
    const design = documents.every(({ design: item }) => item) ? designHead(documents[0].design) : null
    layoutFiles['app/layout.tsx'] = renderLayout({
      locale: view.locale, mainDoc, designObj: design, fontLinksList: fontsFor(design), cssPrefix: './',
    })
  }
  const files = {
    'package.json': json({
      name: 'sitebrew-site', version: '1.0.0', private: true,
      engines: { node: isStatic ? '>=22.12.0' : '>=24.13.0' },
      scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
      dependencies: { next: TARGET_NEXT_VERSION, react: '19.3.1', 'react-dom': '19.3.1', ...custom.dependencies },
      devDependencies: { typescript: '^5', '@types/node': '^22', '@types/react': '^19', '@types/react-dom': '^19',
        tailwindcss: '^4', '@tailwindcss/postcss': '^4', postcss: '^8' },
    }),
    'next.config.mjs': 'export default {' + (isStatic ? " output: 'export', images: { unoptimized: true }," : '') +
      (basePath ? ' basePath: ' + JSON.stringify(basePath) + ',' : '') + ' }\n',
    'postcss.config.mjs': "export default { plugins: { '@tailwindcss/postcss': {} } }\n",
    'app/utilities.css': '@layer theme, base, components, utilities;\n' +
      '@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n',
    'tsconfig.json': json({
      compilerOptions: { target: 'ES2017', lib: ['dom', 'dom.iterable', 'esnext'], allowJs: true, skipLibCheck: true,
        strict: true, noEmit: true, esModuleInterop: true, module: 'esnext', moduleResolution: 'bundler',
        resolveJsonModule: true, isolatedModules: true, jsx: 'react-jsx', incremental: true,
        ...(custom.registry ? { allowImportingTsExtensions: true } : {}),
        plugins: [{ name: 'next' }], paths: { '@/*': ['./*'] } },
      include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', '.next/types/**/*.ts', '.next/dev/types/**/*.ts'],
      exclude: ['node_modules'],
    }),
    'app/globals.css': css,
    ...layoutFiles,
    'lib/site-model.json': json(documents),
    'components/sitebrew/SiteRenderer.tsx': renderer(documents.some(({ submitForm }) => submitForm), Boolean(custom.registry)),
    'components/sitebrew/ThemeToggle.tsx': themeToggle,
    'components/sitebrew/WidgetBoundary.tsx': widgetBoundary,
    'components/sitebrew/theme-script.mjs': readFileSync(new URL('./theme-script.mjs', import.meta.url)),
    'components/sitebrew/render-tree.mjs': readFileSync(new URL('./render-tree.mjs', import.meta.url)),
    'components/sitebrew/node-html.mjs': readFileSync(new URL('./node-html.mjs', import.meta.url)),
    'components/sitebrew/widgets.mjs': readFileSync(new URL('./widgets.mjs', import.meta.url)),
    ...Object.fromEntries(readdirSync(topologies).filter((path) => path.endsWith('.mjs'))
      .map((path) => ['components/sitebrew/topologies/' + path, readFileSync(new URL(path, topologies))])),
    ...Object.fromEntries(textures.map((path) => ['public/textures/' + path,
      readFileSync(new URL('../../assets/textures/' + path, import.meta.url))])),
    ...(custom.registry ? { 'components/sitebrew/custom-registry.tsx': custom.registry } : {}),
    ...custom.files,
  }
  const routes = new Set()
  documents.forEach(({ page, locale, alternates }, index) => {
    const path = pageFile(page.route, multiLocale && locale === primary ? ['(' + primary + ')'] : [])
    const key = pageFile(page.route).normalize('NFC').toLowerCase()
    if (routes.has(key)) throw errorWithCode('INVALID_ROUTE', 'Localized route overlaps another page.', { route: page.route })
    routes.add(key)
    const canonical = routeHref(page.route, siteUrl)
    const description = pageDescription(view, page, locale)
    const ogImage = siteUrl ? routeHref('/og-card.svg', siteUrl) : '/og-card.svg'
    const ogLoc = ogLocale(locale)
    const languages = alternates && Object.fromEntries(Object.entries(alternates)
      .map(([language, route]) => [language, routeHref(route, siteUrl)]))
    const metadata = { title: page.title, description, ...(siteUrl ? {
      alternates: { canonical, ...(languages ? { languages } : {}) },
      openGraph: { title: page.title, description, url: canonical, type: 'website', locale: ogLoc, images: [ogImage] },
    } : {}) }
    const contents = '<SiteRenderer document={documents[' + index + ']} basePath={' + JSON.stringify(basePath) + '} />'
    const relativeMetadata = siteUrl ? '' :
      '\n    <link rel="canonical" href={' + JSON.stringify(canonical) + '} />' +
      '\n    <meta property="og:title" content={' + JSON.stringify(page.title) + '} />' +
      '\n    <meta property="og:description" content={' + JSON.stringify(description) + '} />' +
      '\n    <meta property="og:type" content="website" />' +
      '\n    <meta property="og:locale" content={' + JSON.stringify(ogLoc) + '} />' +
      '\n    <meta property="og:url" content={' + JSON.stringify(canonical) + '} />' +
      '\n    <meta property="og:image" content="/og-card.svg" />' +
      Object.entries(languages ?? {}).map(([language, href]) => '\n    <link rel="alternate" hrefLang={' +
        JSON.stringify(language) + '} href={' + JSON.stringify(href) + '} />').join('')
    files[path] = `import SiteRenderer from '@/components/sitebrew/SiteRenderer'
import documents from '@/lib/site-model.json'

export const metadata = ${JSON.stringify(metadata)}

export default function Page() {
  return <>${relativeMetadata}${page.route === '/' && locale === view.locale && search.jsonLd ? '\n    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ' + JSON.stringify(jsonLdText(search.jsonLd)) + ' }} />' : ''}
    ${contents}
  </>
}
`
  })
  return files
}

function customOutput(projectRoot, view, documents) {
  const used = new Set(documents.flatMap(({ header, sections, footer }) => [header, ...sections, footer])
    .filter(({ kind, hidden }) => kind === 'l2-custom' && !hidden).map(({ componentId }) => componentId))
  const modules = view.customModules.filter(({ id, mode }) => used.has(id) && mode === 'react-client')
  const imports = []
  const entries = []
  const sources = []
  const paths = new Set(modules.flatMap((module) => module.files ?? [module.path]))
  for (const path of paths) {
    if (!isCustomComponentPath(path)) throw errorWithCode('L2_UNSAFE_CODE', 'Invalid promoted React module path.')
    const source = readLocalInputFile(path, { root: projectRoot, maxBytes: 256 * 1024 }).toString('utf8')
    checkL2Source(source, path, paths, { client: true, entry: modules.some((module) => module.path === path) })
    sources.push(source)
  }
  modules.forEach(({ id, path }, index) => {
    imports.push('import Module' + index + ' from ' + JSON.stringify('@/' + path.replace(/\.[jt]sx$/, '')))
    entries.push('  ' + JSON.stringify(id) + ': Module' + index + ',')
  })
  const registry = imports.length && ["'use client'", '', 'import type { ComponentType, ReactNode } from "react"', ...imports, '',
    'const customModules: Record<string, ComponentType> = {', ...entries, '}', '',
    'export default function CustomModule({ id, children }: { id: string; children: ReactNode }) {',
    '  const Module = Object.hasOwn(customModules, id) ? customModules[id] : undefined',
    '  return Module ? <Module /> : <>{children}</>',
    '}', ''].join('\n')
  return { ...resolveL2Assets(sources), registry }
}

export function compileSiteToNextjs({ projectRoot, projectId, expectedRevision, outputMode, launchAddons = [], siteUrl,
  target, allowMissingDbPlan = false, registry = projectRegistry, nodeVersion = process.versions.node, env = process.env, hostedFonts }) {
  if (!['static', 'server'].includes(outputMode)) throw errorWithCode('INVALID_INPUT', 'Choose static or server output.')
  const preflight = validateLaunchAddonPreflight({ outputMode, target, launchAddons, nodeVersion, env, allowMissingDbPlan })
  if (!preflight.ok) return { ok: false, summary: 'Launch Add-on preflight found blockers.', nextAction: 'resolve_blockers',
    data: { projectId, outputMode }, blockers: preflight.blockers }
  if (launchAddons.length && outputMode !== 'server') {
    throw errorWithCode('LAUNCH_ADDON_REQUIRES_SERVER', 'Choose server output for Launch Add-ons.')
  }
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    throw errorWithCode('INVALID_INPUT', 'Provide the expected project revision.')
  }
  const { ir, manifest } = registry.readProject(projectRoot, expectedRevision)
  const { files, documents, css, truthGate, handoff, searchReady, staticPreviewFiles } = buildNextjsOutput({
    projectRoot, projectId, ir, manifest, outputMode, siteUrl, registry, env, hostedFonts,
  })
  analyzeOwnershipConflicts({ projectRoot, manifest, files })
  const launchAddon = outputMode === 'server' ? launchAddonManifest({ projectRoot, launchAddons, manifest, files }) : undefined
  const state = registry.commitRevision({ projectRoot, expectedRevision, nextIR: ir,
    outputMode, filesToWrite: files, compilation: { handoff, launchAddon }, summary: 'Compile Next.js source' })
  if (outputMode === 'static' && staticPreviewFiles) writeStaticPreview({ projectRoot, files: staticPreviewFiles })
  else clearStaticPreview(projectRoot)
  return {
    ok: true, summary: 'Next.js source written.' + (hostedFonts?.fellBack.length
      ? ' ' + hostedFonts.fellBack.length + ' font(s) still load from a font server: see data.fonts.notice.' : ''), nextAction: truthGate.ok ? 'review_output' : 'resolve_blockers',
    data: { projectId, revision: state.ir.revision, outputMode, routes: handoff.routes,
      outputDir: projectRoot, builtCandidate: ir.selectedCandidate ?? 'a', writtenFiles: Object.keys(files), truthGate,
      ...(hostedFonts ? { fonts: { hosted: hostedFonts.hosted, fellBack: hostedFonts.fellBack, notice: hostedFonts.notice } } : {}), forms: formStatus(ir.forms), searchReady, parityModel: { documents, css } },
    blockers: truthGate.blockers,
  }
}

export function buildNextjsOutput({ projectRoot, projectId, ir, manifest, outputMode, siteUrl, registry, env, hostedFonts }) {
  const { valid, errors } = validateSiteIR(ir)
  if (!valid) throw errorWithCode('INVALID_SITE_IR', 'Invalid Site IR.', { errors })
  if (projectId !== ir.projectId) throw errorWithCode('UNKNOWN_PROJECT_ID', 'Site IR belongs to another project.')
  const view = resolveCandidate(ir, ir.selectedCandidate ?? 'a')
  siteUrl = canonicalSiteUrl(siteUrl ?? ir.siteUrl ?? manifest.compilation?.siteUrl)
  const tokens = resolveDesignTokens(view)
  const locales = [view.locale, ...(view.locales ?? []).filter((locale) => locale !== view.locale)]
  const documents = locales.flatMap((locale) => view.pages.map(({ route }) =>
    buildRenderDocument(view, route, { locale, includeAlternates: locales.length > 1, includeEmptyMedia: false })))
  const css = documents.every(({ design }) => design) ? DESIGN_RESET_CSS : buildThemeCss(tokens)
  const crawlFiles = ogAndCrawlFiles({ documents, tokens, siteUrl })
  const custom = customOutput(projectRoot, view, documents)
  const search = searchReadiness(view, { siteUrl })
  const files = { ...sourceFiles(view, documents, css, outputMode, siteUrl, custom, tokens, search, hostedFonts), ...crawlFiles, ...formFiles(documents),
    ...(hostedFonts?.files ?? {}) }
  for (const { header, sections, footer, design } of documents) {
    const designAssetsUsed = design?.assets ?? []
    for (const asset of [...designAssetsUsed, ...[header, ...sections, footer].flatMap((section) => section.hidden ? [] : section.assets)]) {
      if (!mediaType(asset.path)) throw errorWithCode('INVALID_INPUT', 'Unsupported media path.', { assetId: asset.id })
      const path = 'public/media/' + asset.path.replaceAll('\\', '/')
      if (!Object.hasOwn(files, path)) {
        files[path] = readMediaAsset(asset, projectRoot, registry.resolveProject(projectId).mediaRoot)
      }
    }
  }
  const truthGate = runTruthGate(ir, [documents, crawlFiles], { env })
  const handoff = optbrewHandoff({ projectRoot, view, documents, siteUrl, truthGate, archetypePreset: ir.archetypePreset })
  const staticPreviewFiles = outputMode === 'static'
    ? buildStaticPreviewFiles({ view, documents, css, siteUrl, search, tokens, hostedFonts, publicFiles: files })
    : null
  return { files, documents, css, truthGate, handoff, searchReady: search.report, fontNeeds: fontNeedsOf(documents, tokens, files), staticPreviewFiles }
}

// What the font hosting step needs to know about a built site: the catalog links it loads, every string that ships (so only the
// slices holding a used letter are kept), and, for an agent-designed site whose stylesheet is complete, the weights it uses.
function fontNeedsOf(documents, tokens, files) {
  const designed = documents.every(({ design }) => design)
  const text = Object.values(files).filter((value) => typeof value === 'string').join('\n')
  if (designed) return { links: designHead(documents[0].design).fonts, unused: [], text, weights: usedWeights(text) }
  // A font stack lists fallbacks ("Pretendard Variable", "Pretendard", "SUIT Variable", "Noto Sans KR"). A browser only reaches for one when
  // the family before it lacks a letter, so what follows the first family that holds Korean is never used and is not copied.
  const korean = new Set(catalogFamilies().filter(({ korean: ko }) => ko).map(({ family }) => family))
  const cut = Object.fromEntries(Object.entries(tokens.fonts).map(([role, stack]) => {
    const names = stack.split(',').map((name) => name.trim())
    const end = names.findIndex((name) => korean.has(name.replace(/^(['"])(.*)\1$/, '$2')))
    return [role, end < 0 ? stack : names.slice(0, end + 1).join(', ')]
  }))
  const links = resolveFontLinks({ ...tokens, fonts: cut })
  return { links, unused: resolveFontLinks(tokens).filter((link) => !links.includes(link)), text, weights: null }
}

// Dry build used before compiling, to learn what the font hosting step has to fetch.
export function fontNeeds({ projectRoot, projectId, expectedRevision, outputMode, siteUrl, registry = projectRegistry, env = process.env }) {
  const { ir, manifest } = registry.readProject(projectRoot, expectedRevision)
  return buildNextjsOutput({ projectRoot, projectId, ir, manifest, outputMode, siteUrl, registry, env }).fontNeeds
}
