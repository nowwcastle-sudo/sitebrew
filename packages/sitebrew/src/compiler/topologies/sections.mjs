
import { VARIANT_TOPOLOGIES } from './sections-variants.mjs'

export const text = (value) => typeof value === 'string' && value.trim() ? value : null
const scalar = (value) => Number.isFinite(value) ? String(value) : text(value)
const list = (value) => Array.isArray(value) ? value : []
const propsList = (props, ...keys) => keys.map((key) => list(props[key])).find((items) => items.length) ?? []

export function richGroups(region, n, href, topologyId, itemHeadingTag = 'h3') {
  const bento = topologyId === 'features/bento-asymmetric'
  const zigzag = topologyId === 'features/zigzag-split'
  const grids = [
    ['items', 'sb-grid' + (bento ? ' sb-bento-grid' : ''), propsList(region.props, 'items', 'features', 'cards', 'services', 'steps')],
    ['metrics', 'sb-metrics-strip', propsList(region.props, 'metrics', 'stats')],
    ['plans', 'sb-pricing-grid', propsList(region.props, 'plans', 'tiers')],
    ['quotes', 'sb-quotes-grid', propsList(region.props, 'testimonials', 'quotes')],
    ['faqs', 'sb-faq-list', propsList(region.props, 'faqs')],
  ]
  return Object.fromEntries(grids.map(([group, className, items]) => {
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
        case 'items': {
          if (region.widget === 'widget-menu-filter' || !(text(title) || text(body))) return null
          if (topologyId === 'features/price-list') {
            return n('article', id, { className: 'sb-price-row' },
              part(itemHeadingTag, 'title', title), n('span', id + '-leader', { className: 'sb-price-leader', 'aria-hidden': 'true' }),
              part('p', 'meta', item.meta, { className: 'sb-card-meta' }), part('p', 'body', body), link())
          }
          // Auto numbers are structural only in ledger/zigzag rows; in card grids they read as generated filler.
          const numbered = zigzag || topologyId === 'features/spec-ledger'
          const index = part('span', 'index', item.tag ?? item.eyebrow ?? (numbered ? String(i + 1).padStart(2, '0') : null), { className: 'sb-card-index' })
          return n('article', id, { className: 'sb-card sb-surface' },
            zigzag ? n('div', id + '-accent', { className: 'sb-zigzag-accent' }, index) : index,
            n('div', id + '-copy', { className: 'sb-card-copy' },
              part(itemHeadingTag, 'title', title), part('p', 'body', body), part('p', 'meta', item.meta, { className: 'sb-card-meta' }), link()))
        }
        case 'metrics': {
          const value = part('p', 'value', item.value ?? item.amount ?? item.number, { className: 'sb-metric-value' })
          return value ? n('article', id, { className: 'sb-metric-card sb-surface' },
            value, part('p', 'label', title), part('small', 'note', item.note ?? body)) : null
        }
        case 'plans': {
          if (region.widget === 'widget-pricing-calculator' || !(text(title) || scalar(item.price))) return null
          const features = list(item.features).map((feature, j) =>
            part('li', 'feature-' + j, feature?.title ?? feature?.label ?? feature?.description ?? feature))
          const recommended = item.featured === true || item.recommended === true
          return n('article', id, { className: 'sb-tier-card sb-surface' + (recommended ? ' sb-tier-featured' : '') },
            n('div', id + '-copy', { className: 'sb-tier-copy' }, part(itemHeadingTag, 'title', title),
              part('p', 'price', item.price, { className: 'sb-tier-price' }), part('p', 'body', body),
              features.some(Boolean) ? n('ul', id + '-features', {}, features) : null), link(recommended))
        }
        case 'quotes': {
          const quote = item.quote ?? item.text ?? item.content ?? body ?? title
          const attribution = [item.author?.name ?? item.author ?? item.name, item.role ?? item.author?.role]
            .map(text).filter(Boolean).join(' · ')
          return text(quote) ? n('figure', id, { className: 'sb-quote-card sb-surface' },
            part('blockquote', 'quote', quote), part('figcaption', 'attribution', attribution)) : null
        }
        case 'faqs':
          if (topologyId === 'faq/open-grid' && text(item.question ?? title) && text(item.answer ?? body)) {
            return n('article', id, { className: 'sb-qa' }, part(itemHeadingTag, 'question', item.question ?? title), part('p', 'answer', item.answer ?? body))
          }
          return region.widget !== 'widget-faq-search' && text(item.question ?? title) && text(item.answer ?? body)
            ? n('details', id, {}, part('summary', 'question', item.question ?? title), part('p', 'answer', item.answer ?? body)) : null
      }
    })
    return [group, children.some(Boolean) ? n('div', group + '-group', { className }, children) : null]
  }))
}

const standard = (_h, { head, rich, facts, media, contact }) => [head, rich, facts, ...media, contact]
const withGroups = (primary) => (_h, { head, groups, media, facts, contact }) =>
  [head, ...primary.map((name) => groups[name]), ...Object.keys(groups).filter((name) => !primary.includes(name))
    .map((name) => groups[name]), facts, ...media, contact]

export const SECTION_TOPOLOGIES = Object.freeze({
  'features/zigzag-split': withGroups(['items']),
  'features/spec-ledger': withGroups(['items', 'metrics']),
  'features/bento-asymmetric': withGroups(['items']),
  'features/big-metric-band': (h, { head, groups, facts, media, contact }) => [
    h('div', 'metric-band', { className: 'sb-metric-band' }, groups.metrics, facts, head),
    groups.items, groups.plans, groups.quotes, groups.faqs, ...media, contact,
  ],
  'features/cards-grid': withGroups(['items']),
  'pricing/tier-matrix': withGroups(['plans']),
  'social-proof/editorial-quote': withGroups(['quotes']),
  'social-proof/logo-ribbon': (h, { head, rich, facts, media, contact }) => [
    h('div', 'trust-ribbon', { className: 'sb-trust-ribbon' }, head, rich, media, facts), contact,
  ],
  'faq/split-accordion': (h, { head, rich, facts, media, contact }) => [
    h('div', 'faq-split', { className: 'sb-faq-split' }, head, rich), facts, ...media, contact,
  ],
  'cta/full-bleed-band': (h, { head, rich, facts, media, contact }) =>
    h('div', 'conversion-band', { className: 'sb-full-bleed sb-conversion-band' },
      h('div', 'conversion-copy', { className: 'sb-container sb-conversion-copy' }, head, rich, facts, media, contact)),
  'stats/metric-strip': withGroups(['metrics']),
  'contact/split-form': (h, { head, rich, facts, media, contact }) => [
    h('div', 'contact-layout', { className: 'sb-contact-layout' },
      h('div', 'contact-intro', {}, head, facts), contact, rich, media),
  ],
  'content/editorial': standard,
  ...VARIANT_TOPOLOGIES,
})
