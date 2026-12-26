// Opening ideas for the first screen, drawn only from what the owner record holds (switch: SITEBREW_CRAFT includes "ideas").
// A weak model tends to open every site the same way; the sites people remember open with one idea taken from the owner's own facts.
// This lists the ideas this record can really carry, and each names the facts it needs. It writes no copy and invents no fact.
const TRUST = new Set(['care', 'professional'])
const YEARS = /\b(?:19|20)\d{2}\b|\d+\s*(?:years?|yrs?|년)\b/i
const PRICE = /[$€£₩]\s?\d|\d[\d,.]*\s?(?:원|won|usd|eur|gbp)\b/i
const BRING = /준비물|가져오|bring|prepare|documents? (?:to|you)|what to bring/i
const textOf = (value) => typeof value === 'string' ? value : value && typeof value === 'object' ? Object.values(value).map(textOf).join(' ') : ''
const factEntries = (facts) => Object.entries(facts ?? {}).filter(([key, value]) => !key.startsWith('context-') && typeof value === 'string' && value.trim())

// Candidates that share one section order read as one site in three skins. Three different orders, to hand out one per candidate.
const ORDERS = [
  { id: 'answer-first', order: 'first screen answer and how to reach you, then what you do, then how to start, then proof or people, then hours and place' },
  { id: 'steps-first', order: 'first screen question, then the steps from first contact to done, then what you do, then who you are, then hours and place' },
  { id: 'list-first', order: 'first screen with the main list (services, menu or prices) already open, then why it is done this way, then how to start, then hours and place' },
]

export function openingIdeas(view) {
  const facts = factEntries(view.verifiedFacts)
  const named = (pattern) => facts.find(([key]) => pattern.test(key))?.[0]
  const valued = (pattern) => facts.find(([, value]) => pattern.test(value))?.[0]
  const sectionText = Object.values(view.sections ?? {}).map((section) => textOf(section.props)).join(' ')
  const photos = Object.values(view.assets ?? {}).filter((asset) => asset.source !== 'empty' && asset.slotType !== 'decorative').length
  const trust = TRUST.has(view.trade)
  const phone = named(/phone|tel/i), hours = named(/hours|open/i), address = named(/address|location/i)
  const years = valued(YEARS), price = valued(PRICE) ?? (PRICE.test(sectionText) ? 'sections' : null)
  const ideas = []
  const add = (id, idea, uses, devices, note) => ideas.push({ id, idea, uses, devices, ...(note ? { note } : {}) })
  if (phone || hours) add('plain-answer', 'The first screen answers the one thing a visitor came for in a single plain sentence, then gives one big way to reach you (the phone, or the form) and when you are reachable. Nothing else competes.', [phone, hours].filter(Boolean), ['lead', 'measure', 'underline'], trust ? 'Calm and exact suits this trade.' : undefined)
  if (years) add('number-first', 'One large figure from the record (years, a count) carries the first screen; the headline sits beside or under it.', [years], ['numeral', 'kicker'])
  if (BRING.test(sectionText) || BRING.test(facts.map(([, value]) => value).join(' '))) add('what-to-bring', 'The opening lists the few things to bring or prepare as a short ruled list next to the headline, so a nervous visitor sees the first step at once.', ['the owner\'s own preparation list'], ['ruled', 'kicker'], 'Use only the items the owner gave.')
  if (photos) add('one-picture', 'One real picture, large, framed to the page palette, with the name and the opening hours stacked beside it. No second image.', ['a filled photo', hours].filter(Boolean), ['arch', 'duotone', 'outline'])
  if (price) add('price-first', 'The first screen shows the real prices as a ruled list, so cost is no surprise. A label such as "fixed price" is allowed only if the owner said it.', ['prices in the record'], ['ruled', 'stamp'])
  if (address) add('find-us', 'The address and how to arrive set as large type with the phone beside it, for a visitor who is already on the way.', [address, phone].filter(Boolean), ['kicker', 'measure'])
  const ranked = ideas.sort((a, b) => b.uses.length - a.uses.length)
  return ranked.length ? { note: 'Pick a different idea for each candidate, bend it to this business, and keep every sentence to the owner\'s facts. Then carry the same idea through every page and into the form (its labels, helper text and button speak in the same voice), not only the first screen.', trade: view.trade ?? null, ideas: ranked.slice(0, 5), sectionOrders: ORDERS } : null
}
