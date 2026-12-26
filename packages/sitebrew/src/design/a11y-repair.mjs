// Three markup slips that leave a page with a serious accessibility error, repaired without changing how it looks.
const LISTS = new Set(['ul', 'ol', 'menu'])
const INTERACTIVE = new Set(['a', 'button', 'summary'])
const words = (text) => String(text).toLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim()

const visibleText = (node) => typeof node === 'string' ? node
  : node.tag === 'svg' || node.attributes?.['aria-hidden'] === 'true' ? '' : node.children.map(visibleText).join('')

function repair(node) {
  if (typeof node === 'string') return node
  let { tag, attributes = {}, children } = node
  children = children.map(repair)
  // A list given another role (a picture of panes) is no longer a list, so its items are orphans for a screen reader.
  if (LISTS.has(tag) && attributes.role && attributes.role !== 'list' && children.some((child) => child.tag === 'li' && !child.attributes?.role)) {
    attributes = { ...attributes }
    delete attributes.role
  }
  // A link with nothing in it (a counter a script used to fill) has no name; it becomes a plain box with the same class.
  if (tag === 'a' && !children.length && !['aria-label', 'aria-labelledby', 'title'].some((key) => attributes[key]?.trim?.())) {
    const { href: _href, ...rest } = attributes
    return { ...node, tag: 'span', attributes: rest, children }
  }
  // A spoken name that does not contain the words on screen cannot be asked for by voice: the words on screen are the name then.
  if (INTERACTIVE.has(tag) && attributes['aria-label']) {
    const shown = words(children.map(visibleText).join(''))
    if (shown && !words(attributes['aria-label']).includes(shown)) {
      const { 'aria-label': _label, ...rest } = attributes
      attributes = rest
    }
  }
  return { ...node, tag, attributes, children }
}

export const repairA11y = (tree) => tree.map(repair)
