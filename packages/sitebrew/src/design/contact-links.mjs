import { nodesOf } from './tree.mjs'

export function contactLinkIssues(tree) {
  return nodesOf(tree, (node) => node.tag === 'a' && /^(?:tel|mailto):/i.test(node.attributes?.href ?? ''))
    .map((node) => node.attributes.href)
    .filter((href) => !/\{\{[\w.-]+\}\}/.test(href) && !/^tel:\+?\d{1,4}$/i.test(href))
    .map((href) => ({ code: 'DESIGN_CONTACT_LINK_UNBOUND', href: href.slice(0, 80),
      detail: 'This link has a literal number or address that is not the owner\'s: use tel:{{facts.phone}} or mailto:{{facts.email}} so a change of the fact reaches it, or remove the link.' }))
}

const digits = (value) => String(value ?? '').replace(/\D/g, '')

export function contactTextIssues(texts, facts = {}) {
  const issues = []
  const email = String(facts.email ?? '').trim().toLowerCase()
  const phone = digits(facts.phone).replace(/^0+/, '')
  for (const text of texts) {
    if (email.length >= 5 && text.toLowerCase().includes(email)) issues.push({ code: 'DESIGN_FACT_SPELLED_OUT', fact: 'email', text: text.slice(0, 80) })
    else if (phone.length >= 7 && [...text.matchAll(/\+?\(?\d[\d\s().-]{5,17}\d/g)].some(([found]) => { const x = digits(found).replace(/^0+/, ''); return x.length >= 7 && (x === phone || (x.length > phone.length ? x.endsWith(phone) && x.length - phone.length <= 3 : phone.endsWith(x) && phone.length - x.length <= 3)) })) issues.push({ code: 'DESIGN_FACT_SPELLED_OUT', fact: 'phone', text: text.slice(0, 80) })
  }
  return issues.slice(0, 6).map((issue) => ({ ...issue, detail: 'This text spells out the owner\'s ' + issue.fact + ' instead of binding it: write {{facts.' + issue.fact + '}} so a change of the fact reaches this sentence too.' }))
}

const NOT_ON_LINKS = ['aria-pressed', 'aria-checked', 'aria-selected', 'aria-multiselectable', 'aria-required', 'aria-readonly']
export function linkAriaIssues(tree) {
  return nodesOf(tree, (node) => node.tag === 'a' && Object.hasOwn(node.attributes ?? {}, 'href') && !node.attributes.role && NOT_ON_LINKS.some((name) => Object.hasOwn(node.attributes, name)))
    .slice(0, 6).map((node) => ({ code: 'DESIGN_LINK_ARIA_NOT_ALLOWED', href: String(node.attributes.href).slice(0, 60), attributes: NOT_ON_LINKS.filter((name) => Object.hasOwn(node.attributes, name)),
      detail: 'A link may not carry these ARIA attributes (axe aria-allowed-attr, critical). Remove them, or make it a real button again; a current-page link uses aria-current.' }))
}

export function staleInstructionIssues(texts, stale = []) {
  const flat = texts.map((text) => text.replace(/\s+/g, ' ').trim()).join(' \n ')
  return (Array.isArray(stale) ? stale : []).filter((sentence) => typeof sentence === 'string' && sentence.length >= 8 && flat.includes(sentence.replace(/\s+/g, ' ').trim()))
    .map((sentence) => ({ code: 'DESIGN_STALE_INSTRUCTION', text: sentence.slice(0, 120),
      detail: 'This sentence describes what the designer\'s script did; the script is not carried, so it now promises something the page does not do. Remove it, or rewrite it to what the page really does (a link, a form field, a details/summary).' }))
}

export function splitPhoneIssues(tree, facts = {}) {
  const wanted = digits(facts.phone).replace(/^0+/, '')
  if (wanted.length < 7) return []
  const found = []
  const holds = (text) => [...text.matchAll(/\+?\(?\d[\d\s().-]{5,17}\d/g)].some(([part]) => { const x = digits(part).replace(/^0+/, ''); return x === wanted || (x.endsWith(wanted) && x.length - wanted.length <= 3) })
  const walk = (node) => {
    if (typeof node === 'string') return { text: node, reported: holds(node) }
    const parts = node.children.map(walk)
    const text = parts.map((part) => part.text).join('')
    if (parts.some((part) => part.reported)) return { text, reported: true }
    if (!holds(text)) return { text, reported: false }
    found.push({ code: 'DESIGN_FACT_SPELLED_OUT', fact: 'phone', text: text.replace(/\s+/g, ' ').trim().slice(0, 80),
      detail: 'This number is split by tags (such as <br>), so a change of the phone would leave the old one on screen. Write it as one {{facts.phone}} and break or size the line with CSS.' })
    return { text, reported: true }
  }
  tree.forEach(walk)
  return found.slice(0, 6)
}
