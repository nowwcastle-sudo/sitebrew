import { widgetTree } from './widgets.mjs'

export const mediaUrl = (path) => '/media/' + path.split(/[\\/]/).map(encodeURIComponent).join('/')

// Both surfaces consume the same text nodes, elements and Sitebrew identities.
export function buildRenderTree(document, { routeUrl = (route) => route, assetUrl = mediaUrl } = {}) {
  const { page, header, footer, sections, brandName, navLinks, contactLink, submitForm, labels } = document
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
  const text = (value) => typeof value === 'string' && value.trim() ? value : null
  const home = navLinks.find(({ route }) => route === '/')?.route ?? navLinks[0]?.route ?? page.route
  const hasHeading = (item) => typeof item !== 'string' && (item.tag === 'h1' || item.children.some(hasHeading))
  const contents = (region, index) => {
    const n = (tag, id, attributes, ...children) => node(region, tag, id, attributes, ...children)
    const { headline, title, subheadline, body, ctaLabel, ctaHref } = region.props
    const customHeading = index === 0 && region.custom && hasHeading(region.custom)
    const heading = customHeading ? null : text(headline) ?? text(title) ?? (index === 0 ? page.title : null)
    const target = navLinks.find(({ route }) => route === ctaHref)?.route ??
      (ctaHref === '/' || ctaHref === page.route ? ctaHref : null)
    return [
      heading && n(index === 0 ? 'h1' : index > 0 ? 'h2' : 'p', 'headline', {}, heading),
      text(subheadline) && n('p', 'subheadline', {}, subheadline),
      text(body) && n('p', 'body', {}, body),
      region.widget && widgetTree(region.widget, region.props, document.locale, n),
      region.custom && n('div', 'custom', { 'data-sb-l2-module': region.componentId },
        (function customNode(item, key) {
          if (typeof item === 'string') return item
          return n(item.tag, key, item.attributes, item.children.map((child, i) => customNode(child, key + '-' + i)))
        })(region.custom, 'custom-content')),
      text(ctaLabel) && (target || contactLink
        ? n('a', 'cta', { className: 'sb-cta', href: target ? routeUrl(target) : contactLink.href }, ctaLabel)
        : n('span', 'cta', {}, ctaLabel)),
      ...Object.entries(region.facts).map(([key, value]) => n('p', 'fact-' + key, {}, String(value))),
      ...region.assets.map((asset) => {
        const id = 'media-' + asset.id
        return n('figure', id + '-figure', {},
          n('img', id, { src: assetUrl(asset.path), alt: asset.alt, decoding: 'async' }),
          asset.previewOnly && asset.slotType === 'real-required'
            ? n('figcaption', id + '-badge', { className: 'sb-preview-badge' }, 'PREVIEW ONLY') : null)
      }),
    ]
  }
  const contactRegion = sections.find((section) => /contact|form/i.test(section.componentId)) ?? sections.at(-1) ?? footer
  const contact = (region) => {
    if (region !== contactRegion) return []
    const n = (tag, id, attributes, ...children) => node(region, tag, id, attributes, ...children)
    const nodes = []
    if (contactLink) nodes.push(n('a', 'contact', { href: contactLink.href }, contactLink.label))
    if (submitForm) {
      const { provider, endpoint, emailLabel, messageLabel, submitLabel } = submitForm
      nodes.push(n('form', 'form', {
        className: 'sb-form', ...(endpoint ? { method: 'post', action: endpoint } : {}), 'data-sb-provider': provider,
      },
      n('label', 'email-label', {}, emailLabel, n('input', 'email', { name: 'email', type: 'email', required: true })),
      n('label', 'message-label', {}, messageLabel, n('textarea', 'message', { name: 'message', required: true })),
      n('button', 'submit', endpoint ? { type: 'submit' } : { type: 'button', disabled: true }, submitLabel),
      n('output', 'status', { role: 'status', 'aria-live': 'polite' })))
    }
    return nodes
  }
  return [
    node(header, 'header', 'header', { className: 'sb-header' },
      node(header, 'div', 'header-content', { className: 'sb-container' },
        node(header, 'a', 'brand', { href: routeUrl(home) }, brandName),
        node(header, 'nav', 'nav', { className: 'sb-nav', 'aria-label': labels.nav },
          navLinks.map(({ route, label, active }, index) => node(header, 'a', 'nav-' + index,
            { href: routeUrl(route), ...(active ? { 'aria-current': 'page' } : {}) }, label))),
        contents(header))),
    {
      tag: 'main', attributes: { 'data-sb-page': page.id, className: 'sb-container' },
      children: sections.length ? sections.map((region, index) => node(region, 'section', 'section',
        { className: index === 0 ? 'sb-section sb-hero' : 'sb-section' }, contents(region, index), contact(region))) :
        [{ tag: 'h1', attributes: { 'data-sb-page': page.id }, children: [page.title] }],
    },
    node(footer, 'footer', 'footer', { className: 'sb-footer' },
      node(footer, 'div', 'footer-content', { className: 'sb-container' }, contents(footer), contact(footer))),
  ]
}
