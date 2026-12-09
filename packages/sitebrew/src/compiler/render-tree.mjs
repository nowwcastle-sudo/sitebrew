import { widgetTree } from './widgets.mjs'

export const mediaUrl = (path) => '/media/' + path.split(/[\\/]/).map(encodeURIComponent).join('/')

export function designAttributes({ layoutSkeleton, axes } = {}) {
  return {
    ...(layoutSkeleton ? { 'data-sb-layout': layoutSkeleton } : {}),
    ...Object.fromEntries(['header', 'surface', 'button', 'radius', 'shadow', 'texture', 'display', 'table', 'input']
      .filter((axis) => axes?.[axis]).map((axis) => ['data-sb-' + axis, axes[axis]])),
  }
}

const text = (value) => typeof value === 'string' && value.trim() ? value : null
const scalar = (value) => Number.isFinite(value) ? String(value) : text(value)
const list = (value) => Array.isArray(value) ? value : []
const propsList = (props, ...keys) => keys.map((key) => list(props[key])).find((items) => items.length) ?? []
const hasHeading = (item) => typeof item !== 'string' && (item.tag === 'h1' || item.children.some(hasHeading))

function richSections(region, n, href, bento) {
  const grids = [
    ['items', 'sb-grid' + (bento ? ' sb-bento-grid' : ''), propsList(region.props, 'items', 'features', 'cards', 'services', 'steps')],
    ['metrics', 'sb-metrics-strip', propsList(region.props, 'metrics', 'stats')],
    ['plans', 'sb-pricing-grid', propsList(region.props, 'plans', 'tiers')],
    ['quotes', 'sb-quotes-grid', propsList(region.props, 'testimonials', 'quotes')],
    ['faqs', 'sb-faq-list', propsList(region.props, 'faqs')],
  ]
  return grids.map(([group, className, items]) => {
    const children = items.map((raw, i) => {
      if (raw == null) return null
      const item = typeof raw === 'string' ? { title: raw } : raw
      const id = group + '-' + i
      const part = (tag, suffix, value, attrs = {}) => {
        const content = scalar(value)
        return content == null ? null : n(tag, id + '-' + suffix, attrs, content)
      }
      const title = item.title ?? item.name ?? item.label
      const body = item.description ?? item.body ?? item.summary
      const link = (primary = false) => {
        const target = href(item.href ?? item.ctaHref ?? item.link?.href ?? item.link)
        const label = item.linkLabel ?? item.ctaLabel ?? item.link?.label ?? title
        return target && text(label) ? n('a', id + '-link', { className: primary ? 'sb-cta' : 'sb-cta-secondary', href: target }, label) : null
      }
      switch (group) {
        case 'items':
          if (region.widget === 'widget-menu-filter' || !(text(title) || text(body))) return null
          return n('article', id, { className: 'sb-card sb-surface' },
            part('span', 'index', item.tag ?? item.eyebrow ?? String(i + 1).padStart(2, '0'), { className: 'sb-card-index' }),
            part('h3', 'title', title), part('p', 'body', body), part('small', 'meta', item.meta), link())
        case 'metrics': {
          const value = part('p', 'value', item.value ?? item.amount ?? item.number, { className: 'sb-metric-value' })
          return value ? n('article', id, { className: 'sb-metric-card sb-surface' },
            value, part('p', 'label', title), part('small', 'note', item.note ?? body)) : null
        }
        case 'plans': {
          if (region.widget === 'widget-pricing-calculator' || !(text(title) || scalar(item.price))) return null
          const features = list(item.features).map((feature, j) =>
            part('li', 'feature-' + j, feature?.title ?? feature?.label ?? feature?.description ?? feature))
          return n('article', id, { className: 'sb-tier-card sb-surface' + (item.featured === true ? ' sb-tier-featured' : '') },
            n('div', id + '-copy', { className: 'sb-tier-copy' }, part('h3', 'title', title),
              part('p', 'price', item.price, { className: 'sb-tier-price' }), part('p', 'body', body),
              features.some(Boolean) ? n('ul', id + '-features', {}, features) : null), link(item.featured === true))
        }
        case 'quotes': {
          const quote = item.quote ?? item.text ?? item.content ?? body ?? title
          const attribution = [item.author?.name ?? item.author ?? item.name, item.role ?? item.author?.role]
            .map(text).filter(Boolean).join(' · ')
          return text(quote) ? n('figure', id, { className: 'sb-quote-card sb-surface' },
            part('blockquote', 'quote', quote), part('figcaption', 'attribution', attribution)) : null
        }
        case 'faqs':
          return region.widget !== 'widget-faq-search' && text(item.question ?? title) && text(item.answer ?? body)
            ? n('details', id, {}, part('summary', 'question', item.question ?? title), part('p', 'answer', item.answer ?? body)) : null
      }
    })
    return children.some(Boolean) ? n('div', group + '-group', { className }, children) : null
  })
}

// Both surfaces consume the same text nodes, elements and Sitebrew identities.
export function buildRenderTree(document, { routeUrl = (route) => route, assetUrl = mediaUrl } = {}) {
  const { page, header, footer, sections, brandName, navLinks, contactLink, footerContactLink, submitForm, labels, layoutSkeleton } = document
  const design = designAttributes(document)
  const node = (region, tag, id, attributes, ...children) => ({
    tag,
    attributes: {
      'data-sb-page': page.id,
      'data-sb-section': region.id,
      'data-sb-component': region.componentId,
      'data-sb-element': id,
      ...attributes,
    },
    children: children.flat().filter((child) => child != null),
  })
  const home = navLinks.find(({ route }) => route === '/')?.route ?? navLinks[0]?.route ?? page.route
  const linkHref = (value) => {
    if (typeof value !== 'string' || /[\s\\\x00-\x1f]/.test(value)) return null
    const local = navLinks.find(({ route }) => route === value)?.route ??
      (value === '/' || value === page.route ? value : null)
    return local ? routeUrl(local) : /^(?:https?:\/\/[^/]|#[\p{L}\w-]|mailto:[^?]|tel:[+\d])/iu.test(value) ? value : null
  }
  const nav = (n) => n('nav', 'nav', { className: 'sb-nav', 'aria-label': labels.nav },
    navLinks.map(({ route, label, active }, index) => n('a', 'nav-' + index,
      { href: routeUrl(route), ...(active ? { 'aria-current': 'page' } : {}) }, label)))
  const brand = (n) => n('a', 'brand', { className: 'sb-brand', href: routeUrl(home) }, brandName)
  const facts = (region, n) => Object.entries(region.facts).map(([key, value]) => n('p', 'fact-' + key, {}, String(value)))
  const contents = (region, n, index = -1) => {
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
      actions,
    ]
    const widget = region.widget ? widgetTree(region.widget, region.props, document.locale, n) : null
    const custom = region.kind === 'l2-custom' ? n('div', 'custom', { 'data-sb-l2-module': region.componentId },
      (function customNode(item, key) {
        if (typeof item === 'string') return item
        return n(item.tag, key, item.attributes, item.children.map((child, i) => customNode(child, key + '-' + i)))
      })(region.custom ?? { tag: 'div', attributes: {}, children: [] }, 'custom-content')) : null
    const media = region.assets.map((asset) => {
      const id = 'media-' + asset.id
      return n('figure', id + '-figure', { className: 'sb-media-frame sb-surface' },
        n('img', id, { src: assetUrl(asset.path), alt: asset.alt, decoding: 'async' }),
        asset.previewOnly && asset.slotType === 'real-required'
          ? n('figcaption', id + '-badge', { className: 'sb-preview-badge' }, 'PREVIEW ONLY') : null)
    })
    if (index < 0) return [copy, widget, custom, media].flat()
    const factItems = facts(region, n)
    const factsStrip = factItems.length ? n('div', 'facts', { className: 'sb-facts-strip' }, factItems) : null
    const rich = richSections(region, n, linkHref, layoutSkeleton === 'bento')
    const bodyContent = [n('div', 'rich', { className: 'sb-rich' }, rich), widget, custom]
    if (index > 0) return [n('div', 'section-head', { className: 'sb-section-head' }, copy), ...bodyContent, factsStrip, ...media]
    const sideFacts = layoutSkeleton === 'bento' ? factsStrip : null
    const summary = n('div', 'hero-summary', { className: 'sb-hero-summary', 'aria-hidden': 'true' }, brandName)
    const aside = n('div', 'hero-aside', { className: 'sb-hero-aside' }, media.length ? media : sideFacts ? [] : summary, sideFacts)
    return [n('div', 'hero-grid', { className: 'sb-hero-grid' }, n('div', 'hero-copy', { className: 'sb-hero-copy' }, copy), aside),
      sideFacts ? null : factsStrip, ...bodyContent]
  }
  const contactRegion = sections.find((section) => /contact|form/i.test(section.componentId)) ?? sections.at(-1) ?? footer
  const contact = (region, n) => {
    if (region !== contactRegion) return null
    const link = contactLink && n('a', 'contact', { href: contactLink.href }, contactLink.label)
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
  const forRegion = (region) => (tag, id, attrs, ...children) => node(region, tag, id, attrs, ...children)
  const h = forRegion(header), f = forRegion(footer)
  const footerContact = footerContactLink && !(contactRegion === footer && contactLink)
    ? f('a', 'footer-contact', { href: footerContactLink.href }, footerContactLink.label) : null
  return [
    h('header', 'header', { className: 'sb-header', ...design },
      h('div', 'header-content', { className: 'sb-container sb-header-inner' }, brand(h), nav(h),
        h('div', 'header-copy', { className: 'sb-header-copy' }, contents(header, h), facts(header, h)))),
    {
      tag: 'main', attributes: { 'data-sb-page': page.id, className: 'sb-container', ...design },
      children: sections.length ? sections.map((region, index) => {
        const n = forRegion(region)
        return n('section', 'section', { className: index === 0 ? 'sb-section sb-hero' : 'sb-section', ...design },
          contents(region, n, index), contact(region, n))
      }) : [{ tag: 'h1', attributes: { 'data-sb-page': page.id }, children: [page.title] }],
    },
    f('footer', 'footer', { className: 'sb-footer', ...design },
      f('div', 'footer-content', { className: 'sb-container sb-footer-grid' },
        f('div', 'footer-brand', { className: 'sb-footer-brand' }, brand(f), contents(footer, f)), nav(f),
        f('div', 'footer-facts', { className: 'sb-footer-facts' }, facts(footer, f), footerContact, contact(footer, f)))),
  ]
}
