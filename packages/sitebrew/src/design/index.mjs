import { catalogFamilies, catalogFontLinks } from '../core/tokens.mjs'
import { addedSentences, auditDesignClaims } from './claims.mjs'
import { applyPieces } from './pieces.mjs'
import { scopeDesignCss } from './css.mjs'
import { bindDesignTree, bindingsIn, imageSources, parseDesignHtml } from './html.mjs'

export const DESIGN_ROUTE = /^\/(?:[\p{L}\p{N}][\p{L}\p{N}._~-]*(?:\/[\p{L}\p{N}][\p{L}\p{N}._~-]*)*)?$/u

// Problems a stored design has on its own, without any owner data: unsafe markup or CSS, or a bad shape.
export function checkDesign(design) {
  const issues = []
  if (design === undefined) return issues
  if (!design || typeof design !== 'object' || Array.isArray(design)) return [{ code: 'DESIGN_SHAPE', detail: 'design' }]
  if (design.pages === undefined || typeof design.pages !== 'object' || Array.isArray(design.pages) || !Object.keys(design.pages).length) {
    issues.push({ code: 'DESIGN_SHAPE', detail: 'pages' })
  }
  for (const [route, source] of Object.entries(design.pages ?? {})) {
    if (!DESIGN_ROUTE.test(route) || typeof source !== 'string') issues.push({ code: 'DESIGN_SHAPE', detail: 'pages ' + route })
    else issues.push(...parseDesignHtml(source).issues.map((item) => ({ ...item, detail: route + ' ' + item.detail })))
  }
  if (design.css !== undefined) {
    if (typeof design.css !== 'string') issues.push({ code: 'DESIGN_SHAPE', detail: 'css' })
    else issues.push(...scopeDesignCss(design.css, 'x').issues)
  }
  if (design.fonts !== undefined && !(Array.isArray(design.fonts) && design.fonts.every((name) => typeof name === 'string' && name.length < 60))) {
    issues.push({ code: 'DESIGN_SHAPE', detail: 'fonts' })
  }
  return issues
}

const briefOf = (view) => [view.verifiedFacts, view.brand?.name, view.pages.map(({ title, description }) => [title, description]),
  Object.values(view.sections).map(({ props }) => props), view.forms]

export function designData(view) {
  return {
    facts: view.verifiedFacts, brand: { name: view.brand?.name }, locale: view.locale,
    sections: Object.fromEntries(Object.entries(view.sections).map(([id, section]) => [id, { props: section.props }])),
  }
}

// What the renderer needs for one route: safe bound tree, scoped CSS, font links. null when the candidate has no design.
export function prepareDesign(view, route) {
  const source = view.design?.pages?.[route]
  if (typeof source !== 'string') return null
  const scope = view.candidateId
  const { tree } = parseDesignHtml(source)
  const { tree: bound } = bindDesignTree(tree, designData(view))
  const contact = view.forms?.contactLink
  return { scope, concept: view.design.concept ?? '', css: scopeDesignCss(view.design.css, scope).css,
    fonts: catalogFontLinks(view.design.fonts), tree: applyPieces(bound, view), assets: designAssets(view, route).used,
    runtime: { mailto: contact?.type === 'mailto' ? contact.value.replace(/^mailto:/i, '') : null,
      endpoint: view.forms?.submitForm?.endpoint ?? null, locale: view.locale, brandName: view.brand?.name ?? '' } }
}

const mediaPath = (src) => src.slice('/media/'.length).split('/').map(decodeURIComponent).join('/')
const assetPath = (path) => path.replaceAll('\\', '/')

// Assets a design page uses: <img src="/media/…"> must name a filled asset of this site.
export function designAssets(view, route) {
  const source = view.design?.pages?.[route]
  const found = new Map(Object.values(view.assets ?? {}).filter(({ source: kind }) => kind !== 'empty')
    .map((asset) => [assetPath(asset.path), asset]))
  const sources = typeof source === 'string' ? imageSources(parseDesignHtml(source).tree) : []
  return { used: sources.flatMap((src) => found.has(mediaPath(src)) ? [found.get(mediaPath(src))] : []),
    unknown: sources.filter((src) => !found.has(mediaPath(src))) }
}

const SYSTEM_FONTS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace',
  'inherit', 'initial', 'unset', '-apple-system', 'blinkmacsystemfont', 'apple sd gothic neo', 'malgun gothic', 'arial', 'helvetica', 'georgia',
  'times new roman', 'segoe ui', 'courier new'])

// A font the page names must be one sitebrew can load, and one the design lists. Otherwise it quietly falls back.
export function fontProblems(design) {
  const known = new Set(catalogFamilies().map(({ family }) => family.toLowerCase()))
  const listed = new Set((design.fonts ?? []).map((name) => name.toLowerCase()))
  const used = [...String(design.css ?? '').matchAll(/font-family\s*:\s*([^;}]+)/gi)]
    .flatMap(([, list]) => list.split(',').map((name) => name.trim().replace(/^(['"])(.*)\1$/, '$2')))
    .filter((name) => name && !name.startsWith('var(') && !SYSTEM_FONTS.has(name.toLowerCase()))
  return [...new Set([
    ...(design.fonts ?? []).filter((name) => !known.has(name.toLowerCase())).map((font) => ({ code: 'DESIGN_FONT_UNKNOWN', font })),
    ...used.filter((name) => known.has(name.toLowerCase()) && !listed.has(name.toLowerCase())).map((font) => ({ code: 'DESIGN_FONT_NOT_LISTED', font })),
    ...used.filter((name) => !known.has(name.toLowerCase())).map((font) => ({ code: 'DESIGN_FONT_UNKNOWN', font })),
  ].map((item) => JSON.stringify(item)))].map((item) => JSON.parse(item))
}

// Not blockers: text the designer wrote that the owner never said, for a human to read before publishing.
export function designWarnings(view) {
  if (!view.design) return []
  return Object.entries(view.design.pages ?? {}).flatMap(([route, source]) => {
    const sentences = addedSentences(parseDesignHtml(source).tree, briefOf(view))
    return sentences.length ? [{ code: 'DESIGN_ADDED_TEXT', route, sentences }] : []
  })
}

// Blockers for publishing: broken or unsafe markup, unknown bindings, and claims the brief never made.
export function designBlockers(view) {
  if (!view.design) return []
  const blockers = []
  for (const issue of checkDesign(view.design)) blockers.push({ code: 'DESIGN_' + (issue.code.startsWith('DESIGN_') ? issue.code.slice(7) : issue.code), detail: issue.detail })
  for (const { route } of view.pages) {
    if (!Object.hasOwn(view.design.pages ?? {}, route)) blockers.push({ code: 'DESIGN_PAGE_MISSING', route })
  }
  for (const problem of fontProblems(view.design)) {
    blockers.push({ ...problem, allowed: problem.code === 'DESIGN_FONT_UNKNOWN' ? catalogFamilies().map(({ family }) => family) : undefined })
  }
  const data = designData(view)
  for (const [route, source] of Object.entries(view.design.pages ?? {})) {
    const { tree } = parseDesignHtml(source)
    const { missing, unsafe } = bindDesignTree(tree, data)
    for (const path of missing) blockers.push({ code: 'DESIGN_BINDING_MISSING', route, path })
    for (const href of unsafe) blockers.push({ code: 'DESIGN_LINK_UNSAFE', route, href })
    for (const src of designAssets(view, route).unknown) blockers.push({ code: 'DESIGN_IMAGE_UNKNOWN', route, src })
    for (const finding of auditDesignClaims(tree, briefOf(view))) blockers.push({ ...finding, route })
  }
  return blockers
}

export { bindingsIn }
