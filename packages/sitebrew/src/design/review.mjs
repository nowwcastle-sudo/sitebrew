const SPLIT = /(?<=[.!?。])\s+|\n/
const squash = (text) => String(text).replace(/\s+/g, ' ').trim()
const keyOf = (text) => squash(String(text).replace(/\{\{[^}]*\}\}/g, ' '))
const KEEP = new Set(['img', 'svg', 'input', 'textarea', 'select', 'hr', 'br', 'button', 'form'])
const HEADING = /^h[1-6]$/
const ROOTS = new Set(['main', 'body'])

export const reviewOf = (design) => ({
  accepted: design?.review?.accepted ?? [], removed: design?.review?.removed ?? [], edited: design?.review?.edited ?? {}, log: design?.review?.log ?? [],
})

export function applyReview(tree, review) {
  const removed = new Set(review.removed)
  const edited = review.edited
  if (!removed.size && !Object.keys(edited).length) return tree
  const text = (value) => {
    const parts = value.split(SPLIT)
    let changed = false
    const next = parts.map((part) => {
      const key = keyOf(part)
      if (key && removed.has(key)) { changed = true; return '' }
      if (key && Object.hasOwn(edited, key)) { changed = true; return edited[key] }
      return part
    }).filter((part) => part !== '')
    return changed ? next.join(' ') : value
  }
  const substance = (node) => typeof node === 'string' ? node.trim() !== '' : KEEP.has(node.tag) || (!HEADING.test(node.tag) && node.children.some(substance))
  const walk = (node) => {
    if (typeof node === 'string') { const next = text(node); return next.trim() === '' && node.trim() !== '' ? null : next }
    const children = node.children.map(walk)
    const kept = children.filter((child) => child !== null)
    const lostSome = kept.length < node.children.length
    if (node.tag === 'h1' && lostSome && !kept.some(substance)) return { ...node, children: ['{{brand.name}}'] }
    if (lostSome && !kept.some(substance) && !KEEP.has(node.tag) && !ROOTS.has(node.tag)) return null
    return { ...node, children: kept }
  }
  return tree.map(walk).filter((node) => node !== null)
}

export function markProposals(tree, pending, label) {
  const wanted = new Set(pending)
  if (!wanted.size) return tree
  const walk = (node) => {
    if (typeof node !== 'string') return { ...node, children: node.children.flatMap(walk) }
    if (!node.split(SPLIT).some((part) => wanted.has(keyOf(part)))) return [node]
    return node.split(SPLIT).flatMap((part, at) => {
      const piece = (at ? ' ' : '') + part
      return wanted.has(keyOf(part))
        ? [at ? ' ' : '', { tag: 'mark', attributes: { className: 'sbd-proposal', 'data-sb-proposal': label }, children: [part] }]
        : [piece]
    })
  }
  return tree.flatMap(walk)
}

export function settle(design, { action, sentence, text, by, quote }, pending) {
  const review = reviewOf(design)
  const targets = (action.endsWith('-all') || action.endsWith('-reason') || action === 'accept-low' ? pending : [sentence]).map(keyOf)
  const next = { accepted: [...review.accepted], removed: [...review.removed], edited: { ...review.edited }, log: [...review.log] }
  for (const target of targets) {
    if (action.startsWith('accept')) next.accepted.push(target)
    else if (action.startsWith('remove')) next.removed.push(target)
    else if (action === 'edit') next.edited[target] = squash(text)
    next.log.push({ action: action.replace('-all', '').replace('-low', '').replace('-reason', ''), sentence: target, by, ...(quote ? { quote: String(quote).slice(0, 300) } : {}),
      ...(action === 'edit' ? { text: squash(text) } : {}) })
  }
  next.log = next.log.slice(-200)
  return { ...design, review: next }
}
