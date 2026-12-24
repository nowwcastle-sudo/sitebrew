// Which kind of business a brief describes, and which design choices suit it.
// Pure data and functions: no I/O. The trade picks recipes, mode and hero art.
export const TRADES = Object.freeze({
  food: { // bakery, cafe, restaurant
    words: ['bakery', 'bread', 'cafe', 'café', 'coffee', 'restaurant', 'kitchen', 'pastry', 'dessert', 'tea',
      '빵', '제과', '베이커리', '카페', '커피', '식당', '레스토랑', '디저트', '찻집', '반찬'],
    recipes: ['r3-woodblock', 'r8-dusk', 'r9-clay', 'r15-atelier'], allowDark: false, motif: 'food' },
  care: { // clinics and health
    words: ['dental', 'dentist', 'clinic', 'doctor', 'medical', 'health', 'therapy', 'pharmacy', 'hospital',
      '치과', '병원', '의원', '클리닉', '한의원', '약국', '진료', '피부과'],
    recipes: ['r16-tonal', 'r13-folio', 'r9-clay', 'r12-spectrum'], allowDark: false, motif: 'care' },
  wellness: { // yoga, fitness, spa, salon
    words: ['yoga', 'pilates', 'fitness', 'gym', 'spa', 'massage', 'salon', 'wellness', 'meditation', 'barber',
      '요가', '필라테스', '피트니스', '헬스', '스파', '마사지', '미용', '헤어', '명상'],
    recipes: ['r8-dusk', 'r16-tonal', 'r5-celadon', 'r9-clay'], allowDark: false, motif: 'wellness' },
  visual: { // photography, design, art
    words: ['photo', 'photograph', 'portrait', 'wedding', 'film', 'design studio', 'gallery', 'art ', 'illustration',
      '사진', '스튜디오', '촬영', '디자인', '갤러리', '영상', '웨딩'],
    recipes: ['r5-celadon', 'r2-signal', 'r15-atelier', 'r13-folio'], allowDark: true, motif: 'visual' },
  professional: { // law, tax, consulting, finance
    words: ['law', 'legal', 'attorney', 'tax', 'accounting', 'accountant', 'advisory', 'consult', 'finance', 'insurance',
      '법률', '변호사', '법무', '세무', '회계', '컨설팅', '노무', '금융', '보험'],
    recipes: ['r4-evidence', 'r15-atelier', 'r13-folio', 'r7-docs'], allowDark: false, motif: 'professional' },
})

const TECHNICAL = new Set(['saas', 'dashboard', 'pwa', 'docs', 'public', 'pricing'])
const textOf = (value) => typeof value === 'string' ? value : ''

export function inferTrade({ brief = {}, contentCore = {} } = {}) {
  const explicit = contentCore.trade ?? brief.trade
  if (typeof explicit === 'string' && Object.hasOwn(TRADES, explicit)) return explicit
  const archetype = String(contentCore.archetypePreset ?? brief.archetypePreset ?? '').toLowerCase()
  if (TECHNICAL.has(archetype)) return null
  const sections = Object.values({ ...brief.sections, ...contentCore.sections })
  const hero = sections.find((section) => /hero/i.test(section?.componentId ?? ''))
  const haystack = [brief.brand?.name, contentCore.brand?.name, ...(contentCore.pages ?? []).flatMap((p) => [p.title, p.description]),
    hero?.props?.headline, hero?.props?.subheadline, hero?.props?.eyebrow,
    ...sections.flatMap((section) => [textOf(section?.props?.headline), ...(section?.props?.items ?? []).map((item) => textOf(item?.title))])]
    .map(textOf).join(' ').toLowerCase()
  const scored = Object.entries(TRADES).map(([id, trade]) => [id, trade.words.filter((word) => haystack.includes(word)).length])
    .filter(([, score]) => score > 0).sort((x, y) => y[1] - x[1])
  if (scored.length) return scored[0][0]
  if (archetype === 'clinic' || archetype === 'medical') return 'care'
  if (archetype === 'salon') return 'wellness'
  if (archetype === 'restaurant') return 'food'
  if (archetype === 'portfolio' || archetype === 'studio') return 'visual'
  return null
}

export const tradeProfile = (trade) => trade ? TRADES[trade] ?? null : null
