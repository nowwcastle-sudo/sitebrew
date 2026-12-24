// What the home page of an agent-designed site must do for a visitor: say who this is, open with the business and not with a
// caveat, give a way to get in touch, and (with the missing-facts check) show the hours, phone and place. The plain page a
// visitor compares it with does all of this on one screen; a site that sends each to a different page loses that comparison.
// Pure functions over a bound tree ({tag, attributes, children}); nothing here reads the owner's record or the file system.

const HEADING = /^h[1-6]$/
// Words that turn the opening sentence into a warning or an exception. Sentence-initial only, so "Small but mighty" is fine.
const CAVEAT = /(?:^|[.!?。]\s*|[(\[]\s*)(?:다만|단,|단\s|하지만|그러나|※|\*|but\b|however\b|note[:,]|please note|unfortunately|sorry)|기다릴\s*수|대기\s*시간|may have to wait|you may (?:have to )?wait|wait times?/i
// Trades where the visitor decides on trust: a drawn face on the page reads as a toy, not as care or expertise.
export const TRUST_TRADES = new Set(['care', 'professional'])
const CARTOON_WORDS = /cartoon|mascot|character|caricature|emoji|smiley|chibi|캐릭터|마스코트|만화|카툰|웃는 얼굴|귀여운 동물|동물 얼굴/i

// Visible literal text in reading order. Hidden drawings are skipped.
function textsOf(tree) {
  const out = []
  const walk = (node, tags) => {
    if (typeof node === 'string') { const text = node.replace(/\s+/g, ' ').trim(); if (text) out.push({ text, tags }); return }
    if (node.attributes?.['aria-hidden'] === 'true' || node.tag === 'svg') return
    node.children.forEach((child) => walk(child, [...tags, node.tag]))
  }
  tree.forEach((node) => walk(node, []))
  return out
}

const nodesOf = (tree, test, out = []) => {
  for (const node of tree) {
    if (typeof node === 'string') continue
    if (test(node)) out.push(node)
    nodesOf(node.children, test, out)
  }
  return out
}

// The home page must open with the business. A caveat in the headline or in the first words on the page is not that.
export function headlineIssues(tree, brandName) {
  const texts = textsOf(tree)
  if (!texts.length) return []
  const issues = []
  const h1 = texts.find(({ tags }) => tags.includes('h1'))
  const caveat = [texts[0], h1].find((entry) => entry && CAVEAT.test(entry.text))
  if (caveat) issues.push({ code: 'DESIGN_HEADLINE_CAVEAT', text: caveat.text.slice(0, 80),
    detail: 'The first words of the home page are a warning or an exception. Open with who the business is and what it does; put the caveat further down, next to the thing it limits.' })
  const name = String(brandName ?? '').trim().toLowerCase()
  if (name && !texts.slice(0, 12).some(({ text }) => text.toLowerCase().includes(name))) {
    issues.push({ code: 'DESIGN_HOME_NO_IDENTITY', brand: brandName,
      detail: 'The top of the home page never says who this is. Put the business name in the header or the headline ({{brand.name}}).' })
  }
  return issues
}

// A way to get in touch from the home page: a form, a phone or mail link, or a link to the page that has one.
export function contactRouteIssues(tree, { facts = {}, forms = {}, contactRoutes = [] } = {}) {
  const wanted = Boolean(facts.phone || facts.email || forms.contactLink || forms.submitForm)
  if (!wanted) return []
  const hrefs = nodesOf(tree, (node) => node.tag === 'a' && typeof node.attributes?.href === 'string').map((node) => node.attributes.href)
  const written = textsOf(tree).map(({ text }) => text).join(' ')
  const digits = (value) => String(value).replace(/\D/g, '')
  // The number or address written out counts: a visitor can read it out. A tel: link is better, but is not required.
  const shownContact = (facts.phone && digits(facts.phone).length >= 6 && digits(written).includes(digits(facts.phone).replace(/^0/, ''))) ||
    (facts.email && written.toLowerCase().includes(String(facts.email).toLowerCase()))
  const has = shownContact || nodesOf(tree, (node) => node.attributes?.['data-sb-form'] === 'contact').length > 0 ||
    hrefs.some((href) => /^(?:tel|mailto):/i.test(href) || contactRoutes.some((route) => route !== '/' && (href === route || href.startsWith(route + '#'))))
  return has ? [] : [{ code: 'DESIGN_HOME_NO_CONTACT',
    detail: 'The home page gives no way to get in touch: add the contact form (data-sb-form="contact"), a tel: or mailto: link, or a clear link to the page that has one.' }]
}

const num = (value) => Number.parseFloat(value)
// A round head with two small eyes and a curved mouth, drawn in one svg. It does not matter how well it is drawn.
function faceLike(svg) {
  const [, , width] = String(svg.attributes?.viewBox ?? '').split(/[\s,]+/).map(num)
  if (!(width > 0)) return false
  const shapes = nodesOf(svg.children, (node) => node.tag === 'circle' || node.tag === 'ellipse')
  const radius = (node) => num(node.attributes?.r ?? node.attributes?.rx ?? 0)
  const big = shapes.filter((node) => radius(node) >= width * 0.2)
  const eyes = shapes.filter((node) => radius(node) > 0 && radius(node) <= width * 0.08)
  const smile = nodesOf(svg.children, (node) => node.tag === 'path' && /[QqCcAa]/.test(node.attributes?.d ?? '') && (node.attributes?.fill ?? 'none') === 'none')
  return big.length >= 1 && eyes.length >= 2 && smile.length >= 1
}

// Cartoon characters and drawn faces have no place on a clinic's or an advisor's site.
export function cartoonIssues(tree, trade) {
  if (!TRUST_TRADES.has(trade)) return []
  const described = nodesOf(tree, (node) => ['img', 'svg'].includes(node.tag) &&
    [node.attributes?.alt, node.attributes?.['aria-label'], node.attributes?.title, node.attributes?.className].some((value) => CARTOON_WORDS.test(String(value ?? ''))))
  const faces = nodesOf(tree, (node) => node.tag === 'svg' && faceLike(node))
  const found = [...new Set([...described, ...faces])]
  return found.length ? [{ code: 'DESIGN_CARTOON_IN_TRUST_TRADE', trade, count: found.length,
    detail: 'People choose this kind of business on trust. A cartoon or a drawn face reads as a toy there; use a plain photo, a diagram, a pattern or type instead.' }] : []
}
