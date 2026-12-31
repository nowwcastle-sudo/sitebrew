import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { errorWithCode } from '../core/project.mjs'
import { atomicWriteFileSafe, ensureSafeDirectory, lstatIfPresent, resolveSafeWritePath } from '../core/safe-path.mjs'
import { resolveFontLinks } from '../core/tokens.mjs'
import { escapeStyleText } from '../design/css.mjs'
import { designHead } from '../design/head.mjs'
import { FONT_CSS } from './font-host.mjs'
import { escapeHtml, nodeHtml } from './node-html.mjs'
import { ogLocale, pageDescription, routeHref, routePath, staticRobotsTxt, staticSitemapXml } from './og-i18n.mjs'
import { buildRenderTree, designAttributes, mediaUrl } from './render-tree.mjs'
import { jsonLdText } from './search-ready.mjs'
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

export function buildStaticPreviewFiles({ view, documents, css, siteUrl, search, tokens, hostedFonts, publicFiles = {} }) {
  const designed = documents.every(({ design }) => design)
  const design = designed ? designHead(documents[0].design) : null
  const allFonts = design ? design.fonts : resolveFontLinks(tokens)
  const gone = new Set([...(hostedFonts?.hostedLinks ?? []), ...(hostedFonts?.droppedLinks ?? [])])
  const fonts = hostedFonts?.css
    ? ['/' + FONT_CSS.replace(/^public\//, ''), ...allFonts.filter((link) => !gone.has(link))]
    : allFonts
  const textures = ['light', 'dark'].map((mode) => 'glass-grain-' + mode + '.webp')
  const grainCss = ':root {' + ['light', 'dark'].map((mode, index) =>
    '--sb-grain-' + mode + ': url(' + JSON.stringify('/textures/' + textures[index]) + ');').join(' ') + '}'
  const stylesCss = escapeStyleText(design ? design.css : css + '\n' + grainCss) + '\n'

  const files = {
    'styles.css': stylesCss,
    'robots.txt': staticRobotsTxt({ siteUrl }),
    'sitemap.xml': staticSitemapXml({ documents, siteUrl }),
  }

  for (const [path, content] of Object.entries(publicFiles)) {
    if (path === 'public/og-card.svg') files['og-card.svg'] = content
    else if (path.startsWith('public/textures/')) files[path.slice('public/'.length)] = content
    else if (path.startsWith('public/media/')) files[path.slice('public/'.length)] = content
    else if (path.startsWith('public/fonts/')) files[path.slice('public/'.length)] = content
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
  const ogImage = siteUrl ? routeHref('/og-card.svg', siteUrl) : '/og-card.svg'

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
    const tree = buildRenderTree(doc, {
      routeUrl: (route) => routePath(route),
      assetUrl: (path) => mediaUrl(path),
    })
    const hasWidget = !designed && [doc.header, ...doc.sections, doc.footer].some(({ widget, hidden }) => widget && !hidden)
    const docDesign = designed ? designHead(doc.design) : null
    const bodyScripts = docDesign
      ? (docDesign.script ? `<script>${docDesign.script}</script>` : '')
      : `<script>${THEME_TOGGLE_RUNTIME_SCRIPT}</script>` + (hasWidget ? '\n' + widgetRuntimeScript() : '')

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
${verificationTags ? verificationTags + '\n' : ''}${alternateTags ? alternateTags + '\n' : ''}${fontTags ? fontTags + '\n' : ''}<link rel="stylesheet" href="/styles.css">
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
