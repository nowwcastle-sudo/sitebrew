import { errorWithCode } from './project.mjs'

const tags = new Set(('div section article header footer aside p h1 h2 h3 h4 h5 h6 span strong em small b i ' +
  'ul ol li dl dt dd table caption thead tbody tfoot tr th td details summary fieldset legend button output br hr ' +
  'svg g path circle ellipse rect line polygon polyline').split(' '))
const voidTags = new Set(['br', 'hr'])
const attrName = /^(?:className|id|title|role|lang|dir|scope|colSpan|rowSpan|data-[\w-]+|aria-[\w-]+|open|disabled|type)$/
const blockedAttr = /^data-sb-/i
// Inline SVG is limited to static shapes. Colour comes from className (theme classes), never from attributes,
// so there are no url(), href, style, script, event handler or foreignObject paths.
const number = /^-?\d+(?:\.\d+)?%?$/
const svgValue = {
  viewBox: /^-?\d+(?:\.\d+)?(?:\s+-?\d+(?:\.\d+)?){3}$/,
  preserveAspectRatio: /^x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?: (?:meet|slice))?$/,
  d: /^[MmLlHhVvCcSsQqTtAaZz\d\s.,-]{1,4000}$/,
  points: /^[\d\s.,-]{1,2000}$/,
  transform: /^(?:(?:translate|rotate|scale|skewX|skewY)\([\d\s.,-]{1,40}\)\s*){1,4}$/,
  focusable: /^false$/,
  ...Object.fromEntries(['cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2'].map((key) => [key, number])),
}
const unsafe = () => errorWithCode('L2_UNSAFE_CODE', 'Use a default-exported component with static semantic JSX.')
const attrAllowed = (name) => (attrName.test(name) || Object.hasOwn(svgValue, name)) && !blockedAttr.test(name)
const safeValue = (key, value) => Object.hasOwn(svgValue, key) ? typeof value === 'string' && svgValue[key].test(value)
  : key === 'type' ? value === 'button'
  : (['open', 'disabled'].includes(key) ? value === true : typeof value === 'string')

// Parse a static JSX subset so verification does not execute submitted JavaScript.
export function parseL2Markup(source) {
  const prologue = /^(?:\s*['"]use client['"]\s*;?\s*)?\s*(?:export\s+default\s+function(?:\s+[\p{L}\w$]+)?\s*\(\s*\)\s*\{\s*return\s*|export\s+default\s+\(\s*\)\s*=>\s*)/u
  const start = prologue.exec(source)
  if (!start) throw unsafe()
  const fn = /\bdefault\s+function\b/.test(start[0])
  let offset = start[0].length
  const consume = (pattern) => {
    pattern.lastIndex = offset
    const match = pattern.exec(source)
    if (match) offset = pattern.lastIndex
    return match
  }
  const wrapped = consume(/\s*\(\s*/y)
  const parseNode = (depth) => {
    if (depth > 40) throw unsafe()
    const startTag = consume(/<([a-z][a-z\d]*)/y)
    if (!startTag || !tags.has(startTag[1])) throw unsafe()
    const tag = startTag[1]
    const attributes = {}
    let attr
    while ((attr = consume(/\s+([\w-]+)(?:\s*=\s*(?:"([^"<>{}]*)"|'([^'<>{}]*)'))?/y))) {
      const [, key, double, single] = attr
      const value = double ?? single ?? true
      if (!attrAllowed(key) || !safeValue(key, value) || Object.hasOwn(attributes, key)) throw unsafe()
      attributes[key] = value
    }
    if (tag === 'button') attributes.type = 'button'
    const end = consume(/\s*(\/?>)/y)
    if (!end) throw unsafe()
    const children = []
    if (end[1] === '>') {
      if (voidTags.has(tag)) throw unsafe()
      while (true) {
        const close = consume(/<\/([a-z][a-z\d]*)\s*>/y)
        if (close?.[1] === tag) break
        if (close) throw unsafe()
        const text = consume(/[^<>{}]+/y)
        if (text) {
          const normalized = text[0].replace(/\s+/g, ' ')
          if (normalized.trim()) children.push(normalized)
        } else children.push(parseNode(depth + 1))
      }
    }
    return { tag, attributes, children }
  }
  const tree = parseNode(0)
  if (wrapped && !consume(/\s*\)/y)) throw unsafe()
  if (!consume(fn ? /\s*;?\s*}\s*;?\s*$/y : /\s*;?\s*$/y)) throw unsafe()
  return tree
}

// The project IR is editable; reapply the render boundary on every read.
export function normalizeL2Tree(node, depth = 0) {
  if (typeof node === 'string') return node
  if (depth > 40 || !tags.has(node?.tag) || !Array.isArray(node.children)) throw unsafe()
  return {
    tag: node.tag,
    attributes: Object.fromEntries(Object.entries(node.attributes ?? {}).filter(([key, value]) =>
      attrAllowed(key) && safeValue(key, value))),
    children: node.children.map((child) => normalizeL2Tree(child, depth + 1)),
  }
}
