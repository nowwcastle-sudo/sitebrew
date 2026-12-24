// The owner's say over text the designer wrote. Every sentence that is not the owner's own words is a proposal.
// The owner accepts it, edits it or removes it; until each one is settled the site cannot be published.
// State lives on the design: { accepted: [sentence], removed: [sentence], edited: { sentence: ownerText }, log: [...] }.
const SPLIT = /(?<=[.!?。])\s+|\n/
const squash = (text) => String(text).replace(/\s+/g, ' ').trim()
const KEEP = new Set(['img', 'svg', 'input', 'textarea', 'select', 'hr', 'br', 'button', 'form'])

export const reviewOf = (design) => ({
  accepted: design?.review?.accepted ?? [], removed: design?.review?.removed ?? [], edited: design?.review?.edited ?? {}, log: design?.review?.log ?? [],
})

// Drops removed sentences, swaps edited ones, and removes any box that was left empty by it, so no hole stays in the page.
export function applyReview(tree, review) {
  const removed = new Set(review.removed)
  const edited = review.edited
  if (!removed.size && !Object.keys(edited).length) return tree
  const text = (value) => {
    const parts = value.split(SPLIT)
    let changed = false
    const next = parts.map((part) => {
      const key = squash(part)
      if (removed.has(key)) { changed = true; return '' }
      if (Object.hasOwn(edited, key)) { changed = true; return edited[key] }
      return part
    }).filter((part) => part !== '')
    return changed ? next.join(' ') : value
  }
  const walk = (node) => {
    if (typeof node === 'string') { const next = text(node); return next.trim() === '' && node.trim() !== '' ? null : next }
    const children = node.children.map(walk)
    const kept = children.filter((child) => child !== null)
    const lostSome = kept.length < node.children.length
    if (lostSome && !kept.some((child) => typeof child !== 'string' || child.trim()) && !KEEP.has(node.tag)) return null
    return { ...node, children: kept }
  }
  return tree.map(walk).filter((node) => node !== null)
}

// Wraps the sentences still waiting for the owner in a visible mark, for the review view only.
export function markProposals(tree, pending, label) {
  const wanted = new Set(pending)
  if (!wanted.size) return tree
  const walk = (node) => {
    if (typeof node !== 'string') return { ...node, children: node.children.flatMap(walk) }
    if (!node.split(SPLIT).some((part) => wanted.has(squash(part)))) return [node]
    return node.split(SPLIT).flatMap((part, at) => {
      const piece = (at ? ' ' : '') + part
      return wanted.has(squash(part))
        ? [at ? ' ' : '', { tag: 'mark', attributes: { className: 'sbd-proposal', 'data-sb-proposal': label }, children: [part] }]
        : [piece]
    })
  }
  return tree.flatMap(walk)
}

// Records one decision. `pending` is the list of sentences waiting now. Throws nothing: the caller validates input.
export function settle(design, { action, sentence, text, by, quote }, pending) {
  const review = reviewOf(design)
  const targets = action.endsWith('-all') || action === 'accept-low' ? pending : [squash(sentence)]
  const next = { accepted: [...review.accepted], removed: [...review.removed], edited: { ...review.edited }, log: [...review.log] }
  for (const target of targets) {
    if (action.startsWith('accept')) next.accepted.push(target)
    else if (action.startsWith('remove')) next.removed.push(target)
    else if (action === 'edit') next.edited[target] = squash(text)
    next.log.push({ action: action.replace('-all', '').replace('-low', ''), sentence: target, by, ...(quote ? { quote: String(quote).slice(0, 300) } : {}),
      ...(action === 'edit' ? { text: squash(text) } : {}) })
  }
  next.log = next.log.slice(-200)
  return { ...design, review: next }
}
