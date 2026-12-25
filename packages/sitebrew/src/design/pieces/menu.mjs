// <nav data-sb-piece="menu"> with three or more links: on a phone the links fold behind one "Menu" button (a details element, so it works with no
// script); from 720 px wide the page script opens it and the button goes away, so the links sit in the header as the agent drew them.
import { nodesIn } from '../html.mjs'
import { pieceText } from './text.mjs'

export const menu = {
  name: 'menu', hosts: ['nav'], available: () => ({ available: true }),
  build(node, _plan, locale) {
    const links = nodesIn(node.children, (child) => child.tag === 'a')
    if (links.length < 3) return { problem: 'a menu needs at least three links inside the nav' }
    return { ...node, children: [{ tag: 'details', attributes: { 'data-sb-menu': '' }, children: [
      { tag: 'summary', attributes: {}, children: [pieceText(locale).menu] },
      { tag: 'div', attributes: {}, children: node.children },
    ] }] }
  },
}
