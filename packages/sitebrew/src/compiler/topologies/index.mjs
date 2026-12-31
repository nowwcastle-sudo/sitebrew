import { widgetTree, widgetHasData } from '../widgets.mjs'
import { heroArt } from './art.mjs'
import { HERO_TOPOLOGIES } from './heroes.mjs'
import { SECTION_TOPOLOGIES, richGroups, text } from './sections.mjs'
import { HEADER_TOPOLOGY, FOOTER_TOPOLOGY, headerTree, footerTree } from './chrome.mjs'

export { HERO_TOPOLOGIES, TOPOLOGY_FAMILIES } from './heroes.mjs'
export { SECTION_TOPOLOGIES } from './sections.mjs'

const heroAliases = {
  hero: 'hero/editorial-statement',
  'hero/band': 'hero/banded-full-bleed',
}
const sectionAliases = {
  'features/cards': 'features/spec-ledger',
  'content/cards': 'features/spec-ledger',
  'data/strip': 'stats/metric-strip',
  'pricing/tiers': 'pricing/tier-matrix',
  'proof/quotes': 'social-proof/editorial-quote',
  'faq/list': 'faq/split-accordion',
  'form/contact': 'contact/split-form',
  cta: 'cta/full-bleed-band',
}
const topology = (ids, registry, aliases) => ids
  .map((id) => typeof id === 'string' && Object.hasOwn(aliases, id) ? aliases[id] : id)
  .find((id) => typeof id === 'string' && Object.hasOwn(registry, id))

export function isHeroRegion(region) {
  return region.kind === 'block' && (
    /(?:^|[/:_-])hero(?:$|[/:_-])/i.test(region.componentId) ||
    Boolean(topology([region.props?.topology, region.topologyId], HERO_TOPOLOGIES, heroAliases)))
}

export function resolveHeroTopology(region, heroTopology) {
  return topology([region.topologyOverride, heroTopology, region.props?.topology, region.topologyId, region.componentId],
    HERO_TOPOLOGIES, heroAliases) ?? heroAliases.hero
}

export function resolveSectionTopology(region) {
  return topology([region.topologyOverride, region.props?.topology, region.topologyId, region.componentId],
    SECTION_TOPOLOGIES, sectionAliases) ??
    (region.kind !== 'block' ? 'content/editorial'
      : /^(?:cta)(?:[/:_-]|$)/i.test(region.componentId) ? 'cta/full-bleed-band'
        : /(?:contact|form)/i.test(region.componentId) ? 'contact/split-form' : 'content/editorial')
}

export const mediaUrl = (path) => '/media/' + path.split(/[\\/]/).map(encodeURIComponent).join('/')

export function normalizeCtaHref(value) {
  if (typeof value !== 'string' || /[\\\x00-\x1f\x7f]/.test(value)) return null
  const href = value.trim()
  if (!href) return ''
  if (/\s/.test(href)) return null
  if (/^(?:\/(?!\/)|#|mailto:[^?]|tel:[+\d])/i.test(href)) return href
  if (/^https?:\/\/[^/]/i.test(href)) {
    try {
      const url = new URL(href)
      if (url.hostname && !url.username && !url.password) return href
    } catch {}
  }
  return null
}

export function designAttributes({ layoutSkeleton, axes, trade, scriptDisplay, heavyDisplay } = {}) {
  return {
    ...(trade ? { 'data-sb-trade': trade } : {}),
    ...(scriptDisplay ? { 'data-sb-script': 'true' } : {}),
    ...(heavyDisplay ? { 'data-sb-heavy': 'true' } : {}),
    ...(layoutSkeleton ? { 'data-sb-layout': layoutSkeleton } : {}),
    ...Object.fromEntries(['header', 'surface', 'button', 'radius', 'shadow', 'texture', 'display', 'table', 'input']
      .filter((axis) => axes?.[axis]).map((axis) => ['data-sb-' + axis, axes[axis]])),
  }
}

const hasHeading = (item) => typeof item !== 'string' && (item.tag === 'h1' || item.children.some(hasHeading))
const h = (tag, attributes, ...children) => ({ tag, attributes, children: children.flat(Infinity).filter((child) => child != null) })

// Both surfaces consume the same text nodes, elements and Sitebrew identities.
export function buildRenderTree(document, { routeUrl = (route) => route, assetUrl = mediaUrl } = {}) {
  // An agent-written page replaces the recipe layout; the tree was checked and bound before it got here.
  if (document.design) {
    const rewriteMedia = (url) => /^\/media\//.test(url ?? '')
      ? assetUrl(url.slice(7).split('/').map(decodeURIComponent).join('/'))
      : url
    const rewriteSrcSet = (srcSet) => typeof srcSet !== 'string' ? srcSet
      : srcSet.split(',').map((part) => {
        const trimmed = part.trim()
        if (!trimmed) return trimmed
        const space = trimmed.search(/\s/)
        if (space === -1) return rewriteMedia(trimmed)
        return rewriteMedia(trimmed.slice(0, space)) + trimmed.slice(space)
      }).join(', ')
    const mapImages = (node) => typeof node === 'string' ? node : node.tag === 'img' || node.tag === 'source'
      ? {
        ...node,
        attributes: {
          ...node.attributes,
          ...(node.tag === 'img' ? { alt: node.attributes.alt ?? '' } : {}),
          ...(/^\/media\//.test(node.attributes.src ?? '') ? { src: rewriteMedia(node.attributes.src) } : {}),
          ...(typeof node.attributes.srcSet === 'string' ? { srcSet: rewriteSrcSet(node.attributes.srcSet) } : {}),
        },
      }
      : { ...node, children: node.children.map(mapImages) }
    return [{ tag: 'div', attributes: { className: 'sbd-root', 'data-sbd': document.design.scope, 'data-sb-page': document.page.id,
      'data-sb-brand': document.brandName ?? '', 'data-sb-route': document.page.route, 'data-sb-pages': String(document.navLinks?.length ?? 1) },
      children: document.design.tree.map(mapImages) }]
  }
  const { page, header, footer, brandName, navLinks, contactLink, footerContactLink, submitForm, labels } = document
  const sections = document.sections.filter(({ hidden }) => hidden !== true)
  const heroIndex = sections.findIndex(isHeroRegion)
  const design = designAttributes(document)
  const home = navLinks.find(({ route }) => route === '/')?.route ?? navLinks[0]?.route ?? page.route
  const linkHref = (value) => {
    const href = normalizeCtaHref(value)
    if (!href) return null
    if (!href.startsWith('/')) return href
    const suffix = href.search(/[?#]/)
    return suffix === -1 ? routeUrl(href) : routeUrl(href.slice(0, suffix)) + href.slice(suffix)
  }
  // One entry only repeats the brand link, so a one-page site gets no nav.
  // A one-page site gets jump links to its own sections instead of a lone link to itself.
  const anchors = navLinks.length < 2 ? sections.filter((region, index) => index > 0 && !isHeroRegion(region) &&
    resolveSectionTopology(region) !== 'contact/split-form' && resolveSectionTopology(region) !== 'contact/centered-band' &&
    typeof region.props?.headline === 'string' && [...region.props.headline].length <= 14).slice(0, 4) : []
  const nav = (n) => navLinks.length >= 2
    ? n('nav', 'nav', { className: 'sb-nav', 'aria-label': labels.nav },
      navLinks.map(({ route, label, active }, index) => n('a', 'nav-' + index,
        { href: routeUrl(route), ...(active ? { 'aria-current': 'page' } : {}) }, label)))
    : anchors.length >= 2 ? n('nav', 'nav', { className: 'sb-nav sb-nav-anchors', 'aria-label': labels.nav },
      anchors.map((region) => n('a', 'nav-' + region.id, { href: '#s-' + region.id }, region.props.headline))) : null
  const brand = (n) => n('a', 'brand', { className: 'sb-brand', href: routeUrl(home) }, brandName)
  const telHref = (value) => /^\+?[\d\s().-]{6,20}$/.test(String(value).trim()) ? 'tel:' + String(value).replace(/[^\d+]/g, '') : null
  const facts = (region, n) => Object.entries(region.facts).map(([key, value]) => {
    const tel = key === 'phone' ? telHref(value) : null
    return n('p', 'fact-' + key, {}, tel ? n('a', 'fact-' + key + '-link', { href: tel }, String(value)) : String(value))
  })
  const contents = (region, n, index = -1, topologyId) => {
    const { headline, title, subheadline, body, lead, eyebrow, badge, kicker, ctaLabel, ctaHref,
      secondaryCtaLabel, secondaryCtaHref } = region.props
    const customHeading = index === 0 && region.custom && hasHeading(region.custom)
    const heading = customHeading ? null : text(headline) ?? text(title) ?? (index === 0 ? page.title : null)
    const overline = text(eyebrow) ?? text(badge) ?? text(kicker)
    const intro = text(subheadline) ?? text(lead)
    const cta = (id, label, value, fallback, className) => {
      if (!text(label)) return null
      const href = linkHref(value) ?? fallback
      return href ? n('a', id, { className, href }, label) : n('span', id, {}, label)
    }
    const mainCta = cta('cta', ctaLabel, ctaHref, contactLink?.href, 'sb-cta')
    const secondaryCta = cta('cta-secondary', secondaryCtaLabel, secondaryCtaHref, null, 'sb-cta-secondary')
    const actions = mainCta || secondaryCta ? n('div', 'actions', { className: 'sb-actions' }, mainCta, secondaryCta) : null
    const copy = [
      overline && n('p', 'eyebrow', { className: 'sb-eyebrow' }, overline),
      heading && n(index === 0 ? 'h1' : index > 0 ? 'h2' : 'p', 'headline', {}, heading),
      intro && n('p', 'subheadline', {}, intro),
      text(body) && n('p', 'body', {}, body),
    ]
    const widget = region.widget && widgetHasData(region.widget, region.props) ? widgetTree(region.widget, region.props, document.locale, n) : null
    const custom = region.kind === 'l2-custom' ? n('div', 'custom', { 'data-sb-l2-module': region.componentId },
      (function customNode(item, key) {
        if (typeof item === 'string') return item
        return n(item.tag, key, item.attributes, item.children.map((child, i) => customNode(child, key + '-' + i)))
      })(region.custom ?? { tag: 'div', attributes: {}, children: [] }, 'custom-content')) : null
    const media = region.assets.map((asset) => {
      const id = 'media-' + asset.id
      if (asset.source === 'empty') {
        const { caption, button } = labels.emptyMedia[asset.slotType]
        return n('figure', id + '-figure', { className: 'sb-media-frame sb-media-empty',
          'data-sb-empty-media': 'true', 'data-sb-slot-type': asset.slotType, 'data-sb-asset': asset.id },
        n('figcaption', id + '-caption', {}, caption),
        n('button', id + '-guide', { type: 'button', className: 'sb-media-guide-btn',
          'data-sb-open-media-guide': asset.id }, button))
      }
      return n('figure', id + '-figure', { className: 'sb-media-frame sb-surface', 'data-sb-asset': asset.id },
        n('img', id, { src: assetUrl(asset.path), alt: asset.alt ?? '', decoding: 'async' }),
        asset.previewOnly && asset.slotType === 'real-required'
          ? n('figcaption', id + '-badge', { className: 'sb-preview-badge' }, 'PREVIEW ONLY') : null)
    })
    const art = isHeroRegion(region) && document.heroMotif && !region.assets.some(({ source }) => source !== 'empty')
      ? heroArt(n, document.heroMotif) : null
    const factItems = facts(region, n)
    const factsStrip = factItems.length ? n('div', 'facts', { className: 'sb-facts-strip' }, factItems) : null
    const groups = index < 0 ? {} : richGroups(region, n, linkHref, topologyId, index > 0 && heading ? 'h3' : 'h2')
    const rich = Object.values(groups).some(Boolean) ? n('div', 'rich', { className: 'sb-rich' }, Object.values(groups)) : null
    return { lead: copy, actions, facts: factsStrip, groups, rich, widget, custom, media: art ? [art, ...media] : media,
      head: n('div', 'section-head', { className: 'sb-section-head' }, copy, actions) }
  }
  const contactRegion = sections.find((section) => resolveSectionTopology(section) === 'contact/split-form')
    ?? sections.at(-1) ?? footer
  const contact = (region, n) => {
    if (region !== contactRegion) return null
    const link = contactLink && n('a', 'contact', { className: 'sb-cta', href: contactLink.href }, contactLink.label)
    if (!submitForm) return link
    const { provider, endpoint, emailLabel, messageLabel, submitLabel } = submitForm
    const form = n('form', 'form', {
      className: 'sb-form', ...(endpoint ? { method: 'post', action: endpoint } : {}), 'data-sb-provider': provider,
    },
    n('label', 'email-label', {}, emailLabel, n('input', 'email', { name: 'email', type: 'email', required: true, maxLength: 254, autoComplete: 'email' })),
    n('label', 'message-label', {}, messageLabel, n('textarea', 'message', { name: 'message', required: true, maxLength: 5000 })),
    n('div', 'form-trap', { hidden: true }, n('input', 'website', { name: 'website', tabIndex: -1, autoComplete: 'off',
      'aria-label': /^ko/i.test(document.locale) ? '이 칸은 비워 주세요' : 'Leave this blank' })),
    n('button', 'submit', { className: 'sb-cta', ...(endpoint ? { type: 'submit' } : { type: 'button', disabled: true }) }, submitLabel),
    n('output', 'status', { 'data-state': 'idle', role: 'status', 'aria-live': 'polite' }))
    return link ? n('div', 'contact-panel', { className: 'sb-contact-panel sb-surface' },
      n('div', 'contact-details', { className: 'sb-contact-details' }, link), form) : form
  }
  const forRegion = (region, topologyId) => (tag, id, attrs, ...children) =>
    h(tag, {
      'data-sb-page': page.id, 'data-sb-section': region.id, 'data-sb-component': region.componentId,
      'data-sb-element': id, 'data-sb-topology': topologyId, ...attrs,
    }, ...children)
  const chromeContent = (region, n) => {
    const { lead, actions, widget, custom, media } = contents(region, n)
    return [...lead, actions, widget, custom, ...media]
  }
  const headerNode = forRegion(header, HEADER_TOPOLOGY)
  const footerNode = forRegion(footer, FOOTER_TOPOLOGY)
  const footerContact = footerContactLink && !(contactRegion === footer && contactLink)
    ? footerNode('a', 'footer-contact', { href: footerContactLink.href }, footerContactLink.label) : null
  return [
    header.hidden !== true ? headerTree(headerNode, {
      design, mode: document.mode, locale: document.locale, brand: brand(headerNode), nav: nav(headerNode),
      call: document.callLink ? headerNode('a', 'header-call', { className: 'sb-header-call', href: document.callLink.href }, document.callLink.label) : null,
      content: [...chromeContent(header, headerNode), ...facts(header, headerNode)],
    }) : null,
    {
      tag: 'main', attributes: { 'data-sb-page': page.id, className: 'sb-container', ...design },
      children: sections.length ? sections.map((region, index) => {
        const hero = isHeroRegion(region)
        const heroOverride = index === heroIndex && !page.legal ? document.heroTopology : undefined
        const topologyId = hero ? (region.omitMediaLayout ? 'hero/editorial-statement' : resolveHeroTopology(region, heroOverride))
          : resolveSectionTopology(region)
        const n = forRegion(region, topologyId)
        const content = contents(region, n, index, topologyId)
        const contactNode = contact(region, n)
        const body = hero ? [HERO_TOPOLOGIES[topologyId](n, content), content.rich, contactNode]
          : [SECTION_TOPOLOGIES[topologyId](n, { ...content, contact: contactNode })]
        return n('section', 'section', { id: 's-' + region.id, className: hero ? 'sb-section sb-hero' : 'sb-section', ...design },
          ...body, content.widget, content.custom)
      }) : [{ tag: 'h1', attributes: { 'data-sb-page': page.id }, children: [page.title] }],
    },
    document.callLink ? footerNode('a', 'callbar', { className: 'sb-callbar', href: document.callLink.href },
      (/^ko/i.test(document.locale) ? '전화하기 · ' : 'Call · ') + document.callLink.label) : null,
    footer.hidden !== true ? footerTree(footerNode, {
      design, brand: brand(footerNode), nav: nav(footerNode), content: chromeContent(footer, footerNode),
      facts: facts(footer, footerNode), footerContact, contact: contact(footer, footerNode),
    }) : null,
  ].filter(Boolean)
}
