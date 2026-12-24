// <div data-sb-piece="tabs"> with two to six child boxes, each starting with a heading: sitebrew builds the tab list from the
// headings, the panels keep the agent's own markup. With no script every panel is shown one after the other.
import { textOf } from '../html.mjs'

const PANEL = new Set(['section', 'div', 'article'])
const HEADING = /^h[2-4]$/

export const tabs = {
  name: 'tabs', hosts: ['div'], available: () => ({ available: true }),
  build(node, _plan, _locale, state) {
    const panels = node.children.filter((child) => typeof child !== 'string')
    const titles = panels.map((panel) => {
      const first = panel.children.find((child) => typeof child !== 'string')
      return first && HEADING.test(first.tag) ? textOf(first.children).replace(/\s+/g, ' ').trim() : ''
    })
    if (panels.length < 2 || panels.length > 6 || panels.some((panel) => !PANEL.has(panel.tag)) || titles.some((title) => !title || title.length > 40)) {
      return { problem: 'tabs need two to six child section, div or article boxes, each starting with an h2-h4 heading of at most 40 characters' }
    }
    const id = 'sbtab' + (state.tabs = (state.tabs ?? 0) + 1)
    return { ...node, children: [
      { tag: 'div', attributes: { role: 'tablist', hidden: true }, children: titles.map((title, at) => ({
        tag: 'button', attributes: { type: 'button', role: 'tab', id: `${id}-t${at}`, 'aria-controls': `${id}-p${at}`, 'aria-selected': at === 0 ? 'true' : 'false', tabIndex: at === 0 ? '0' : '-1' },
        children: [title] })) },
      ...panels.map((panel, at) => ({ ...panel, attributes: { ...panel.attributes, role: 'tabpanel', id: `${id}-p${at}`, 'aria-labelledby': `${id}-t${at}` } })),
    ] }
  },
}
