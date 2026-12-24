// Section layouts that give the three candidates different page structure.
// Markup differences live here; looks live in core/theme.css under [data-sb-topology].
const ordered = (primary) => (_h, { head, groups, media, facts, contact }) =>
  [head, ...primary.map((name) => groups[name]), ...Object.keys(groups).filter((name) => !primary.includes(name))
    .map((name) => groups[name]), facts, ...media, contact]
const standard = (_h, { head, rich, facts, media, contact }) => [head, rich, facts, ...media, contact]

export const VARIANT_TOPOLOGIES = Object.freeze({
  'features/price-list': ordered(['items']),
  'features/color-blocks': ordered(['items']),
  'social-proof/quote-cards': ordered(['quotes']),
  'social-proof/quote-columns': ordered(['quotes']),
  'faq/open-grid': (_h, { head, rich, facts, media, contact }) => [head, rich, facts, ...media, contact],
  'content/split-lead': standard,
  'content/statement': standard,
  'contact/centered-band': (h, { head, rich, facts, media, contact }) =>
    h('div', 'contact-band', { className: 'sb-full-bleed sb-contact-band' },
      h('div', 'contact-band-inner', { className: 'sb-container sb-contact-band-inner' }, head, facts, contact, rich, media)),
})
