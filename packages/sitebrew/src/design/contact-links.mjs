import { nodesOf } from './tree.mjs'

// A telephone or mail link that carries its own literal number or address instead of the owner's binding: when the owner changes the
// number, the visible text follows the fact and this link keeps the old one. Adoption binds every link that matches an owner fact, so
// what is left here matches none of them (or the page was written without adoption): name it so it is bound or removed.
export function contactLinkIssues(tree) {
  return nodesOf(tree, (node) => node.tag === 'a' && /^(?:tel|mailto):/i.test(node.attributes?.href ?? ''))
    .map((node) => node.attributes.href)
    .filter((href) => !/\{\{[\w.-]+\}\}/.test(href) && !/^tel:\+?\d{1,4}$/i.test(href)) // a service number such as 112 or 911 is nobody's fact
    .map((href) => ({ code: 'DESIGN_CONTACT_LINK_UNBOUND', href: href.slice(0, 80),
      detail: 'This link has a literal number or address that is not the owner\'s: use tel:{{facts.phone}} or mailto:{{facts.email}} so a change of the fact reaches it, or remove the link.' }))
}
