// Per-candidate page structure: which layout each kind of section gets and in what order
// the sections appear. Pure functions over contentCore; no I/O.
import { resolveSectionTopology } from '../compiler/topologies/index.mjs'

const KIND_BY_PREFIX = [
  [/^(?:social-proof|proof|trust|testimonial)/i, 'proof'],
  [/^(?:faq)/i, 'faq'],
  [/^(?:features|content\/cards|pricing|menu|services)/i, 'offer'],
  [/^(?:content|about|story)/i, 'story'],
  [/^(?:contact|form|cta)/i, 'close'],
  [/^(?:hero)/i, 'hero'],
]

export const sectionKind = (section) => {
  const id = String(section?.topologyId ?? section?.componentId ?? '')
  return KIND_BY_PREFIX.find(([pattern]) => pattern.test(String(section?.componentId ?? id)))?.[1] ?? 'other'
}

const hasPrices = (section) => (section.props?.items ?? []).some((item) => item && typeof item === 'object' && item.meta)

// Order is the sequence of section kinds after the hero; "close" always stays last.
export const LAYOUT_PROFILES = Object.freeze({
  a: { order: ['offer', 'story', 'proof', 'faq'],
    topologies: { offer: (s) => hasPrices(s) ? 'features/price-list' : 'features/spec-ledger', proof: () => 'social-proof/editorial-quote',
      faq: () => 'faq/split-accordion', story: () => 'content/editorial', close: () => 'contact/split-form' } },
  b: { order: ['proof', 'offer', 'faq', 'story'],
    topologies: { offer: () => 'features/cards-grid', proof: () => 'social-proof/quote-cards',
      faq: () => 'faq/open-grid', story: () => 'content/split-lead', close: () => 'contact/centered-band' } },
  c: { order: ['story', 'offer', 'proof', 'faq'],
    topologies: { offer: () => 'features/zigzag-split', proof: () => 'social-proof/quote-columns',
      faq: () => 'faq/split-accordion', story: () => 'content/statement', close: () => 'contact/split-form' } },
})

const pinned = (section) => Boolean(section.topologyId || section.props?.topology)

export function layoutFor(candidateId, { pages = [], sections = {} } = {}) {
  const profile = LAYOUT_PROFILES[candidateId]
  const sectionOverrides = {}
  const sectionOrder = {}
  if (!profile) return { sectionOverrides, sectionOrder }
  for (const page of pages) {
    const ids = (page.sectionIds ?? []).filter((id) => sections[id])
    const byKind = Object.groupBy(ids, (id) => sectionKind(sections[id]))
    for (const [kind, kindIds] of Object.entries(byKind)) {
      const pick = profile.topologies[kind]
      if (!pick) continue
      for (const id of kindIds) {
        if (sections[id].kind === 'block' && !pinned(sections[id]) && !sections[id].hidden) {
          const topologyId = pick(sections[id])
          if (resolveSectionTopology({ ...sections[id] }) !== topologyId) sectionOverrides[id] = { topologyId }
        }
      }
    }
    const rank = (id) => {
      const kind = sectionKind(sections[id])
      if (kind === 'hero') return -1
      if (kind === 'close') return 99
      const index = profile.order.indexOf(kind)
      return index === -1 ? 50 : index
    }
    const sorted = [...ids].sort((x, y) => rank(x) - rank(y) || ids.indexOf(x) - ids.indexOf(y))
    if (sorted.some((id, i) => id !== ids[i]) && ids.length === (page.sectionIds ?? []).length) sectionOrder[page.id] = sorted
  }
  return { sectionOverrides, sectionOrder }
}
