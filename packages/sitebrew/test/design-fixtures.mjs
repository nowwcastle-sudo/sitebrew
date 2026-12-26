// Shared by the design tests: one small bakery record, and the same record with hours, a priced menu and the built-in pieces.
export const brief = (html, css = 'h1{color:red}') => ({
  projectId: 'sb-design-test', brief: {}, contentCore: {
    locale: 'ko', archetypePreset: 'local', brand: { name: '하루 제과점' },
    pages: [{ id: 'home', route: '/', title: '하루 제과점', sectionIds: ['hero'] }],
    sections: { hero: { id: 'hero', kind: 'block', componentId: 'hero/band', props: { headline: '매일 굽는 빵', ctaLabel: '메뉴 보기' }, assetIds: [], factRefs: [] } },
    assets: {}, verifiedFacts: { hours: '매일 07:00 – 20:00', phone: '02-3446-8821' },
    candidates: { a: { design: { pages: { '/': html }, css } } },
  },
})

export const pieceBrief = (html, extra = {}) => {
  const base = brief(html)
  base.contentCore.verifiedFacts = { hours: 'Daily 09:00 – 17:00', phone: '02-3446-8821', timezone: 'Europe/London', ...extra }
  base.contentCore.sections.menu = { id: 'menu', kind: 'block', componentId: 'features/cards-grid', assetIds: [], factRefs: [],
    props: { title: 'Menu', items: [{ title: 'Salt bread', meta: '3,800원' }, { title: 'Latte', meta: '4,500원' }] } }
  base.contentCore.locale = 'en'
  return base
}
export const pieceHtml = '<main><h1>{{brand.name}}</h1><ul class="week" data-sb-piece="hours-week"></ul>' +
  '<div class="tabs" data-sb-piece="tabs"><section><h3>Bread</h3><p>Baked daily.</p></section><section><h3>Coffee</h3><p>Brewed to order.</p></section></div>' +
  '<div class="order" data-sb-piece="order-total" data-sb-from="menu"></div></main>'
