// Small readers over the bound page tree ({tag, attributes, children}) shared by the checks that look at what a visitor sees.

// Visible literal text in reading order, with the tags it sits in. Hidden drawings are skipped.
export function textsOf(tree) {
  const out = []
  const walk = (node, tags) => {
    if (typeof node === 'string') { const text = node.replace(/\s+/g, ' ').trim(); if (text) out.push({ text, tags }); return }
    if (node.attributes?.['aria-hidden'] === 'true' || node.tag === 'svg') return
    node.children.forEach((child) => walk(child, [...tags, node.tag]))
  }
  tree.forEach((node) => walk(node, []))
  return out
}

export const nodesOf = (tree, test, out = []) => {
  for (const node of tree) {
    if (typeof node === 'string') continue
    if (test(node)) out.push(node)
    nodesOf(node.children, test, out)
  }
  return out
}
