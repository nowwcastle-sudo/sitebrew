import { nodesOf, textsOf } from './tree.mjs'


export function contactRouteIssues(tree, { facts = {}, forms = {}, contactRoutes = [] } = {}) {
  const wanted = Boolean(facts.phone || facts.email || forms.contactLink || forms.submitForm)
  if (!wanted) return []
  const hrefs = nodesOf(tree, (node) => node.tag === 'a' && typeof node.attributes?.href === 'string').map((node) => node.attributes.href)
  const written = textsOf(tree).map(({ text }) => text).join(' ')
  const digits = (value) => String(value).replace(/\D/g, '')
  const shownContact = (facts.phone && digits(facts.phone).length >= 6 && digits(written).includes(digits(facts.phone).replace(/^0/, ''))) ||
    (facts.email && written.toLowerCase().includes(String(facts.email).toLowerCase()))
  const has = shownContact || nodesOf(tree, (node) => node.attributes?.['data-sb-form'] === 'contact').length > 0 ||
    hrefs.some((href) => /^(?:tel|mailto):/i.test(href) || contactRoutes.some((route) => route !== '/' && (href === route || href.startsWith(route + '#'))))
  return has ? [] : [{ code: 'DESIGN_HOME_NO_CONTACT',
    detail: 'The home page gives no way to get in touch: add the contact form (data-sb-form="contact"), a tel: or mailto: link, or a clear link to the page that has one.' }]
}

export function homeFormIssues(homeTree, otherTrees) {
  const hasForm = (tree) => nodesOf(tree, (node) => node.tag === 'form' && node.attributes?.['data-sb-form'] === 'contact').length > 0
  return otherTrees.some(hasForm) && !hasForm(homeTree) ? [{ code: 'DESIGN_HOME_NO_FORM',
    detail: 'A contact form is on another page but not on the home page. Put the form (data-sb-form="contact") on the home page too, or only there.' }] : []
}
