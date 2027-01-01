import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { resolveCandidate } from '../core/ir.mjs'
import { errorWithCode } from '../core/project.mjs'
import { atomicWriteFileSafe, ensureSafeDirectory, lstatIfPresent, readLocalInputFile, resolveSafeWritePath } from '../core/safe-path.mjs'
import { buildThemeCss, resolveDesignTokens, resolveFontLinks } from '../core/tokens.mjs'
import { escapeStyleText } from '../design/css.mjs'
import { DESIGN_RESET_CSS, designHead } from '../design/head.mjs'
import { FONT_CSS } from './font-host.mjs'
import { formPayload, submitStaticForm } from './forms.mjs'
import { escapeHtml, nodeHtml } from './node-html.mjs'
import { canonicalSiteUrl, ogLocale, pageDescription, routeHref, routePath, staticRobotsTxt, staticSitemapXml } from './og-i18n.mjs'
import { buildRenderDocument } from './render-model.mjs'
import { buildRenderTree, designAttributes, mediaUrl } from './render-tree.mjs'
import { jsonLdText, searchReadiness } from './search-ready.mjs'
import { BEFORE_PAINT_THEME_SCRIPT, THEME_TOGGLE_RUNTIME_SCRIPT } from './theme-script.mjs'
import { handleWidgetEvent } from './widgets.mjs'

export const STATIC_PREVIEW_DIR = '.sitebrew/static-preview'

export function staticHtmlPath(route) {
  if (route === '/') return 'index.html'
  const clean = String(route).replace(/^\/+|\/+$/g, '')
  if (!clean) return 'index.html'
  return clean + '.html'
}

function widgetRuntimeScript() {
  return '<script>\n' +
    handleWidgetEvent.toString() + '\n' +
    'document.addEventListener("click", handleWidgetEvent);\n' +
    'document.addEventListener("input", handleWidgetEvent);\n</script>'
}

function staticFormRuntimeScript(config) {
  const safeJson = JSON.stringify(config).replace(/</g, '\\u003c')
  return '<script>\n(function(){\nconst config = ' + safeJson + ';\n' +
    formPayload.toString() + '\n' +
    submitStaticForm.toString().replace(/^export\s+/, '') + '\n' +
    'for (const form of document.querySelectorAll("form[data-sb-provider]")) {\n' +
    '  let pending = false;\n' +
    '  form.addEventListener("submit", async (event) => {\n' +
    '    event.preventDefault();\n' +
    '    if (pending || !config.endpoint) return;\n' +
    '    const btn = form.querySelector("button");\n' +
    '    const out = form.querySelector("output");\n' +
    '    const set = (s) => { if (btn) btn.disabled = s === "pending"; if (out) { out.dataset.state = s; out.textContent = s === "idle" ? "" : (config.status?.[s] ?? ""); } };\n' +
    '    pending = true; set("pending");\n' +
    '    const res = await submitStaticForm(config, Object.fromEntries(new FormData(form)));\n' +
    '    if (res.ok) form.reset();\n' +
    '    pending = false; set(res.ok ? "success" : "error");\n' +
    '  });\n' +
    '}\n})();\n</script>'
}

function resolveBasePath(siteUrl) {
  if (!siteUrl) return ''
  try {
    return new URL(siteUrl).pathname.replace(/\/$/, '')
  } catch {
    return ''
  }
}

function prefixBasePath(href, basePath) {
  if (!basePath || typeof href !== 'string' || !href.startsWith('/') || href.startsWith('//')) return href
  if (href === basePath || href.startsWith(basePath + '/')) return href
  return basePath + href
}

function rewriteTreeBasePath(nodes, basePath) {
  if (!basePath) return nodes
  const walk = (node) => {
    if (!node || typeof node === 'string') return node
    const attrs = node.attributes ?? {}
    const nextAttrs = typeof attrs.href === 'string' && attrs.href.startsWith('/') && !attrs.href.startsWith('//')
      ? { ...attrs, href: prefixBasePath(attrs.href, basePath) }
      : attrs
    return { ...node, attributes: nextAttrs, children: Array.isArray(node.children) ? node.children.map(walk) : [] }
  }
  return nodes.map(walk)
}

export function buildStaticPreviewFiles({ view, documents, css, siteUrl, search, tokens, hostedFonts, publicFiles = {}, fontLinksOverride }) {
  const basePath = resolveBasePath(siteUrl)
  const designed = documents.every(({ design }) => design)
  const design = designed ? designHead(documents[0].design) : null
  const allFonts = design ? design.fonts : resolveFontLinks(tokens)
  const gone = new Set([...(hostedFonts?.hostedLinks ?? []), ...(hostedFonts?.droppedLinks ?? [])])
  const rawFonts = Array.isArray(fontLinksOverride) ? fontLinksOverride
    : hostedFonts?.css ? [basePath + '/' + FONT_CSS.replace(/^public\//, ''), ...allFonts.filter((link) => !gone.has(link))]
    : allFonts
  const fonts = rawFonts.map((href) => prefixBasePath(href, basePath))
  const textures = ['light', 'dark'].map((mode) => 'glass-grain-' + mode + '.webp')
  const grainCss = ':root {' + ['light', 'dark'].map((mode, index) =>
    '--sb-grain-' + mode + ': url(' + JSON.stringify(basePath + '/textures/' + textures[index]) + ');').join(' ') + '}'
  const stylesCss = escapeStyleText(design ? design.css : css + '\n' + grainCss) + '\n'

  const files = {
    'styles.css': stylesCss,
    'robots.txt': staticRobotsTxt({ siteUrl }),
    'sitemap.xml': staticSitemapXml({ documents, siteUrl }),
  }

  for (const [path, content] of Object.entries(publicFiles)) {
    if (path.startsWith('public/') && path.length > 'public/'.length) {
      files[path.slice('public/'.length)] = content
    }
  }

  const verificationTags = [
    search.verification?.google
      ? `<meta name="google-site-verification" content="${escapeHtml(search.verification.google)}">`
      : '',
    search.verification?.naver
      ? `<meta name="naver-site-verification" content="${escapeHtml(search.verification.naver)}">`
      : '',
  ].filter(Boolean).join('\n')

  const fontTags = fonts.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('\n')
  const ogImage = siteUrl ? routeHref('/og-card.svg', siteUrl) : basePath + '/og-card.svg'

  for (const doc of documents) {
    const { page, locale, alternates } = doc
    const description = pageDescription(view, page, locale)
    const canonical = routeHref(page.route, siteUrl)
    const alternateTags = Object.entries(alternates ?? {})
      .map(([language, altRoute]) => `<link rel="alternate" hreflang="${escapeHtml(language)}" href="${escapeHtml(routeHref(altRoute, siteUrl))}">`)
      .join('\n')
    const jsonLdTag = page.route === '/' && locale === view.locale && search.jsonLd
      ? `<script type="application/ld+json">${jsonLdText(search.jsonLd)}</script>`
      : ''
    const themeAttr = !designed && tokens.mode !== 'system' ? ` data-sb-theme="${escapeHtml(tokens.mode)}"` : ''
    const bodyAttrs = designed
      ? ''
      : Object.entries(designAttributes(doc)).map(([key, value]) => ` ${key}="${escapeHtml(value)}"`).join('')
    const tree = rewriteTreeBasePath(buildRenderTree(doc, {
      routeUrl: (route) => basePath + routePath(route),
      assetUrl: (path) => basePath + mediaUrl(path),
    }), designed ? basePath : '')
    const hasWidget = !designed && [doc.header, ...doc.sections, doc.footer].some(({ widget, hidden }) => widget && !hidden)
    const hasStaticForm = !designed && Boolean(doc.submitForm?.endpoint)
    const docDesign = designed ? designHead(doc.design) : null
    const bodyScripts = docDesign
      ? (docDesign.script ? `<script>${docDesign.script}</script>` : '')
      : `<script>${THEME_TOGGLE_RUNTIME_SCRIPT}</script>` +
        (hasWidget ? '\n' + widgetRuntimeScript() : '') +
        (hasStaticForm ? '\n' + staticFormRuntimeScript(doc.submitForm) : '')

    files[staticHtmlPath(page.route)] = `<!doctype html>
<html lang="${escapeHtml(locale)}"${themeAttr}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${escapeHtml(canonical)}">
<meta property="og:title" content="${escapeHtml(page.title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="${escapeHtml(ogLocale(locale))}">
<meta property="og:url" content="${escapeHtml(canonical)}">
<meta property="og:image" content="${escapeHtml(ogImage)}">
${verificationTags ? verificationTags + '\n' : ''}${alternateTags ? alternateTags + '\n' : ''}${fontTags ? fontTags + '\n' : ''}<link rel="stylesheet" href="${escapeHtml(basePath + '/styles.css')}">
${designed ? '' : `<script>${BEFORE_PAINT_THEME_SCRIPT}</script>\n`}${jsonLdTag ? jsonLdTag + '\n' : ''}</head>
<body${designed ? '' : ' class="sb-body"'} data-sb-page="${escapeHtml(page.id)}"${bodyAttrs}>
${tree.map(nodeHtml).join('\n')}
${bodyScripts}
</body>
</html>
`
  }

  return files
}

function collectPublicDiskFiles(cwd) {
  const pubRoot = resolveSafeWritePath(cwd, 'public')
  if (!lstatIfPresent(pubRoot)?.isDirectory()) return {}
  const out = {}
  const walk = (rel = '') => {
    for (const item of readdirSync(join(pubRoot, rel), { withFileTypes: true })) {
      const nextRel = rel ? rel + '/' + item.name : item.name
      if (item.isDirectory()) walk(nextRel)
      else if (item.isFile()) out['public/' + nextRel] = readLocalInputFile('public/' + nextRel, { root: cwd })
    }
  }
  walk()
  return out
}

function extractLayoutFontLinks(cwd, files) {
  const readText = (relPath) => {
    if (files instanceof Map && files.has(relPath)) return files.get(relPath).toString('utf8')
    const target = resolveSafeWritePath(cwd, relPath)
    return lstatIfPresent(target)?.isFile() ? readLocalInputFile(relPath, { root: cwd }).toString('utf8') : null
  }
  let layout = readText('app/layout.tsx')
  if (!layout) {
    const appDir = resolveSafeWritePath(cwd, 'app')
    if (lstatIfPresent(appDir)?.isDirectory()) {
      for (const entry of readdirSync(appDir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          layout = readText('app/' + entry.name + '/layout.tsx')
          if (layout) break
        }
      }
    }
  }
  if (!layout) return undefined
  const match = /const fontLinks:\s*string\[\]\s*=\s*(\[[^\n]*\])/.exec(layout)
  if (!match) return undefined
  try {
    const parsed = JSON.parse(match[1])
    return Array.isArray(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

export function writeStaticExport({ cwd, projectRoot, ir, files, siteUrl, outDir = 'out' }) {
  let resolvedIr = ir
  if (!resolvedIr) {
    const root = projectRoot ?? cwd
    const irTarget = resolveSafeWritePath(root, '.sitebrew/site.ir.json')
    if (lstatIfPresent(irTarget)?.isFile()) {
      resolvedIr = JSON.parse(readLocalInputFile('.sitebrew/site.ir.json', { root }).toString('utf8'))
    }
  }
  if (!resolvedIr) return false
  let resolvedSiteUrl = siteUrl ?? resolvedIr.siteUrl
  if (!resolvedSiteUrl && projectRoot) {
    const manifestTarget = resolveSafeWritePath(projectRoot, '.sitebrew/project.json')
    if (lstatIfPresent(manifestTarget)?.isFile()) {
      const manifest = JSON.parse(readLocalInputFile('.sitebrew/project.json', { root: projectRoot }).toString('utf8'))
      resolvedSiteUrl = manifest?.compilation?.siteUrl
    }
  }
  resolvedSiteUrl = canonicalSiteUrl(resolvedSiteUrl)
  const view = resolveCandidate(resolvedIr, resolvedIr.selectedCandidate ?? 'a')
  const tokens = resolveDesignTokens(view)
  const locales = [view.locale, ...(view.locales ?? []).filter((locale) => locale !== view.locale)]
  const documents = locales.flatMap((locale) => view.pages.map(({ route }) =>
    buildRenderDocument(view, route, { locale, includeAlternates: locales.length > 1, includeEmptyMedia: false })))
  const css = documents.every(({ design }) => design) ? DESIGN_RESET_CSS : buildThemeCss(tokens)
  const search = searchReadiness(view, { siteUrl: resolvedSiteUrl })
  const diskRoot = projectRoot ?? cwd
  const publicFiles = files instanceof Map
    ? Object.fromEntries([...files.entries()].filter(([path]) => path.startsWith('public/')))
    : (lstatIfPresent(resolveSafeWritePath(diskRoot, 'public'))?.isDirectory()
        ? collectPublicDiskFiles(diskRoot)
        : collectPublicDiskFiles(cwd))
  const fontLinksOverride = extractLayoutFontLinks(diskRoot, files) ??
    (diskRoot !== cwd ? extractLayoutFontLinks(cwd, files) : undefined)
  const exported = buildStaticPreviewFiles({
    view, documents, css, siteUrl: resolvedSiteUrl, search, tokens, publicFiles, fontLinksOverride,
  })
  const outRoot = ensureSafeDirectory(cwd, outDir)
  for (const [relPath, content] of Object.entries(exported)) {
    const isBinary = Buffer.isBuffer(content) || content instanceof Uint8Array
    atomicWriteFileSafe(outRoot, relPath, content, isBinary ? undefined : 'utf8')
  }
  return true
}

export function clearStaticPreview(projectRoot) {
  const target = resolveSafeWritePath(projectRoot, STATIC_PREVIEW_DIR)
  const stat = lstatIfPresent(target)
  if (stat?.isSymbolicLink()) throw errorWithCode('UNSAFE_PATH', 'Static preview path cannot be a symlink.')
  if (stat) rmSync(target, { recursive: true, force: true, maxRetries: 3 })
}

export function writeStaticPreview({ projectRoot, files }) {
  clearStaticPreview(projectRoot)
  const previewRoot = ensureSafeDirectory(projectRoot, STATIC_PREVIEW_DIR)
  for (const [relPath, content] of Object.entries(files)) {
    const isBinary = Buffer.isBuffer(content) || content instanceof Uint8Array
    atomicWriteFileSafe(previewRoot, relPath, content, isBinary ? undefined : 'utf8')
  }
  return join(previewRoot)
}
