// <ul data-sb-piece="checklist"> with two to thirty items: sitebrew puts a checkbox in front of each item, a counter ("2 / 7") and a print
// button after the last one. The items are the agent's own words (they wait for the owner like any other sentence); the piece writes none
// of the business's claims. With no script the boxes still tick and the counter and button stay out of sight.
import { textOf } from '../html.mjs'
import { pieceText } from './text.mjs'

export const checklist = {
  name: 'checklist', hosts: ['ul', 'ol'], available: () => ({ available: true }),
  build(node, _plan, locale) {
    const items = node.children.filter((child) => typeof child !== 'string')
    if (items.length < 2 || items.length > 30 || items.some((item) => item.tag !== 'li' || textOf(item.children).trim().length < 2 ||
      JSON.stringify(item.children).includes('"tag":"input"') || JSON.stringify(item.children).includes('"tag":"button"'))) {
      return { problem: 'a checklist needs two to thirty li items with text and no controls of their own' }
    }
    const text = pieceText(locale)
    return { ...node, children: [
      ...items.map((item) => ({ ...item, children: [{ tag: 'label', attributes: {}, children: [{ tag: 'input', attributes: { type: 'checkbox' }, children: [] }, ' ', ...item.children] }] })),
      { tag: 'li', attributes: { 'data-sb-checklist-bar': '', hidden: true }, children: [
        { tag: 'output', attributes: { 'aria-live': 'polite' }, children: ['0 / ' + items.length] }, ' ',
        { tag: 'button', attributes: { type: 'button', 'data-sb-print': '' }, children: [text.print] }] },
    ] }
  },
}
