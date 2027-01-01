import { attribute, openingTags } from './markup.mjs'

const FIELD = /^(?:input|textarea|select)$/
const NO_LABEL = new Set(['hidden', 'submit', 'button', 'reset', 'image'])

export function designFormIssues(body) {
  const labelled = new Set([...body.matchAll(/<label\b[^>]*\sfor\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]))
  const wrapped = [...body.matchAll(/<label\b[^>]*>([^]*?)<\/label\s*>/gi)].map((match) => match[1])
  const missing = openingTags(body).filter((tag) => {
    const name = /^<([a-z]+)/i.exec(tag)?.[1]?.toLowerCase()
    if (!FIELD.test(name) || NO_LABEL.has((attribute(tag, 'type') ?? '').toLowerCase())) return false
    if (attribute(tag, 'aria-label') || attribute(tag, 'aria-labelledby')) return false
    const id = attribute(tag, 'id')
    return !(id && labelled.has(id)) && !wrapped.some((inner) => inner.includes(tag))
  })
  return missing.length ? ['FORM_LABEL'] : []
}

const SELF_HEAL_RULES = [
  'body{word-break:keep-all;overflow-wrap:break-word}',
  'body{overflow-x:clip}',
  'img,svg,video{max-width:100%}',
  ':focus-visible{outline:3px solid currentColor;outline-offset:2px}',
]
const stripSelfHeal = (css = '') => SELF_HEAL_RULES.reduce((acc, rule) => acc.replaceAll(rule, ''), String(css))
const parts = (css = '') => new Set(stripSelfHeal(css).replace(/\/\*[^]*?\*\//g, '').split(/[;{}]/).map((item) => item.replace(/\s+/g, '').toLowerCase()).filter(Boolean))
const jaccard = (a, b) => {
  const shared = [...a].filter((item) => b.has(item)).length
  return a.size + b.size ? shared / (a.size + b.size - shared) : 0
}
const shape = (pages = {}) => Object.keys(pages).sort().map((route) => (pages[route].match(/<[a-z][^>\s]*(?:\s+class="[^"]*")?/gi) ?? []).join('')).join('|')

export function designDistance(ir, ids) {
  const issues = []
  const designed = ids.filter((id) => ir.candidates?.[id]?.design)
  for (const [a, b] of [['a', 'b'], ['a', 'c'], ['b', 'c']].filter(([x, y]) => designed.includes(x) && designed.includes(y))) {
    const left = ir.candidates[a].design
    const right = ir.candidates[b].design
    const sameFonts = JSON.stringify([...(left.fonts ?? [])].sort()) === JSON.stringify([...(right.fonts ?? [])].sort())
    const similarCss = jaccard(parts(left.css), parts(right.css))
    if (shape(left.pages) === shape(right.pages) || (sameFonts && similarCss >= 0.5) || similarCss >= 0.8) {
      issues.push({ code: 'DESIGN_CLONED', pair: a + b, sameFonts, cssSimilarity: Math.round(similarCss * 100) / 100 })
    }
  }
  return { issues }
}
