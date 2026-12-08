import { readFileSync } from 'node:fs'
import { validateSiteIR, resolveCandidate } from '../core/ir.mjs'
import { mediaType, readMediaAsset } from '../core/media.mjs'
import { atLeast } from '../core/preflight.mjs'
import { errorWithCode, projectRegistry } from '../core/project.mjs'
import { buildThemeCss, resolveDesignTokens } from '../core/tokens.mjs'
import { runTruthGate } from '../core/truth.mjs'
import { analyzeOwnershipConflicts } from './ownership.mjs'
import { buildRenderDocument } from './render-model.mjs'

const json = (value) => JSON.stringify(value, null, 2) + '\n'

const renderer = `'use client'

import { createElement } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { buildRenderTree } from './render-tree.mjs'
import { handleWidgetEvent } from './widgets.mjs'
import type siteModel from '@/lib/site-model.json'

type SubmitConfig = {
  provider: string; endpoint: string | null; emailLabel: string; messageLabel: string; submitLabel: string
  status: { pending: string; success: string; error: string }
}
type Document = Omit<(typeof siteModel)[number], 'submitForm'> & { submitForm: SubmitConfig | null }
type Node = string | { tag: string; attributes: Record<string, string | boolean>; children: Node[] }

export default function SiteRenderer({ document }: { document: Document }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget
    const config = document.submitForm
    if (!config?.endpoint) return
    event.preventDefault()
    const status = form.querySelector('output')
    const button = form.querySelector('button')
    if (!status || !button || button.disabled) return
    button.disabled = true
    status.textContent = config.status.pending
    try {
      const response = await fetch(config.endpoint, {
        method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' },
      })
      if (!response.ok) throw new Error('Submission failed')
      form.reset()
      status.textContent = config.status.success
    } catch {
      status.textContent = config.status.error
    } finally {
      button.disabled = false
    }
  }

  function render(node: Node, key: number): ReactNode {
    if (typeof node === 'string') return node
    const props = { ...node.attributes, key, ...(node.tag === 'form' ? { onSubmit: submit } : {}),
      ...('data-sb-widget' in node.attributes ? { onClick: handleWidgetEvent, onInput: handleWidgetEvent } : {}) }
    return createElement(node.tag, props, ...node.children.map(render))
  }

  return <>{(buildRenderTree(document) as Node[]).map(render)}</>
}
`

function pageFile(route) {
  const segments = route === '/' ? [] : route.slice(1).split('/')
  if (segments.some((part) => !/^[\p{L}\p{N}-][\p{L}\p{N}._~-]*$/u.test(part) || part.endsWith('.'))) {
    throw errorWithCode('INVALID_ROUTE', 'Next.js output requires literal route segments.', { route })
  }
  return ['app', ...segments, 'page.tsx'].join('/')
}

function sourceFiles(view, documents, css, outputMode) {
  const isStatic = outputMode === 'static'
  const main = documents.find(({ page }) => page.route === '/')?.page ?? documents[0].page
  const files = {
    'package.json': json({
      name: 'sitebrew-site', version: '1.0.0', private: true,
      engines: { node: isStatic ? '>=22.12.0' : '>=24.13.0' },
      scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
      dependencies: { next: '16.4.6', react: '19.3.1', 'react-dom': '19.3.1' },
      devDependencies: { typescript: '^5', '@types/node': '^22', '@types/react': '^19', '@types/react-dom': '^19',
        tailwindcss: '^4', '@tailwindcss/postcss': '^4', postcss: '^8' },
    }),
    'next.config.mjs': isStatic
      ? "export default { output: 'export', images: { unoptimized: true } }\n" : 'export default {}\n',
    'postcss.config.mjs': "export default { plugins: { '@tailwindcss/postcss': {} } }\n",
    'app/utilities.css': '@layer theme, base, components, utilities;\n' +
      '@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n',
    'tsconfig.json': json({
      compilerOptions: { target: 'ES2017', lib: ['dom', 'dom.iterable', 'esnext'], allowJs: true, skipLibCheck: true,
        strict: true, noEmit: true, esModuleInterop: true, module: 'esnext', moduleResolution: 'bundler',
        resolveJsonModule: true, isolatedModules: true, jsx: 'react-jsx', incremental: true,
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
  return <html lang={${JSON.stringify(view.locale)}}><body className="sb-body">{children}</body></html>
}
`,
    'lib/site-model.json': json(documents),
    'components/sitebrew/SiteRenderer.tsx': renderer,
    'components/sitebrew/render-tree.mjs': readFileSync(new URL('./render-tree.mjs', import.meta.url)),
    'components/sitebrew/widgets.mjs': readFileSync(new URL('./widgets.mjs', import.meta.url)),
  }
  documents.forEach(({ page }, index) => {
    files[pageFile(page.route)] = `import SiteRenderer from '@/components/sitebrew/SiteRenderer'
import documents from '@/lib/site-model.json'

export const metadata = ${JSON.stringify({ title: page.title, description: page.description ?? '' })}

export default function Page() {
  return <SiteRenderer document={documents[${index}]} />
}
`
  })
  return files
}

export function compileSiteToNextjs({ projectRoot, projectId, expectedRevision, outputMode, launchAddons = [],
  registry = projectRegistry, nodeVersion = process.versions.node }) {
  if (!['static', 'server'].includes(outputMode)) throw errorWithCode('INVALID_INPUT', 'Choose static or server output.')
  if (outputMode === 'server' && !atLeast(nodeVersion, [24, 13, 0])) {
    return { ok: false, summary: 'Server output requires Node.js 24.13.0 or newer.', nextAction: 'resolve_blockers',
      data: { projectId, outputMode }, blockers: [{ code: 'SERVER_REQUIRES_NODE_24_13' }] }
  }
  if (!Array.isArray(launchAddons) || launchAddons.length) {
    throw errorWithCode('NOT_IMPLEMENTED_YET', 'Launch Add-on installation is planned for PR 4.')
  }
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    throw errorWithCode('INVALID_INPUT', 'Provide the expected project revision.')
  }
  const { ir, manifest } = registry.readProject(projectRoot, expectedRevision)
  const { valid, errors } = validateSiteIR(ir)
  if (!valid) throw errorWithCode('INVALID_SITE_IR', 'Invalid Site IR.', { errors })
  if (projectId !== ir.projectId) throw errorWithCode('UNKNOWN_PROJECT_ID', 'Site IR belongs to another project.')
  const view = resolveCandidate(ir, ir.selectedCandidate ?? 'a')
  const tokens = resolveDesignTokens(view)
  const documents = view.pages.map(({ route }) => buildRenderDocument(view, route))
  const css = buildThemeCss(tokens)
  const files = sourceFiles(view, documents, css, outputMode)
  for (const { header, sections, footer } of documents) {
    for (const asset of [header, ...sections, footer].flatMap((section) => section.assets)) {
      if (!mediaType(asset.path)) throw errorWithCode('INVALID_INPUT', 'Unsupported media path.', { assetId: asset.id })
      const path = 'public/media/' + asset.path.replaceAll('\\', '/')
      if (!Object.hasOwn(files, path)) {
        files[path] = readMediaAsset(asset, projectRoot, registry.resolveProject(projectId).mediaRoot)
      }
    }
  }
  analyzeOwnershipConflicts({ projectRoot, manifest, files })
  const truthGate = runTruthGate(ir)
  const state = registry.commitRevision({ projectRoot, expectedRevision, nextIR: ir,
    outputMode, filesToWrite: files, summary: 'Compile Next.js source' })
  return {
    ok: true, summary: 'Next.js source written.', nextAction: truthGate.ok ? 'review_output' : 'resolve_blockers',
    data: { projectId, revision: state.ir.revision, outputMode, routes: view.pages.map(({ route }) => route),
      writtenFiles: Object.keys(files), truthGate, parityModel: { documents, css } },
    blockers: truthGate.blockers,
  }
}
