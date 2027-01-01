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
