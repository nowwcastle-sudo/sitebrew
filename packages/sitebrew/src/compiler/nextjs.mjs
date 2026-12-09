import { readFileSync } from 'node:fs'
import { validateSiteIR, resolveCandidate } from '../core/ir.mjs'
import { mediaType, readMediaAsset } from '../core/media.mjs'
import { isSafeRelativePath, readLocalInputFile } from '../core/safe-path.mjs'
import { checkL2Source, isCustomComponentPath, resolveL2Assets } from '../core/l2-source.mjs'
import { errorWithCode, projectRegistry } from '../core/project.mjs'
import { buildThemeCss, resolveDesignTokens } from '../core/tokens.mjs'
import { runTruthGate } from '../core/truth.mjs'
import { analyzeOwnershipConflicts } from './ownership.mjs'
import { buildRenderDocument } from './render-model.mjs'
import { designAttributes } from './render-tree.mjs'
import { canonicalSiteUrl, ogAndCrawlFiles, optbrewHandoff, routeHref } from './og-i18n.mjs'
import { formFiles } from './forms.mjs'
import { launchAddonManifest, validateLaunchAddonPreflight } from './launch-addon.mjs'

const json = (value) => JSON.stringify(value, null, 2) + '\n'

const renderer = (hasForm, hasCustom) => `'use client'

import { createElement } from 'react'
import type { ReactNode } from 'react'
import { buildRenderTree, mediaUrl } from './render-tree.mjs'
import { handleWidgetEvent } from './widgets.mjs'
import type siteModel from '@/lib/site-model.json'
${hasCustom ? "import { customModules } from './custom-registry'\n" : ''}
${hasForm ? "import ContactForm, { type SubmitConfig } from './ContactForm'\n" : ''}
type Document = ${hasForm ? "Omit<(typeof siteModel)[number], 'submitForm'> & { submitForm: SubmitConfig | null }" : '(typeof siteModel)[number]'}

type ElementNode = { tag: string; attributes: Record<string, string | boolean | number>; children: Node[] }
type Node = string | ElementNode

export default function SiteRenderer({ document, basePath }: { document: Document; basePath: string }) {
  function render(node: Node, key: number): ReactNode {
    if (typeof node === 'string') return node
    ${hasCustom ? "const id = node.attributes['data-sb-l2-module']\n" +
      "    const CustomModule = typeof id === 'string' && Object.hasOwn(customModules, id) ? customModules[id] : undefined\n" +
      "    if (CustomModule) return <div key={key} {...node.attributes}><CustomModule /></div>\n    " : ''}
    ${hasForm ? "if (node.tag === 'form' && node.attributes['data-sb-provider'] && document.submitForm) {\n" +
      "      const status = node.children.at(-1) as ElementNode\n" +
      "      return <ContactForm key={key} config={document.submitForm} attributes={node.attributes} statusAttributes={status.attributes}>\n" +
      "        {(pending) => node.children.slice(0, -1).map((child, i) => render(\n" +
      "          pending && typeof child !== 'string' && child.tag === 'button' ? { ...child, attributes: { ...child.attributes, disabled: true } } : child, i))}\n" +
      "      </ContactForm>\n    }\n    " : ''}const props = { ...node.attributes, key,
      ...('data-sb-widget' in node.attributes ? { onClick: handleWidgetEvent, onInput: handleWidgetEvent } : {}) }
    return createElement(node.tag, props, ...node.children.map(render))
  }

  return <>{(buildRenderTree(document, {
    routeUrl: (route: string) => basePath + route,
    assetUrl: (path: string) => basePath + mediaUrl(path),
  }) as Node[]).map(render)}</>
}
`

function pageFile(route) {
  const segments = route === '/' ? [] : route.slice(1).split('/')
  if (segments.some((part) => !/^[\p{L}\p{N}-][\p{L}\p{N}._~-]*$/u.test(part) || !isSafeRelativePath(part))) {
    throw errorWithCode('INVALID_ROUTE', 'Next.js output requires literal route segments.', { route })
  }
  return ['app', ...segments, 'page.tsx'].join('/')
}

function sourceFiles(view, documents, css, outputMode, siteUrl, custom) {
  const isStatic = outputMode === 'static'
  const basePath = siteUrl ? new URL(siteUrl).pathname.replace(/\/$/, '') : ''
  const main = documents.find(({ page }) => page.route === '/')?.page ?? documents[0].page
  const files = {
    'package.json': json({
      name: 'sitebrew-site', version: '1.0.0', private: true,
      engines: { node: isStatic ? '>=22.12.0' : '>=24.13.0' },
      scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
      dependencies: { next: '16.4.6', react: '19.3.1', 'react-dom': '19.3.1', ...custom.dependencies },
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
    'app/layout.tsx': `import type { ReactNode } from 'react'
import './utilities.css'
import './globals.css'

export const metadata = ${JSON.stringify({ title: main.title, description: main.description ?? '' })}

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang={${JSON.stringify(view.locale)}}><body className="sb-body" {...${JSON.stringify(designAttributes(documents[0]))}}>{children}</body></html>
}
`,
    'lib/site-model.json': json(documents),
    'components/sitebrew/SiteRenderer.tsx': renderer(documents.some(({ submitForm }) => submitForm), Boolean(custom.registry)),
    'components/sitebrew/render-tree.mjs': readFileSync(new URL('./render-tree.mjs', import.meta.url)),
    'components/sitebrew/widgets.mjs': readFileSync(new URL('./widgets.mjs', import.meta.url)),
    ...(custom.registry ? { 'components/sitebrew/custom-registry.tsx': custom.registry } : {}),
    ...custom.files,
  }
  const routes = new Set()
  documents.forEach(({ page, locale, alternates }, index) => {
    const path = pageFile(page.route)
    const key = path.normalize('NFC').toLowerCase()
    if (routes.has(key)) throw errorWithCode('INVALID_ROUTE', 'Localized route overlaps another page.', { route: page.route })
    routes.add(key)
    const canonical = routeHref(page.route, siteUrl)
    const languages = alternates && Object.fromEntries(Object.entries(alternates)
      .map(([language, route]) => [language, routeHref(route, siteUrl)]))
    const metadata = { title: page.title, description: page.description ?? '', ...(siteUrl ? {
      alternates: { canonical, ...(languages ? { languages } : {}) },
      openGraph: { title: page.title, description: page.description ?? '', url: canonical, images: [routeHref('/og-card.svg', siteUrl)] },
    } : {}) }
    const contents = '<SiteRenderer document={documents[' + index + ']} basePath={' + JSON.stringify(basePath) + '} />'
    const relativeMetadata = siteUrl ? '' :
      '\n    <link rel="canonical" href={' + JSON.stringify(canonical) + '} />' +
      '\n    <meta property="og:image" content="/og-card.svg" />' +
      Object.entries(languages ?? {}).map(([language, href]) => '\n    <link rel="alternate" hrefLang={' +
        JSON.stringify(language) + '} href={' + JSON.stringify(href) + '} />').join('')
    files[path] = `import SiteRenderer from '@/components/sitebrew/SiteRenderer'
import documents from '@/lib/site-model.json'

export const metadata = ${JSON.stringify(metadata)}

export default function Page() {
  return <>${relativeMetadata}
    ${locale === view.locale ? contents : '<div lang={' + JSON.stringify(locale) + '}>' + contents + '</div>'}
  </>
}
`
  })
  return files
}

function customOutput(projectRoot, view, documents) {
  const used = new Set(documents.flatMap(({ header, sections, footer }) => [header, ...sections, footer])
    .filter(({ kind }) => kind === 'l2-custom').map(({ componentId }) => componentId))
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
  const registry = imports.length && ['import type { ComponentType } from "react"', ...imports, '',
    'export const customModules: Record<string, ComponentType> = {', ...entries, '}', ''].join('\n')
  return { ...resolveL2Assets(sources), registry }
}

export function compileSiteToNextjs({ projectRoot, projectId, expectedRevision, outputMode, launchAddons = [], siteUrl,
  target, allowMissingDbPlan = false, registry = projectRegistry, nodeVersion = process.versions.node, env = process.env }) {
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
  const { files, documents, css, truthGate, handoff } = buildNextjsOutput({
    projectRoot, projectId, ir, manifest, outputMode, siteUrl, registry, env,
  })
  analyzeOwnershipConflicts({ projectRoot, manifest, files })
  const launchAddon = outputMode === 'server' ? launchAddonManifest({ projectRoot, launchAddons, manifest, files }) : undefined
  const state = registry.commitRevision({ projectRoot, expectedRevision, nextIR: ir,
    outputMode, filesToWrite: files, compilation: { handoff, launchAddon }, summary: 'Compile Next.js source' })
  return {
    ok: true, summary: 'Next.js source written.', nextAction: truthGate.ok ? 'review_output' : 'resolve_blockers',
    data: { projectId, revision: state.ir.revision, outputMode, routes: handoff.routes,
      writtenFiles: Object.keys(files), truthGate, parityModel: { documents, css } },
    blockers: truthGate.blockers,
  }
}

export function buildNextjsOutput({ projectRoot, projectId, ir, manifest, outputMode, siteUrl, registry, env }) {
  const { valid, errors } = validateSiteIR(ir)
  if (!valid) throw errorWithCode('INVALID_SITE_IR', 'Invalid Site IR.', { errors })
  if (projectId !== ir.projectId) throw errorWithCode('UNKNOWN_PROJECT_ID', 'Site IR belongs to another project.')
  const view = resolveCandidate(ir, ir.selectedCandidate ?? 'a')
  siteUrl = canonicalSiteUrl(siteUrl ?? ir.siteUrl ?? manifest.compilation?.siteUrl)
  const tokens = resolveDesignTokens(view)
  const locales = [view.locale, ...(view.locales ?? []).filter((locale) => locale !== view.locale)]
  const documents = locales.flatMap((locale) => view.pages.map(({ route }) =>
    buildRenderDocument(view, route, { locale, includeAlternates: locales.length > 1 })))
  const css = buildThemeCss(tokens)
  const crawlFiles = ogAndCrawlFiles({ documents, tokens, siteUrl })
  const custom = customOutput(projectRoot, view, documents)
  const files = { ...sourceFiles(view, documents, css, outputMode, siteUrl, custom), ...crawlFiles, ...formFiles(documents) }
  for (const { header, sections, footer } of documents) {
    for (const asset of [header, ...sections, footer].flatMap((section) => section.assets)) {
      if (!mediaType(asset.path)) throw errorWithCode('INVALID_INPUT', 'Unsupported media path.', { assetId: asset.id })
      const path = 'public/media/' + asset.path.replaceAll('\\', '/')
      if (!Object.hasOwn(files, path)) {
        files[path] = readMediaAsset(asset, projectRoot, registry.resolveProject(projectId).mediaRoot)
      }
    }
  }
  const truthGate = runTruthGate(ir, [documents, crawlFiles], { env })
  const handoff = optbrewHandoff({ projectRoot, view, documents, siteUrl, truthGate, archetypePreset: ir.archetypePreset })
  return { files, documents, css, truthGate, handoff }
}
