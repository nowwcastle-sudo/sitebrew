import { designFormTarget } from '../core/form-status.mjs'
import { catalogFamilies, catalogFontLinks } from '../core/tokens.mjs'
import { repairA11y } from './a11y-repair.mjs'
import { statementClaims } from './statement-claims.mjs'
import { addedSentences, auditDesignClaims, corpusOf, literalTexts, riskReason, sentenceDisplays, sentenceKey, sentenceRisk } from './claims.mjs'
import { applyPieces, pieceProblems } from './pieces.mjs'
import { shorthandFamilies } from './font-shorthand.mjs'
import { contactLinkIssues, contactTextIssues, linkAriaIssues, splitPhoneIssues, staleInstructionIssues } from './contact-links.mjs'
import { applyReview, markProposals, reviewOf } from './review.mjs'
import { baseDesignCss, scopeDesignCss } from './css.mjs'
import { craftBaseCss, craftDevicesCss, craftModes, craftTokensCss } from './craft-base.mjs'
import { craftWarnings } from './craft-check.mjs'
import { formConsentIssues } from './form-consent.mjs'
import { businessInfoIssues } from './business-info-check.mjs'
import { contactRouteIssues, homeFormIssues } from './home.mjs'
import { emergencyIssues } from './emergency.mjs'
import { limitsNotShown } from './limit-shown.mjs'
import { bindDesignTree, bindingsIn, fillBindings, imageSources, parseDesignHtml } from './html.mjs'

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

const briefOf = (view) => [Object.values(reviewOf(view.design).edited), view.verifiedFacts, view.brand?.name, view.pages.map(({ title, description }) => [title, description]),
  Object.values(view.sections).map(({ props }) => props), view.forms]

// The page as the owner has settled it: removed sentences gone, edited ones replaced.
// <img src="/media/<assetId>"> names a picture by the id the brief gave it; it is rewritten to the asset's current file path (an import
// moves the file to sitebrew-media/<hash>), so a page written before the import stays right after it.
function resolveAssetIds(tree, assets) {
  const filled = Object.entries(assets ?? {}).filter(([, asset]) => asset.source !== 'empty' && typeof asset.path === 'string')
  const byId = new Map(filled.map(([id, asset]) => [id, assetPath(asset.path)]))
  // A file name alone ("/media/<hash>.jpg") also finds its asset when only one asset has that name.
  const names = new Map()
  for (const [, asset] of filled) { const path = assetPath(asset.path); const name = path.split('/').pop(); names.set(name, names.has(name) ? null : path) }
  const resolveUrl = (url) => {
    if (typeof url !== 'string' || !/^\/media\/[^/]+$/.test(url)) return url
    const key = decodeURIComponent(url.slice(7))
    const target = byId.get(key) ?? names.get(key) ?? null
    return target ? '/media/' + target.split('/').map(encodeURIComponent).join('/') : url
  }
  const resolveSrcSet = (srcSet) => typeof srcSet !== 'string' ? srcSet
    : srcSet.split(',').map((part) => {
      const trimmed = part.trim()
      if (!trimmed) return trimmed
      const space = trimmed.search(/\s/)
      if (space === -1) return resolveUrl(trimmed)
      return resolveUrl(trimmed.slice(0, space)) + trimmed.slice(space)
    }).join(', ')
  const walk = (node) => {
    if (typeof node === 'string') return node
    let attributes = node.attributes
    if (node.tag === 'img' || node.tag === 'source') {
      const nextSrc = node.tag === 'img' && attributes?.src ? resolveUrl(attributes.src) : attributes?.src
      const nextSrcSet = attributes?.srcSet ? resolveSrcSet(attributes.srcSet) : attributes?.srcSet
      if (nextSrc !== attributes?.src || nextSrcSet !== attributes?.srcSet) {
        attributes = {
          ...attributes,
          ...(nextSrc !== undefined ? { src: nextSrc } : {}),
          ...(nextSrcSet !== undefined ? { srcSet: nextSrcSet } : {}),
        }
      }
    }
    return { ...node, attributes, children: node.children.map(walk) }
  }
  return tree.map(walk)
}
export const designTree = (view, source) => repairA11y(resolveAssetIds(applyReview(parseDesignHtml(source).tree, reviewOf(view.design)), view.assets))

export function designData(view, { locale = view.locale } = {}) {
  return {
    // What the owner told the designer (context-notes, context-mainAction ...) steers the copy; it is never public text a page can bind.
    facts: Object.fromEntries(Object.entries(view.verifiedFacts ?? {}).filter(([key]) => !key.startsWith('context-'))), brand: { name: view.brand?.name }, locale,
    sections: Object.fromEntries(Object.entries(view.sections).map(([id, section]) => [id, { props: section.props }])),
  }
}

const craftLayers = (scope) => {
  const modes = craftModes()
  return [modes.has('tokens') && craftTokensCss(scope), modes.has('base') && craftBaseCss(scope), modes.has('devices') && craftDevicesCss(scope)].filter(Boolean).map((css) => '\n' + css).join('')
}

// What the renderer needs for one route: safe bound tree, scoped CSS, font links. null when the candidate has no design.
export function prepareDesign(view, route, { markProposals: mark = false, locale = view.locale } = {}) {
  const source = view.design?.pages?.[route]
  if (typeof source !== 'string') return null
  const scope = view.candidateId
  const { tree: bound } = bindDesignTree(designTree(view, source), designData(view, { locale }))
  const contact = view.forms?.contactLink
  return { scope, concept: view.design.concept ?? '', css: baseDesignCss(scope) + craftLayers(scope) + '\n' + scopeDesignCss(view.design.css, scope).css,
    fonts: catalogFontLinks(view.design.fonts), tree: applyPieces(mark ? markProposals(bound, pendingSentences(view, route), locale && /^ko/i.test(locale) ? '제안' : 'proposal') : bound, view, [], { locale }), assets: designAssets(view, route).used,
    runtime: { mailto: contact?.type === 'mailto' ? contact.value.replace(/^mailto:/i, '') : null,
      ...designFormTarget(view.forms?.submitForm), locale, brandName: view.brand?.name ?? '' } }
}

const mediaPath = (src) => src.slice('/media/'.length).split('/').map(decodeURIComponent).join('/')
const assetPath = (path) => path.replaceAll('\\', '/')

// Assets a design page uses: <img src="/media/…"> must name a filled asset of this site.
export function designAssets(view, route) {
  const source = view.design?.pages?.[route]
  const found = new Map(Object.values(view.assets ?? {}).filter(({ source: kind }) => kind !== 'empty')
    .map((asset) => [assetPath(asset.path), asset]))
  const sources = typeof source === 'string' ? imageSources(designTree(view, source)) : []
  return { used: sources.flatMap((src) => found.has(mediaPath(src)) ? [found.get(mediaPath(src))] : []),
    unknown: sources.filter((src) => !found.has(mediaPath(src))) }
}

const SYSTEM_FONTS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace',
  'inherit', 'initial', 'unset', '-apple-system', 'blinkmacsystemfont', 'apple sd gothic neo', 'malgun gothic', 'arial', 'helvetica', 'georgia',
  'times new roman', 'segoe ui', 'courier new', 'arial black', 'arial narrow', 'impact', 'verdana', 'tahoma', 'trebuchet ms', 'palatino', 'palatino linotype', 'garamond', 'cambria', 'calibri',
  'consolas', 'menlo', 'monaco', 'helvetica neue', 'lucida grande', 'book antiqua', 'courier', 'optima', 'avenir', 'avenir next', 'gill sans', 'baskerville', 'didot', 'times', 'ui-rounded', 'sf pro', 'sf mono', 'cantarell', 'noto sans', 'noto serif', 'dejavu sans', 'liberation sans', 'sans'])

// Words that tell a visitor how the site is built. They belong to the maker, not to the page.
const TECH_TEXT = /\b(?:this|the) site (?:has|runs on|is) (?:no|without)\b[^.]{0,20}\b(?:server|backend|database)|\bno (?:form )?(?:server|backend)\b|\bwithout a (?:server|backend)\b|\bmailto\b|\blocalhost\b|서버가\s*없|백엔드|이 사이트는[^.。]{0,12}서버/i
const knownImages = (view) => Object.entries(view.assets ?? {}).filter(([, asset]) => asset.source !== 'empty' && asset.path).map(([id, asset]) => ({ id, src: '/media/' + assetPath(asset.path) })).slice(0, 12)

// A font the page names must be one sitebrew can load, and one the design lists. Otherwise it quietly falls back.
export function fontProblems(design) {
  const known = new Set(catalogFamilies().map(({ family }) => family.toLowerCase()))
  const listed = new Set((design.fonts ?? []).map((name) => name.toLowerCase()))
  const css = String(design.css ?? '')
  // The `font:` shorthand names a family too: after the size (and an optional /line-height) comes the family list.
  const shorthand = [...css.matchAll(/(?<![-\w])font\s*:\s*([^;}]+)/gi)].map(([, value]) => [null, shorthandFamilies(value).join(',')])
  const used = [...css.matchAll(/font-family\s*:\s*([^;}]+)/gi), ...shorthand]
    .flatMap(([, list]) => list.split(',').map((name) => name.trim().replace(/^(['"])(.*)\1$/, '$2')))
    .filter((name) => name && !name.startsWith('var(') && !SYSTEM_FONTS.has(name.toLowerCase()))
  return [...new Set([
    ...(design.fonts ?? []).filter((name) => !known.has(name.toLowerCase())).map((font) => ({ code: 'DESIGN_FONT_UNKNOWN', font })),
    ...used.filter((name) => known.has(name.toLowerCase()) && !listed.has(name.toLowerCase())).map((font) => ({ code: 'DESIGN_FONT_NOT_LISTED', font })),
    ...used.filter((name) => !known.has(name.toLowerCase())).map((font) => ({ code: 'DESIGN_FONT_UNKNOWN', font })),
  ].map((item) => JSON.stringify(item)))].map((item) => JSON.parse(item))
}

const digits = (value) => String(value).replace(/\D/g, '')
const squash = (value) => String(value).toLowerCase().replace(/[\s·,.\-–—()]/g, '')

// How a visitor reaches the business: if the owner gave a phone, email, address or hours, the site must show each one
// somewhere on the candidate (as text or a tel:/mailto: link). A site that hides them is not finished.
export function factsNotShown(view, { routes } = {}) {
  const shown = []
  for (const [route, source] of Object.entries(view.design?.pages ?? {})) {
    if (routes && !routes.includes(route)) continue
    const { tree } = bindDesignTree(designTree(view, source), designData(view))
    const walk = (node) => {
      if (typeof node === 'string') return shown.push(node)
      if (node.attributes?.href) shown.push(node.attributes.href)
      if (['open-now', 'hours-week'].includes(node.attributes?.['data-sb-piece'])) shown.push(String(view.verifiedFacts?.hours ?? ''))
      node.children.forEach(walk)
    }
    tree.forEach(walk)
  }
  const text = shown.join(' ')
  const flat = squash(text)
  const numbers = digits(text)
  const facts = view.verifiedFacts ?? {}
  return [
    ...(typeof facts.phone === 'string' && digits(facts.phone).length >= 6 && !numbers.includes(digits(facts.phone).replace(/^0/, '')) ? ['phone'] : []),
    ...(typeof facts.email === 'string' && facts.email && !flat.includes(squash(facts.email)) ? ['email'] : []),
    ...(typeof facts.address === 'string' && facts.address && !flat.includes(squash(facts.address).slice(0, 14)) ? ['address'] : []),
    ...(typeof facts.hours === 'string' && facts.hours && !flat.includes(squash(facts.hours).slice(0, 14)) ? ['hours'] : []),
  ]
}

// Sentences the designer wrote that the owner never said and has not settled yet, per route.
export function addedTextOf(view) {
  if (!view.design) return []
  const accepted = new Set(reviewOf(view.design).accepted)
  return Object.entries(view.design.pages ?? {}).flatMap(([route, source]) => {
    const tree = designTree(view, source)
    const found = addedSentences(tree, briefOf(view), { limit: 200, hours: view.verifiedFacts?.hours }).filter((sentence) => !accepted.has(sentence))
    const high = found.filter((sentence) => sentenceRisk(sentence) === 'high')
    const low = found.filter((sentence) => sentenceRisk(sentence) === 'low')
    // `sentences` are the keys the owner's decision names; `shown` is the same sentence with the owner's values filled in.
    const displays = sentenceDisplays(tree, (text) => fillBindings(text, designData(view)))
    const shown = Object.fromEntries(found.map((sentence) => [sentence, displays.get(sentenceKey(sentence)) ?? sentence]))
    // `why` says in one word what makes an important sentence wait: figure, rule, advice or promise.
    const why = Object.fromEntries(high.map((sentence) => [sentence, riskReason(sentence)]))
    return found.length ? [{ route, sentences: [...high, ...low], high, low, shown, why }] : []
  })
}
export const pendingSentences = (view, route) => addedTextOf(view).find((item) => item.route === route)?.sentences ?? []
export const allPendingSentences = (view) => [...new Set(addedTextOf(view).flatMap(({ sentences }) => sentences))]

// The home page on its own: a way to get in touch (the form itself if the site has one), and every fact the owner gave about reaching the business.
export function homeIssues(view) {
  const source = view.design?.pages?.['/']
  if (typeof source !== 'string') return []
  const bound = (page) => bindDesignTree(designTree(view, page), designData(view)).tree
  const tree = bound(source)
  const others = Object.entries(view.design.pages).filter(([route]) => route !== '/').map(([, page]) => bound(page))
  const contactRoutes = view.pages.filter(({ legal }) => !legal).map(({ route }) => route)
  // The email is covered by the contact-route check; the home page itself must show the phone, the hours and the place.
  const missing = factsNotShown(view, { routes: ['/'] }).filter((fact) => fact !== 'email')
  return [...contactRouteIssues(tree, { facts: view.verifiedFacts, forms: view.forms, contactRoutes }), ...homeFormIssues(tree, others),
    ...(missing.length ? [{ code: 'DESIGN_HOME_INCOMPLETE', missing, detail: 'The visitor should finish the main task on the home page. Show these here too (not only on another page).' }] : [])]
}

// What the owner said the business will not do must be said on a page; and a clinic page about urgent symptoms must say where an emergency goes.
export function limitIssues(view) {
  const trees = Object.values(view.design?.pages ?? {}).map((page) => bindDesignTree(designTree(view, page), designData(view)).tree)
  const missing = limitsNotShown(briefOf(view), trees)
  return missing.length ? [{ code: 'DESIGN_LIMIT_NOT_SHOWN', sentences: missing,
    detail: 'The owner set limits (what the business does not promise or offer). Show each on a page in the owner\'s words, as trust content; say it in the business\'s own voice ("We do not promise refunds"), close to the owner\'s words. A note to the designer is never bound as page text.' }] : []
}

// Text the same page says twice: usually a block pasted into two places.
export function designWarnings(view) {
  if (!view.design) return []
  const craft = craftModes().has('check') ? craftWarnings(view.design) : []
  return [...craft, ...pageWarnings(view)]
}
const pageWarnings = (view) => {
  return Object.entries(view.design.pages ?? {}).flatMap(([route, source]) => {
    const seen = new Map()
    for (const text of literalTexts(bindDesignTree(designTree(view, source), designData(view)).tree)) {
      const key = text.replace(/\s+/g, ' ').trim()
      if (key.length >= 40) seen.set(key, (seen.get(key) ?? 0) + 1)
    }
    const repeated = [...seen].filter(([, count]) => count > 1).map(([text]) => text.slice(0, 80))
    return repeated.length ? [{ code: 'DESIGN_REPEATED_TEXT', route, texts: repeated }] : []
  })
}

// Blockers for publishing: broken or unsafe markup, unknown bindings, and claims the brief never made.
export function designBlockers(view) {
  if (!view.design) return []
  const blockers = []
  for (const issue of checkDesign(view.design)) blockers.push({ code: 'DESIGN_' + (issue.code.startsWith('DESIGN_') ? issue.code.slice(7) : issue.code), detail: issue.detail })
  for (const { route } of view.pages) {
    if (!Object.hasOwn(view.design.pages ?? {}, route)) blockers.push({ code: 'DESIGN_PAGE_MISSING', route, detail: 'Every candidate needs every page of the site. Write this page for this candidate too (the same facts in this concept\'s look), or remove the page from the other candidates.' })
  }
  for (const problem of fontProblems(view.design)) {
    blockers.push({ ...problem, allowed: problem.code === 'DESIGN_FONT_UNKNOWN' ? catalogFamilies().map(({ family }) => family) : undefined })
  }
  const data = designData(view)
  for (const [route, source] of Object.entries(view.design.pages ?? {})) {
    const tree = designTree(view, source)
    const { missing, unsafe } = bindDesignTree(tree, data)
    for (const path of missing) blockers.push({ code: 'DESIGN_BINDING_MISSING', route, path })
    for (const href of unsafe) blockers.push({ code: 'DESIGN_LINK_UNSAFE', route, href })
    for (const issue of contactLinkIssues(tree)) blockers.push({ ...issue, route })
    for (const issue of contactTextIssues(literalTexts(tree), view.verifiedFacts)) blockers.push({ ...issue, route })
    for (const issue of linkAriaIssues(tree)) blockers.push({ ...issue, route })
    for (const issue of staleInstructionIssues(literalTexts(tree), view.design.stale)) blockers.push({ ...issue, route })
    for (const src of designAssets(view, route).unknown) blockers.push({ code: 'DESIGN_IMAGE_UNKNOWN', route, src, known: knownImages(view), note: 'This picture does not exist: the page would show an empty frame. Use one of `known` (an asset id or its file path), or remove the picture.' })
    for (const finding of auditDesignClaims(tree, briefOf(view), { hours: view.verifiedFacts?.hours })) blockers.push({ ...finding, route })
    for (const finding of statementClaims(literalTexts(tree), { ownerText: corpusOf(briefOf(view)).join(' '), accepted: reviewOf(view.design).accepted,
      posts: Boolean(designFormTarget(view.forms?.submitForm).endpoint) })) blockers.push({ ...finding, route })
    for (const issue of splitPhoneIssues(tree, view.verifiedFacts)) blockers.push({ ...issue, route })
    for (const text of literalTexts(bindDesignTree(tree, data).tree)) if (TECH_TEXT.test(text)) { blockers.push({ code: 'DESIGN_TECH_TEXT', route, text: text.slice(0, 80), detail: 'This sentence explains how the site is built. A visitor needs to know what happens when they press send ("your mail app opens"), not that there is no server.' }); break }
    for (const issue of [...formConsentIssues(bindDesignTree(tree, data).tree, view.trade, view.locale), ...emergencyIssues(bindDesignTree(tree, data).tree, view.trade)]) blockers.push({ ...issue, route })
    for (const { piece, detail } of pieceProblems(bindDesignTree(tree, data).tree, view)) blockers.push({ code: 'DESIGN_PIECE_INVALID', route, piece, detail })
  }
  for (const fact of factsNotShown(view)) blockers.push({ code: 'DESIGN_FACT_NOT_SHOWN', fact })
  for (const issue of homeIssues(view)) blockers.push({ ...issue, route: '/' })
  for (const issue of limitIssues(view)) blockers.push(issue)
  for (const issue of businessInfoIssues(view)) blockers.push(issue)
  for (const { route, sentences, high, low, shown, why } of addedTextOf(view)) blockers.push({ code: 'DESIGN_ADDED_TEXT_UNREVIEWED', route, sentences, high, low, shown, why,
      note: 'Waiting for the owner. Keep useful sentences in and show them to the owner; do not delete them to clear this.' })
  return blockers
}

export { bindingsIn }

// Pages a site like this one could have, read from the owner's own content. Lets an agent make a real site, not one long page.
export function suggestPages(view) {
  const skip = new Set([view.globals?.headerSectionId, view.globals?.footerSectionId, 'hero', 'contact'])
  const listed = Object.entries(view.sections).filter(([id, { props }]) => !skip.has(id) &&
    Object.values(props ?? {}).some((value) => Array.isArray(value) && value.length >= 3))
  const pages = listed.slice(0, 3).map(([id, { props }]) => ({ route: '/' + id, title: props.title ?? id, sectionIds: [id] }))
  const facts = view.verifiedFacts ?? {}
  if ((facts.address || facts.hours) && (facts.phone || facts.email)) {
    pages.push({ route: '/visit', title: view.locale?.startsWith('ko') ? '오시는 길' : 'Visit', sectionIds: view.sections.contact ? ['contact'] : [] })
  }
  return pages.filter(({ route }) => !view.pages.some((page) => page.route === route)).slice(0, 4)
}
