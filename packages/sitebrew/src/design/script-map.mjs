// A designer's page that opens and closes things with a script (a folding answer, a row of tabs) loses the script when it is
// taken in, and the closed part stays closed for good. This module reads the markup for the two patterns it can recognise with
// confidence and gives each the built-in browser behaviour instead: a button that shows a hidden panel next to it becomes
// <details>/<summary>, and tabs become their panels shown one after another, each under the tab's own label. It looks at
// markup only, never runs or rewrites a script. Anything it does not recognise is left alone and named by behavioursIn().
const TAG = /<(\/?)([a-z][\w-]*)\b[^>]*?(\/?)>/gi
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

// Index just after the close tag that matches the element opened at `start` (the position of its "<"), or -1.
function endOf(html, start) {
  const open = /^<([a-z][\w-]*)\b/i.exec(html.slice(start, start + 40))
  if (!open) return -1
  const name = open[1].toLowerCase()
  let depth = 0
  TAG.lastIndex = start
  for (let match = TAG.exec(html); match; match = TAG.exec(html)) {
    const [whole, closing, tag, selfClosing] = match
    if (tag.toLowerCase() !== name || VOID.has(name) || selfClosing) continue
    depth += closing ? -1 : 1
    if (depth === 0) return match.index + whole.length
  }
  return -1
}

const attr = (tag, name) => new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(tag)?.slice(1).find((value) => value !== undefined)
const without = (tag, name) => tag.replace(new RegExp('\\s' + name + '(?:\\s*=\\s*(?:"[^"]*"|\'[^\']*\'))?(?=[\\s>/])', 'ig'), '')
const hasHidden = (tag) => /\shidden(?:\s*=\s*(?:""|"hidden"|'hidden'))?(?=[\s>/])/i.test(tag)
const openTagAt = (html, at) => /^<[^>]*>/.exec(html.slice(at))[0]
const plain = (inner) => inner.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
const idRule = (id) => new RegExp('<([a-z][\\w-]*)\\b[^>]*\\sid\\s*=\\s*["\']' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\'][^>]*>', 'i')

// Tab rows: the buttons go, every panel is shown, and a panel that does not begin with a heading gets one from its tab.
function flattenTabs(html, report) {
  let count = 0
  for (let from = 0; ;) {
    const list = /<([a-z][\w-]*)\b[^>]*\srole\s*=\s*["']tablist["'][^>]*>/i.exec(html.slice(from))
    if (!list) break
    const start = from + list.index
    const end = endOf(html, start)
    if (end < 0) { from = start + list[0].length; continue }
    const labels = new Map()
    for (const match of html.slice(start, end).matchAll(/<(button|a|li|div|span)\b[^>]*\srole\s*=\s*["']tab["'][^>]*>([\s\S]*?)<\/\1>/gi)) {
      const target = attr(match[0], 'aria-controls')
      if (target && plain(match[2])) labels.set(target, plain(match[2]))
    }
    html = html.slice(0, start) + html.slice(end)
    from = start
    for (const [id, label] of labels) {
      const found = idRule(id).exec(html)
      if (!found || !/\srole\s*=\s*["']tabpanel["']/i.test(found[0])) continue
      let tag = found[0]
      if (hasHidden(tag)) tag = tag.replace(/\shidden(?:\s*=\s*(?:""|"hidden"|'hidden'))?(?=[\s>/])/i, '')
      const after = html.slice(found.index + found[0].length)
      const heading = /^\s*<h[1-6]\b/i.test(after) ? '' : '<h3>' + label.replace(/</g, '&lt;') + '</h3>'
      html = html.slice(0, found.index) + tag + heading + after
    }
    count += labels.size || 1
  }
  if (count) report.push({ kind: 'tabs', count, as: 'every panel shown one after another, each under its tab label' })
  return html
}

// A button that shows or hides the panel right after it becomes a native disclosure; one whose panel is elsewhere stays a
// button and its panel is shown open, so nothing is left permanently hidden.
function nativeDisclosures(html, report) {
  let folded = 0, opened = 0
  for (let from = 0; ;) {
    const button = /<button\b[^>]*>/i.exec(html.slice(from))
    if (!button) break
    const start = from + button.index
    const tag = button[0]
    const id = attr(tag, 'aria-controls')
    const end = endOf(html, start)
    if (!id || end < 0 || attr(tag, 'aria-expanded') === undefined) { from = start + tag.length; continue }
    const next = /^\s*<[a-z][\w-]*\b[^>]*>/i.exec(html.slice(end))
    const panelAt = next ? end + next[0].indexOf('<') + (next[0].length - next[0].trimStart().length) : -1
    const panelTag = next ? next[0].trim() : ''
    const panelEnd = next ? endOf(html, panelAt) : -1
    if (next && attr(panelTag, 'id') === id && hasHidden(panelTag) && panelEnd > 0) {
      const label = html.slice(start + tag.length, end - '</button>'.length)
      const inner = html.slice(panelAt + panelTag.length, panelEnd - (/<\/([a-z][\w-]*)\s*>$/i.exec(html.slice(0, panelEnd))?.[0].length ?? 0))
      const panelKeep = ['class', 'role', 'style'].map((name) => attr(panelTag, name) === undefined ? '' : ` ${name}="${attr(panelTag, name)}"`).join('')
      const buttonClass = ['class', 'style'].map((name) => attr(tag, name) === undefined ? '' : ` ${name}="${attr(tag, name)}"`).join('')
      const open = attr(tag, 'aria-expanded') === 'true' ? ' open' : ''
      html = html.slice(0, start) + `<details${open}><summary${buttonClass}>${label}</summary><div${panelKeep}>${inner}</div></details>` + html.slice(panelEnd)
      folded += 1
      from = start + 10
      continue
    }
    from = start + tag.length
  }
  // Panels still hidden for a button that could not be joined to them.
  html = html.replace(/<([a-z][\w-]*)\b[^>]*\sid\s*=\s*["']([^"']+)["'][^>]*>/gi, (tag, _name, id) => {
    if (!hasHidden(tag) || !new RegExp('aria-controls\\s*=\\s*["\']' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\']', 'i').test(html)) return tag
    opened += 1
    return without(tag, 'hidden')
  })
  if (folded) report.push({ kind: 'disclosure', count: folded, as: 'native details/summary (keyboard and screen readers work as for any disclosure)' })
  if (opened) report.push({ kind: 'disclosure-elsewhere', count: opened, as: 'panel shown open: its button could not be joined to it (put the panel right after the button)' })
  return html
}

export function mapInteractions(html) {
  const carried = []
  return { html: nativeDisclosures(flattenTabs(String(html), carried), carried), carried }
}

// What a page script does that no built-in piece or CSS replaces, named so the owner's designer knows what is not carried.
const BEHAVIOURS = [
  [/setInterval|requestAnimationFrame|setTimeout/, 'timers and animation frames (anything that moves or follows the clock stays in its first-visit state)'],
  [/addEventListener\(\s*['"](?:input|change|keyup|keydown)['"]/, 'live updates while the visitor types or chooses'],
  [/addEventListener\(\s*['"](?:scroll|resize)['"]|IntersectionObserver/, 'scroll and resize effects'],
  [/localStorage|sessionStorage/, 'saving state between visits'],
  [/<canvas|getContext\(/, 'canvas drawing'],
  [/\.classList\.(?:toggle|add|remove)|\.hidden\s*=|style\.display/, 'showing and hiding parts on click (kept only where adoption reports a native details or tabs shown in full)'],
]
export const behavioursIn = (scriptText) => BEHAVIOURS.filter(([pattern]) => pattern.test(scriptText)).map(([, name]) => name)
