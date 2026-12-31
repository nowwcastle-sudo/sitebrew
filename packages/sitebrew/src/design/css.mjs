// Agent-written stylesheet: checked, then scoped under one attribute selector so it can only style its own page.
const BAD_VALUE = /expression\s*\(|javascript:|@import|behavior\s*:|-moz-binding|\\|<|>|url\s*\((?!\s*["']?#[\w-]+["']?\s*\))|image-set\s*\(|\bsrc\s*:/i
const PROP = /^(?:--[\w-]+|-webkit-(?:text-stroke|text-stroke-width|text-stroke-color|mask|background-clip|text-fill-color|line-clamp|box-orient|appearance|text-size-adjust|font-smoothing|tap-highlight-color|box-decoration-break)|-moz-(?:appearance|osx-font-smoothing)|[a-z][a-z-]*)$/

// A picture drawn as an SVG data URI (a pattern, a texture, a divider) cannot run script or load anything when it is a CSS
// background, but only a plain drawing is taken: no script, style, image, use or foreignObject, no link of any kind.
const SVG_UNSAFE = /<\s*(?:script|foreignobject|image|style|iframe|embed|object|use|a)\b|\bon\w+\s*=|href\s*=|xlink|javascript:|@import|url\s*\(|&#|<!/i
function safeSvgData(payload, base64) {
  let svg
  try { svg = base64 ? Buffer.from(payload, 'base64').toString('utf8') : decodeURIComponent(payload) } catch { return false }
  return /^\s*<svg\b/i.test(svg) && !SVG_UNSAFE.test(svg) && !/[<>]/.test(payload)
}
const SVG_URL = [/url\(\s*"data:image\/svg\+xml(;base64)?(?:;(?:utf8|charset=utf-8))?,([^"]{1,4500})"\s*\)/gi, /url\(\s*'data:image\/svg\+xml(;base64)?(?:;(?:utf8|charset=utf-8))?,([^']{1,4500})'\s*\)/gi]
// Quoted strings may carry hex escapes (content: "\25C6"), which stand for one character and nothing else.
const QUOTED = /(["'])((?:\\[0-9a-fA-F]{1,6} ?|[^"'\\<>])*)\1/g
export function valueAllowed(value) {
  let rest = value
  for (const pattern of SVG_URL) rest = rest.replace(pattern, (all, base64, payload) => safeSvgData(payload, Boolean(base64)) ? 'none' : all)
  rest = rest.replace(QUOTED, '""')
  return !BAD_VALUE.test(rest)
}
const GROUP_AT_RULES = new Set(['media', 'supports', 'container', 'layer'])
const NESTED = new Set([...GROUP_AT_RULES, 'keyframes'])

export function splitTop(text, delimiter) {
  const parts = []
  let depth = 0, quote = '', start = 0
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quote) { if (char === quote) quote = ''; continue }
    if (char === '"' || char === "'") quote = char
    else if (char === '(' || char === '[' || char === '{') depth++
    else if (char === ')' || char === ']' || char === '}') depth--
    else if (char === delimiter && depth === 0) { parts.push(text.slice(start, i)); start = i + 1 }
  }
  parts.push(text.slice(start))
  return parts.map((part) => part.trim()).filter(Boolean)
}

function blocks(css) {
  const out = []
  let i = 0
  while (i < css.length) {
    const open = css.indexOf('{', i)
    if (open === -1) { if (css.slice(i).trim()) out.push({ prelude: css.slice(i).trim(), body: null }); break }
    let depth = 1, j = open + 1, quote = ''
    for (; j < css.length && depth; j++) {
      const char = css[j]
      if (quote) { if (char === quote) quote = ''; continue }
      if (char === '"' || char === "'") quote = char
      else if (char === '{') depth++
      else if (char === '}') depth--
    }
    out.push({ prelude: css.slice(i, open).trim(), body: css.slice(open + 1, j - 1) })
    i = j
  }
  return out
}

export const escapeStyleText = (css) => String(css ?? '').replace(/<\/style/gi, '\\3c /style')

export function scopeDesignCss(source, scope) {
  const issues = []
  const issue = (code, detail) => { if (issues.length < 40) issues.push({ code, detail: String(detail).slice(0, 80) }) }
  const text = String(source ?? '')
  if (text.length > 120_000) { issue('DESIGN_CSS_TOO_LARGE', text.length); return { css: '', issues } }
  const root = '[data-sbd="' + scope + '"]'
  const selectorOf = (selector) => {
    const trimmed = selector.trim()
    if (!trimmed || /</.test(trimmed) || /(?:^|[>+~])\s*>|>\s*(?:$|[>+~])/.test(trimmed)) {
      issue('DESIGN_SELECTOR_REJECTED', trimmed)
      return null
    }
    if (/^(?:html|:root|body)$/i.test(trimmed)) return root
    if (/^(?:html|:root|body)\b[\s>+~]/i.test(trimmed)) return root + trimmed.replace(/^(?:html|:root|body)/i, '')
    // A pseudo-element of the page (body::before, a margin stripe or a texture) is the root's own pseudo-element.
    if (/^(?:html|:root|body)::?(?:before|after)$/i.test(trimmed)) return root + trimmed.replace(/^(?:html|:root|body)/i, '')
    if (/\[data-sb(?!-(?:holiday|piece|form|menu|print|checklist-bar|wide|craft)\b)|(?<![\w-])sb-|^@/.test(trimmed)) { issue('DESIGN_SELECTOR_REJECTED', trimmed); return null }
    return root + ' ' + trimmed
  }
  const declarations = (body) => splitTop(body, ';').map((declaration) => {
    const at = declaration.indexOf(':')
    if (at < 1) { issue('DESIGN_DECLARATION_REJECTED', declaration); return null }
    const property = declaration.slice(0, at).trim().toLowerCase()
    const value = declaration.slice(at + 1).trim()
    if (!PROP.test(property) || !valueAllowed(value) || value.length > (/data:image\/svg/i.test(value) ? 4800 : 600)) { issue('DESIGN_DECLARATION_REJECTED', declaration); return null }
    return property + ':' + value
  }).filter(Boolean).join(';')
  const rules = (list, nested) => list.map(({ prelude, body }) => {
    if (body === null) { issue('DESIGN_CSS_INCOMPLETE', prelude); return '' }
    if (prelude.startsWith('@')) {
      const name = /^@([\w-]+)/.exec(prelude)?.[1]?.replace(/^-webkit-/, '')
      if (!NESTED.has(name) || (nested && !GROUP_AT_RULES.has(name) && name !== 'keyframes')) { issue('DESIGN_AT_RULE_REJECTED', prelude); return '' }
      if (name === 'keyframes') {
        const frames = blocks(body).map((frame) => {
          if (frame.body === null) { issue('DESIGN_CSS_INCOMPLETE', frame.prelude); return '' }
          if (frame.prelude.trim().startsWith('@')) { issue('DESIGN_AT_RULE_REJECTED', frame.prelude); return '' }
          const selectors = frame.prelude.split(',').map((sel) => sel.trim())
          if (!selectors.length || selectors.some((sel) => !/^(?:from|to|(?:\d+(?:\.\d+)?|\.\d+)%)$/i.test(sel))) {
            issue('DESIGN_SELECTOR_REJECTED', frame.prelude)
            return ''
          }
          const content = declarations(frame.body)
          return content ? selectors.join(',') + '{' + content + '}' : ''
        }).join('')
        return prelude.replace(/[^\w@ -]/g, '') + '{' + frames + '}'
      }
      return prelude.replace(/[{}<>]/g, '') + '{' + rules(blocks(body), true) + '}'
    }
    const written = splitTop(prelude, ',')
    const selectors = written.map(selectorOf)
    if (selectors.includes(null)) return ''
    const content = declarations(body)
    // A background written for body or html belongs to the whole page, edge to edge and (for a fixed one) in a full-page picture too:
    // the same declarations also go on the real body, but only on a page that holds this design.
    const page = written.some((selector) => /^(?:html|:root|body)$/i.test(selector.trim()))
      ? content.split(';').filter((declaration) => /^(?:background[\w-]*|--[\w-]+):/.test(declaration)).join(';') : ''
    return content ? selectors.join(',') + '{' + content + '}' + (page ? `body:has(${root}){${page}}` : '') : ''
  }).join('\n')
  const css = rules(blocks(text.replace(/\/\*[\s\S]*?\*\//g, '')), false)
  return { css, issues }
}

// Defaults sitebrew puts under every agent-written stylesheet, at the lowest specificity (:where adds none), so any rule the agent
// writes wins. They fix what agents get wrong again and again: targets under 24 px, and a phone number that breaks over two lines.
export const baseDesignCss = (scope) => {
  const root = '[data-sbd="' + scope + '"]'
  return [
    // The page's own background (set on body or html in the agent's stylesheet lands on this root) reaches the bottom of the window, as it does on a real body.
    `${root}{min-height:100vh;min-height:100dvh}`,
    `${root} :where(a[href^="tel:"]){white-space:nowrap}`,
    `${root} :where(input[type=checkbox],input[type=radio]){width:1.5rem;height:1.5rem}`,
    // Never smaller than a tap target, whatever the stylesheet says: a checkbox of 14 px cannot be hit on a phone.
    `${root} input[type=checkbox],${root} input[type=radio]{min-width:24px!important;min-height:24px!important}`,
    `${root} :where(button,select,textarea,summary,input:not([type=checkbox]):not([type=radio]):not([type=hidden])){min-height:24px}`,
    `${root} :where(button:disabled){cursor:not-allowed}`,
    `${root} :where(header a,nav a,footer a,li>a:only-child){display:inline-block;min-height:24px;min-width:24px}`,
    // Links and short facts that sit next to each other in a footer, address or menu must not run together ("phone" "email").
    `${root} :where(footer,address) :where(a+a,a+span,span+a){margin-inline-start:.6em}`,
    // The built-in checklist and its print button, plain but finished; any rule the agent writes wins.
    `${root} :where([data-sb-piece="checklist"]){list-style:none;padding-inline-start:0}`,
    // The piece draws the real checkbox; a drawn box of the agent's own (li::before) would stand beside it as a second, dead one.
    `${root} [data-sb-piece="checklist"]>li::before,${root} [data-sb-piece="checklist"]>li::after{content:none!important}`,
    `${root} :where([data-sb-piece="checklist"] label){display:flex;gap:.6em;align-items:flex-start}`,
    `${root} :where([data-sb-print]){font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:.3em;padding:.35em .9em;cursor:pointer}`,
    // The built-in menu: one button on a phone, gone on a wide screen (the script marks the nav data-sb-wide and opens it).
    `${root} :where([data-sb-menu]>summary){cursor:pointer;display:flex;align-items:center;min-height:24px;padding-block:.35em}`,
    `${root} [data-sb-piece="menu"][data-sb-wide] [data-sb-menu]>summary{display:none}`,
    // A link alone in its paragraph: padding grows its target without changing how lines break.
    `${root} :where(p,div,td,dd)>:where(a:only-child){padding-block:.25rem}`,
  ].join('\n')
}
