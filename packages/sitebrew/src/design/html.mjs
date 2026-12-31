// Agent-written page markup: a small HTML dialect parsed into the same {tag, attributes, children} tree the
// renderer already uses. Anything outside the allowlists is dropped and reported, never passed through.
import { craftDeviceRule } from './craft-base.mjs'

const HTML_TAGS = new Set(('div span section article header footer main nav aside h1 h2 h3 h4 h5 h6 p a ul ol li dl dt dd ' +
  'figure figcaption blockquote cite q strong em b i small mark s time address br hr table caption thead tbody tfoot ' +
  'tr th td details summary button label input textarea select option fieldset legend output img picture source sup sub del ins abbr code kbd pre wbr bdi').split(' '))
// A tag that is not allowed is reported and removed, but what it holds stays; only these hold things that must never reach the page.
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'title', 'head', 'frame', 'frameset', 'applet', 'xmp', 'math'])
// Drawing, gradients, patterns, masks and filters. A filter may blur, shift, recolour or add grain; it cannot load a file
// (no feImage) and `use` may only repeat a shape from the same drawing.
const SVG_TAGS = new Map(['svg', 'a', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polygon', 'polyline', 'defs', 'linearGradient',
  'radialGradient', 'stop', 'clipPath', 'text', 'tspan', 'pattern', 'mask', 'symbol', 'use', 'filter', 'feGaussianBlur', 'feOffset',
  'textPath', 'title', 'desc', 'feColorMatrix', 'feTurbulence', 'feDisplacementMap', 'feBlend', 'feFlood', 'feComposite', 'feMerge', 'feMergeNode', 'feDropShadow']
  .map((tag) => [tag.toLowerCase(), tag]))
const PIECE_HOSTS = { 'open-now': ['span', 'p', 'div', 'li'], 'hours-week': ['ul', 'ol'], tabs: ['div'], 'order-total': ['div'], checklist: ['ul', 'ol'], menu: ['nav'], channels: ['div'], 'map-links': ['div'], 'business-info': ['div', 'footer'] }
const NO_SPACE_PARENTS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'colgroup', 'select', 'optgroup', 'dl', 'ul', 'ol', 'datalist', 'svg', 'root'])
const VOID = new Set(['br', 'hr', 'img', 'input', 'source', 'wbr'])

const num = /^-?(?:\d+(?:\.\d+)?|\.\d+)%?$/
const SRCSET = /^\s*\/media\/[^\s"'<>\\,]+(?:\s+(?:\d+(?:\.\d+)?[wx]))?(?:\s*,\s*\/media\/[^\s"'<>\\,]+(?:\s+(?:\d+(?:\.\d+)?[wx]))?)*\s*$/
const color = /^(?:none|currentColor|#[\da-f]{3,8}|var\(--[\w-]+\)|(?:rgb|hsl)a?\([\d\s.,%/]+\)|url\(#[\w-]+\))$/i
// Any human text (Korean included) except markup characters; used for aria-* and data-*.
const token = /^[^<>"`\\]{0,120}$/
const UNITS = /^(?:userSpaceOnUse|objectBoundingBox)$/
const SVG_ATTRS = {
  viewBox: /^-?\d+(?:\.\d+)?(?:[\s,]+-?\d+(?:\.\d+)?){3}$/, preserveAspectRatio: /^x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?: (?:meet|slice))?$|^none$/,
  d: /^[MmLlHhVvCcSsQqTtAaZzeE\d\s.,+-]{1,6000}$/, points: /^[\d\s.,eE+-]{1,3000}$/,
  'fill-rule': /^(?:nonzero|evenodd)$/, 'clip-rule': /^(?:nonzero|evenodd)$/, 'stroke-miterlimit': num, 'stroke-dashoffset': num,
  'vector-effect': /^non-scaling-stroke$/, 'letter-spacing': num, 'dominant-baseline': /^[a-z-]{1,20}$/, 'font-style': /^(?:normal|italic|oblique)$/,
  transform: /^(?:(?:translate|rotate|scale|skewX|skewY|matrix)\([\d\s.,eE+-]{1,80}\)\s*){1,5}$/,
  fill: color, stroke: color, 'stop-color': color, 'clip-path': color,
  'stroke-width': num, 'stroke-linecap': /^(?:butt|round|square)$/, 'stroke-linejoin': /^(?:miter|round|bevel)$/,
  pathLength: /^\d{1,5}(?:\.\d+)?$/, 'stroke-dasharray': /^[\d\s.,]{1,40}$/, opacity: num, 'fill-opacity': num, 'stroke-opacity': num, 'stop-opacity': num, offset: num,
  startOffset: /^-?[\d.]+%?$/, method: /^(?:align|stretch)$/, spacing: /^(?:auto|exact)$/, textLength: num, lengthAdjust: /^(?:spacing|spacingAndGlyphs)$/,
  'text-anchor': /^(?:start|middle|end)$/, 'font-family': /^[\w\s,'-]{1,80}$/, 'font-size': num, 'font-weight': /^\d{3}$/, gradientUnits: /^(?:userSpaceOnUse|objectBoundingBox)$/,
  gradientTransform: /^(?:(?:translate|rotate|scale|skewX|skewY)\([\d\s.,-]{1,50}\)\s*){1,5}$/, focusable: /^false$/,
  patternUnits: UNITS, patternContentUnits: UNITS, maskUnits: UNITS, maskContentUnits: UNITS, filterUnits: UNITS, primitiveUnits: UNITS,
  patternTransform: /^(?:(?:translate|rotate|scale|skewX|skewY)\([\d\s.,-]{1,50}\)\s*){1,5}$/,
  filter: color, mask: color, href: /^#[\w-]{1,60}$/,
  in: /^(?:SourceGraphic|SourceAlpha|[\w-]{1,30})$/, in2: /^(?:SourceGraphic|SourceAlpha|[\w-]{1,30})$/, result: /^[\w-]{1,30}$/,
  stdDeviation: /^[\d.\s]{1,12}$/, dx: num, dy: num, baseFrequency: /^[\d.\s]{1,16}$/, numOctaves: num, seed: num, scale: num,
  k1: num, k2: num, k3: num, k4: num, xChannelSelector: /^[RGBA]$/, yChannelSelector: /^[RGBA]$/,
  'flood-color': color, 'flood-opacity': num, 'color-interpolation-filters': /^(?:sRGB|linearRGB)$/,
  mode: /^(?:normal|multiply|screen|overlay|darken|lighten|color-dodge|color-burn|hard-light|soft-light|difference|exclusion)$/,
  operator: /^(?:over|in|out|atop|xor|arithmetic|erode|dilate)$/,
  type: /^(?:matrix|saturate|hueRotate|luminanceToAlpha|fractalNoise|turbulence)$/, values: /^[\d\s.,-]{1,200}$/,
  ...Object.fromEntries(['cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'fx', 'fy'].map((key) => [key, num])),
}
const GLOBAL = {
  id: /^[\w-]{1,60}$/, title: /^[^<>]{1,200}$/, lang: /^[a-z]{2}(?:-[A-Za-z]{2,4})?$/, role: /^[a-z-]{1,30}$/,
  tabindex: /^(?:0|-1)$/, hidden: /^$/, 'aria-hidden': /^(?:true|false)$/, 'data-sb-form': /^contact$/, 'data-sb-form-status': /^$/, 'data-sb-piece': /^(?:open-now|hours-week|tabs|order-total|checklist|menu|channels|map-links|business-info)$/, 'data-sb-from': /^[\w-]{1,40}$/,
}
const PER_TAG = {
  a: { rel: /^(?:(?:noopener|noreferrer|nofollow|external|me|author)(?:\s+|$))+$/, target: /^_blank$/, href: /^(?:#[\w-]*|\/(?!\/)[^\s"'<>\\]*|mailto:[^\s"'<>\\?]+(?:\?[^\s"'<>\\]*)?|tel:\+?[\d-]+|https?:\/\/[^\s"'<>\\/][^\s"'<>\\]*)$/i },
  img: { src: /^\/media\/[^\s"'<>\\]+$/, srcset: SRCSET, sizes: /^[^<>]{1,200}$/, alt: /^[^<>]{0,200}$/, width: num, height: num, loading: /^lazy$/, decoding: /^(?:sync|async|auto)$/, fetchpriority: /^(?:high|low|auto)$/ },
  source: { srcset: SRCSET, sizes: /^[^<>]{1,200}$/, media: /^[^<>]{1,120}$/, type: /^image\/[a-z0-9.+-]{1,40}$/i, width: num, height: num },
  input: { name: /^[\w-]{1,40}$/, type: /^(?:text|email|tel|number|range|date|time|checkbox|radio|submit)$/, required: /^$/, placeholder: /^[^<>]{0,100}$/,
    value: /^[^<>]{0,100}$/, min: num, max: num, step: num, autocomplete: /^[\w -]{1,40}$/, inputmode: /^(?:none|text|decimal|numeric|tel|search|email|url)$/, pattern: /^[^<>"'`\\]{1,120}$/, size: num, checked: /^$/, disabled: /^$/, maxlength: num },
  textarea: { cols: num, name: /^[\w-]{1,40}$/, required: /^$/, placeholder: /^[^<>]{0,100}$/, rows: num, maxlength: num },
  select: { name: /^[\w-]{1,40}$/, required: /^$/, multiple: /^$/ }, option: { value: /^[^<>]{0,100}$/, selected: /^$/ },
  label: { for: /^[\w-]{1,60}$/ }, button: { type: /^(?:button|submit)$/, disabled: /^$/ }, form: {},
  details: { open: /^$/ }, td: { colspan: num, rowspan: num }, th: { colspan: num, rowspan: num, scope: /^(?:col|row)$/ },
  time: { datetime: /^[\d:TZ.+-]{1,40}$/ }, ol: { start: num },
}
const RENAME = { class: 'className', colspan: 'colSpan', rowspan: 'rowSpan', maxlength: 'maxLength', autocomplete: 'autoComplete',
  tabindex: 'tabIndex', for: 'htmlFor', datetime: 'dateTime', srcset: 'srcSet', viewbox: 'viewBox', preserveaspectratio: 'preserveAspectRatio',
  gradientunits: 'gradientUnits', gradienttransform: 'gradientTransform',
  'flood-color': 'floodColor', 'flood-opacity': 'floodOpacity', 'color-interpolation-filters': 'colorInterpolationFilters',
  'stroke-width': 'strokeWidth', 'stroke-linecap': 'strokeLinecap', 'stroke-linejoin': 'strokeLinejoin', 'stroke-dasharray': 'strokeDasharray',
  'fill-opacity': 'fillOpacity', 'stroke-opacity': 'strokeOpacity', 'stop-color': 'stopColor', 'stop-opacity': 'stopOpacity',
  'clip-path': 'clipPath', 'text-anchor': 'textAnchor', 'font-size': 'fontSize', 'font-weight': 'fontWeight' }
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', middot: '·', hellip: '…', mdash: '—', ndash: '–', copy: '©',
  rarr: '→', larr: '←', times: '×', bull: '•', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', check: '✓', hearts: '♥' }
const decode = (text) => text.replace(/&(?:#(\d{2,6})|#x([\da-f]{2,5})|([a-z]{2,8}));/gi, (match, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : null
  if (code !== null) return code > 31 && code < 0x110000 && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : match
  return Object.hasOwn(NAMED, name.toLowerCase()) ? NAMED[name.toLowerCase()] : match
})
const CLASS = /^[\w -]{1,200}$/
// Namespace attributes a standalone .svg file carries. React does not need them, so they are dropped instead of refused;
// only the real W3C values are dropped, and xlink:href stays blocked below.
const SVG_NAMESPACE = {
  xmlns: /^https?:\/\/www\.w3\.org\/2000\/svg$/, 'xmlns:xlink': /^https?:\/\/www\.w3\.org\/1999\/xlink$/, version: /^1\.[01]$/,
}

function cleanAttrs(tag, svg, raw, issue) {
  const attributes = {}
  for (const [rawName, value] of raw) {
    const name = rawName.toLowerCase()
    const where = '<' + tag + ' ' + rawName + '>'
    if (name.startsWith('on') || name === 'style' || name === 'srcdoc' || name === 'xlink:href' || name === 'href' && tag !== 'a' && tag !== 'use' && tag !== 'textPath') {
      issue('DESIGN_ATTR_BLOCKED', where)
      continue
    }
    if (tag === 'svg' && SVG_NAMESPACE[name]?.test(value.trim())) continue
    let rule
    let key = name
    if (name === 'class') rule = CLASS
    else if (name === 'data-sb-craft') rule = craftDeviceRule()
    else if (/^aria-[\w-]+$/.test(name)) rule = token
    else if (/^data-(?!sb-)[\w-]+$/.test(name)) rule = token
    // A link drawn inside a picture (a shape that goes to a section) follows the same address rules as any other link.
    else if (svg && tag === 'a' && PER_TAG.a[name]) rule = PER_TAG.a[name]
    else if (svg) { key = rawName; rule = SVG_ATTRS[rawName] ?? SVG_ATTRS[name] ?? GLOBAL[name]; if (SVG_ATTRS[name]) key = name }
    else rule = PER_TAG[tag]?.[name] ?? GLOBAL[name]
    // A binding like href="tel:{{facts.phone}}" is checked again after the value is filled in.
    const bound = /\{\{[\w.-]+\}\}/.test(value) && tag === 'a' && name === 'href'
    if (!rule || (!rule.test(value) && !bound)) {
      issue('DESIGN_ATTR_REJECTED', where + '=' + JSON.stringify(value).slice(0, 60) + (rule ? ' expected ' + rule.source.slice(0, 70) : ' not allowed here'))
      continue
    }
    if (name === 'data-sb-piece' && !(PIECE_HOSTS[value] ?? []).includes(tag)) {
      issue('DESIGN_ATTR_REJECTED', where)
      continue
    }
    if (name === 'data-sb-form' && tag !== 'form') {
      issue('DESIGN_ATTR_REJECTED', where)
      continue
    }
    attributes[RENAME[key] ?? RENAME[name] ?? key] = value === '' && Object.hasOwn(GLOBAL, name) && name === 'hidden' ? true
      : value === '' && ['required', 'checked', 'disabled', 'selected', 'open', 'hidden'].includes(name) ? true : value
  }
  // A link that opens a new window never hands the new page control of this one.
  if (tag === 'a' && attributes.target === '_blank' && !/\bnoopener\b/.test(attributes.rel ?? '')) attributes.rel = ((attributes.rel ?? '') + ' noopener').trim()
  return attributes
}

export function parseDesignHtml(source) {
  const issues = []
  const issue = (code, detail) => { if (issues.length < 40) issues.push({ code, detail }) }
  const root = { tag: 'root', attributes: {}, children: [] }
  const stack = [{ node: root, svg: false }]
  const text = String(source)
  if (text.length > 240_000) {
    issue('DESIGN_TOO_LARGE', String(text.length))
    return { tree: [], issues }
  }
  const pattern = /<!--(?:>|->|[\s\S]*?(?:-->|--!>|$))|<\/([A-Za-z][\w-]*)\s*>|<([A-Za-z][\w-]*)((?:\s+[^\s=/>"']+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>|([^<]+)|(<)/g
  let match
  while ((match = pattern.exec(text))) {
    const [whole, closing, opening, attrSource, selfClose, literal, stray] = match
    const top = stack.at(-1)
    if (stray) { issue('DESIGN_STRAY_BRACKET', '<'); top.node.children.push('<'); continue }
    if (literal !== undefined) {
      const value = decode(literal).replace(/\s+/g, ' ')
      // A space between two inline things ("dressing," <i>remembering</i>) is content; between rows of a table it is not.
      if (value.trim()) top.node.children.push(value)
      else if (top.node.children?.length && !NO_SPACE_PARENTS.has(top.name)) {
        const last = top.node.children.at(-1)
        if (typeof last !== 'string' || !/\s$/.test(last)) top.node.children.push(' ')
      }
      continue
    }
    if (whole.startsWith('<!--')) continue
    if (closing) {
      const name = closing.toLowerCase()
      const at = stack.findLastIndex((entry) => entry.name === name)
      if (at > 0) stack.length = at
      continue
    }
    const lower = opening.toLowerCase()
    const svgContext = top.svg || lower === 'svg'
    const tag = svgContext ? SVG_TAGS.get(lower) : HTML_TAGS.has(lower) || lower === 'form' ? lower : undefined
    if (!tag) {
      issue('DESIGN_TAG_BLOCKED', '<' + opening + '>')
      if (!selfClose && !VOID.has(lower)) {
        const keep = !DROP_WITH_CONTENT.has(lower) && !svgContext
        stack.push({ name: lower, node: keep ? top.node : { children: [] }, svg: top.svg, dropped: keep ? top.dropped : true })
      }
      continue
    }
    const raw = [...attrSource.matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)]
      .map(([, name, a, b, c]) => [name, decode(a ?? b ?? c ?? '')])
    const node = { tag, attributes: cleanAttrs(tag, svgContext, raw, issue), children: [] }
    if (!top.dropped) top.node.children.push(node)
    if (!selfClose && !VOID.has(tag)) stack.push({ name: lower, node, svg: svgContext, dropped: top.dropped })
  }
  return { tree: root.children, issues }
}

const BIND = /\{\{\s*([\w.-]+)\s*\}\}/g
export const bindingsIn = (tree) => {
  const found = []
  const walk = (node) => {
    if (typeof node === 'string') for (const [, path] of node.matchAll(BIND)) found.push(path)
    else {
      for (const value of Object.values(node.attributes)) if (typeof value === 'string') for (const [, path] of value.matchAll(BIND)) found.push(path)
      node.children.forEach(walk)
    }
  }
  tree.forEach(walk)
  return found
}

const lookup = (data, path) => path.split('.').reduce((value, key) => value == null ? undefined : value[key], data)

// A text with its {{bindings}} filled from the record (an empty string where a value is missing).
export const fillBindings = (text, data) => String(text).replace(BIND, (_, path) => { const found = lookup(data, path); return typeof found === 'string' || typeof found === 'number' ? String(found) : '' })

// Replace {{facts.hours}}, {{brand.name}}, {{sections.menu.items.0.meta}} with the single recorded value.
export function bindDesignTree(tree, data) {
  const missing = []
  const fill = (value, encode = false) => value.replace(BIND, (all, path, at) => {
    const found = lookup(data, path)
    if (typeof found === 'string' || typeof found === 'number') return encode && value.slice(0, at).includes('?') ? encodeURIComponent(String(found)) : String(found)
    missing.push(path)
    return ''
  })
  // A value placed after the "?" of a web link (a map search for the address) is made safe for a link, so it need not be hand-encoded.
  const walk = (node) => typeof node === 'string' ? fill(node) : {
    tag: node.tag,
    attributes: Object.fromEntries(Object.entries(node.attributes).map(([key, value]) => [key, typeof value === 'string' ? fill(value, key === 'href' && /^https?:/i.test(value)) : value])),
    children: node.children.map(walk),
  }
  const bound = tree.map(walk)
  // A href built from a fact must still be a safe link after binding.
  const unsafe = []
  const check = (node) => {
    if (typeof node === 'string') return
    // A phone number is written for people ("+1 555 0134", "02-555-0142"); a tel: link wants digits only.
    if (node.tag === 'a' && /^tel:/i.test(node.attributes.href ?? '')) node.attributes.href = 'tel:' + node.attributes.href.slice(4).replace(/[^\d+]/g, '')
    if (node.tag === 'a' && typeof node.attributes.href === 'string' && !PER_TAG.a.href.test(node.attributes.href)) {
      unsafe.push(node.attributes.href)
      node.attributes.href = '#'
    }
    node.children.forEach(check)
  }
  bound.forEach(check)
  return { tree: bound, missing: [...new Set(missing)], unsafe }
}

export const nodesIn = (tree, test, out = []) => {
  for (const node of tree) { if (typeof node === 'string') continue; if (test(node)) out.push(node); nodesIn(node.children, test, out) }
  return out
}
export const textOf = (tree) => tree.map((node) => typeof node === 'string' ? node : textOf(node.children)).join(' ')

const srcSetUrls = (value) => typeof value !== 'string' ? []
  : value.split(',').map((entry) => entry.trim().split(/\s+/)[0]).filter(Boolean)

const collectImageSources = (tree) => tree.flatMap((node) => {
  if (typeof node === 'string') return []
  const own = [
    ...(node.tag === 'img' && node.attributes.src ? [node.attributes.src] : []),
    ...(node.tag === 'img' || node.tag === 'source' ? srcSetUrls(node.attributes.srcSet) : []),
  ]
  return [...own, ...collectImageSources(node.children)]
})

// Every <img> and <source> picture source in a tree, so the caller can check each one points at a real, filled asset.
export const imageSources = (tree) => [...new Set(collectImageSources(tree))]

export function scanHtmlCommentEnd(html, lt) {
  if (html[lt + 4] === '>') return lt + 5
  if (html.startsWith('--->', lt + 2)) return lt + 6
  const endStandard = html.indexOf('-->', lt + 4)
  const endBang = html.indexOf('--!>', lt + 4)
  if (endStandard === -1 && endBang === -1) return html.length
  if (endStandard === -1) return endBang + 4
  if (endBang === -1) return endStandard + 3
  return endStandard < endBang ? endStandard + 3 : endBang + 4
}

export function scanHtmlTagEnd(text, pos) {
  let quote = ''
  while (pos < text.length) {
    const ch = text[pos]
    if (quote) {
      if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      return pos + 1
    }
    pos++
  }
  return text.length
}

function scanForeignStyleEnd(text, startPos) {
  let i = startPos
  while (i < text.length) {
    const lt = text.indexOf('<', i)
    if (lt < 0) return { bodyEnd: text.length, nextEnd: text.length }
    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9)
      i = end < 0 ? text.length : end + 3
      continue
    }
    if (text.startsWith('<!--', lt)) {
      i = scanHtmlCommentEnd(text, lt)
      continue
    }
    const closeMatch = /^<\/style(?=[\s/>]|$)[^>]*>/i.exec(text.slice(lt))
    if (closeMatch) return { bodyEnd: lt, nextEnd: lt + closeMatch[0].length }
    i = lt + 1
  }
  return { bodyEnd: text.length, nextEnd: text.length }
}

// Inject snippet after the first real <head...> opening tag, skipping HTML comments, raw-text elements, and quoted attributes.
export function injectIntoHtmlHead(html, snippet, { fallbackPrepend = false } = {}) {
  const text = String(html ?? '')
  const foreignStack = []
  const isForeign = () => foreignStack.length > 0 && foreignStack[foreignStack.length - 1] !== 'foreignobject'
  let doctypeEnd = -1
  let i = 0
  while (i < text.length) {
    const lt = text.indexOf('<', i)
    if (lt < 0) break
    if (text.startsWith('<!--', lt)) {
      i = scanHtmlCommentEnd(text, lt)
      continue
    }
    if (isForeign() && text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9)
      i = end < 0 ? text.length : end + 3
      continue
    }
    if (/^<!doctype\b/i.test(text.slice(lt))) {
      const gt = text.indexOf('>', lt + 2)
      const end = gt < 0 ? text.length : gt + 1
      if (doctypeEnd < 0) doctypeEnd = end
      i = end
      continue
    }
    if (text.startsWith('<!', lt) || text.startsWith('<?', lt)) {
      const gt = text.indexOf('>', lt + 2)
      i = gt < 0 ? text.length : gt + 1
      continue
    }
    if (text[lt + 1] === '/') {
      const closeMatch = /^<\/([A-Za-z][\w-]*)(?=[\s/>]|$)[^>]*>/.exec(text.slice(lt))
      if (!closeMatch) { i = lt + 1; continue }
      const lowerClose = closeMatch[1].toLowerCase()
      const idx = foreignStack.lastIndexOf(lowerClose)
      if (idx >= 0) foreignStack.length = idx
      i = lt + closeMatch[0].length
      continue
    }
    const open = /^<([A-Za-z][\w-]*)(?=[\s/>]|$)/.exec(text.slice(lt))
    if (!open) {
      i = lt + 1
      continue
    }
    const tagName = open[1].toLowerCase()
    const tagEnd = scanHtmlTagEnd(text, lt + 1 + open[1].length)
    const selfClose = /\/\s*>$/.test(text.slice(lt, tagEnd))
    const wasForeign = isForeign()
    if (!wasForeign && tagName === 'head') {
      return text.slice(0, tagEnd) + snippet + text.slice(tagEnd)
    }
    if (!selfClose && (tagName === 'svg' || tagName === 'math' || (wasForeign && tagName === 'foreignobject'))) {
      foreignStack.push(tagName)
    }
    if (wasForeign && tagName === 'style' && !selfClose) {
      i = scanForeignStyleEnd(text, tagEnd).nextEnd
      continue
    }
    if (!wasForeign && (tagName === 'script' || tagName === 'style' || tagName === 'title' || tagName === 'textarea') && !selfClose) {
      const closer = new RegExp('<\\/' + tagName + '(?=[\\s/>])[^>]*>', 'gi')
      closer.lastIndex = tagEnd
      const closeMatch = closer.exec(text)
      i = closeMatch ? closer.lastIndex : text.length
      continue
    }
    i = tagEnd
  }
  if (doctypeEnd >= 0) {
    return text.slice(0, doctypeEnd) + `<head>${snippet}</head>` + text.slice(doctypeEnd)
  }
  return (fallbackPrepend ? snippet : `<head>${snippet}</head>`) + text
}

// Replace real <style> blocks while skipping HTML comments, bogus comments/doctypes, foreign CDATA, and other RAWTEXT/RCDATA elements.
export function replaceStyleBlocks(html, replacer) {
  const text = String(html ?? '')
  const foreignStack = []
  const isForeign = () => foreignStack.length > 0 && foreignStack[foreignStack.length - 1] !== 'foreignobject'
  let out = ''
  let i = 0
  while (i < text.length) {
    const lt = text.indexOf('<', i)
    if (lt < 0) { out += text.slice(i); break }
    out += text.slice(i, lt)
    if (text.startsWith('<!--', lt)) {
      const close = scanHtmlCommentEnd(text, lt)
      out += text.slice(lt, close)
      i = close
      continue
    }
    if (isForeign() && text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9)
      const close = end < 0 ? text.length : end + 3
      out += text.slice(lt, close)
      i = close
      continue
    }
    if (text.startsWith('<!', lt) || text.startsWith('<?', lt)) {
      const gt = text.indexOf('>', lt + 2)
      const close = gt < 0 ? text.length : gt + 1
      out += text.slice(lt, close)
      i = close
      continue
    }
    if (text[lt + 1] === '/') {
      const closeMatch = /^<\/([A-Za-z][\w-]*)(?=[\s/>]|$)[^>]*>/.exec(text.slice(lt))
      if (!closeMatch) { out += '<'; i = lt + 1; continue }
      const lowerClose = closeMatch[1].toLowerCase()
      const idx = foreignStack.lastIndexOf(lowerClose)
      if (idx >= 0) foreignStack.length = idx
      const close = lt + closeMatch[0].length
      out += text.slice(lt, close)
      i = close
      continue
    }
    const open = /^<([A-Za-z][\w-]*)(?=[\s/>]|$)/.exec(text.slice(lt))
    if (!open) { out += '<'; i = lt + 1; continue }
    const tagName = open[1].toLowerCase()
    const tagEnd = scanHtmlTagEnd(text, lt + 1 + open[1].length)
    const selfClose = /\/\s*>$/.test(text.slice(lt, tagEnd))
    const wasForeign = isForeign()
    if (tagName === 'style' && !(wasForeign && selfClose)) {
      const endPos = text[tagEnd - 1] === '>' ? tagEnd - 1 : tagEnd
      const attrs = text.slice(lt + 6, endPos).replace(/\/$/, '')
      let bodyEnd, nextEnd
      if (wasForeign) {
        ({ bodyEnd, nextEnd } = scanForeignStyleEnd(text, tagEnd))
      } else {
        const closer = /<\/style(?=[\s/>])[^>]*>/gi
        closer.lastIndex = tagEnd
        const closeMatch = closer.exec(text)
        bodyEnd = closeMatch ? closeMatch.index : text.length
        nextEnd = closeMatch ? closer.lastIndex : text.length
      }
      const body = text.slice(tagEnd, bodyEnd)
      out += replacer(attrs, body, text.slice(lt, nextEnd))
      i = nextEnd
      continue
    }
    if (!selfClose && (tagName === 'svg' || tagName === 'math' || (wasForeign && tagName === 'foreignobject'))) {
      foreignStack.push(tagName)
    }
    if (!wasForeign && (tagName === 'script' || tagName === 'title' || tagName === 'textarea') && !selfClose) {
      const closer = new RegExp('<\\/' + tagName + '(?=[\\s/>])[^>]*>', 'gi')
      closer.lastIndex = tagEnd
      const closeMatch = closer.exec(text)
      const nextEnd = closeMatch ? closer.lastIndex : text.length
      out += text.slice(lt, nextEnd)
      i = nextEnd
      continue
    }
    out += text.slice(lt, tagEnd)
    i = tagEnd
  }
  return out
}
