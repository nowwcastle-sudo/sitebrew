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

// Elements with their positions, for splicing the page text. null when the tags do not nest (the page is left alone).
function elementsOf(html) {
  const root = { children: [], parent: null }
  let at = root
  TAG.lastIndex = 0
  for (let match = TAG.exec(html); match; match = TAG.exec(html)) {
    const [whole, closing, tag, selfClosing] = match
    const name = tag.toLowerCase()
    if (VOID.has(name) || selfClosing) continue
    if (!closing) {
      const node = { name, start: match.index, openEnd: match.index + whole.length, end: -1, children: [], parent: at }
      at.children.push(node)
      at = node
    } else {
      if (at === root || at.name !== name) return null
      at.end = match.index + whole.length
      at.closeStart = match.index
      at = at.parent
    }
  }
  return at === root ? root : null
}
const within = (node, inner) => inner.start >= node.start && inner.end <= node.end
const flat = (node, out = []) => { out.push(node); node.children.forEach((child) => flat(child, out)); return out }

// A button that shows or hides a panel, where the panel follows the button (or the box holding the button) directly, becomes a
// native disclosure: the box holding the button turns into the <summary> (its class and style kept, the button becoming a span of
// the same class), the panel stays as written. The state the page had when it was first shown is kept (aria-expanded="true" opens it).
// A panel that cannot be joined to its button is shown open, so nothing is left permanently hidden.
function nativeDisclosures(html, report) {
  let folded = 0, opened = 0
  for (let guard = 0; guard < 60; guard++) {
    const root = elementsOf(html)
    if (!root) break
    const all = flat(root).filter((node) => node.name !== undefined)
    let did = false
    for (const button of all.filter((node) => node.name === 'button')) {
      const tag = html.slice(button.start, button.openEnd)
      const id = attr(tag, 'aria-controls')
      if (!id || attr(tag, 'aria-expanded') === undefined) continue
      const panel = all.find((node) => attr(html.slice(node.start, node.openEnd), 'id') === id && !within(node, button))
      if (!panel || within(panel, button) || within(button, panel)) continue
      let up = button
      while (up.parent && !within(up.parent, panel)) up = up.parent
      const holder = up.parent
      if (!holder || !holder.name) continue
      let side = panel
      while (side.parent !== holder) side = side.parent
      const wrap = up
      if (wrap === side || wrap.end > side.start || html.slice(wrap.end, side.start).trim() !== '') continue
      const wrapTag = html.slice(wrap.start, wrap.openEnd)
      const buttonSpan = (inner) => `<span${['class', 'style'].map((name) => attr(tag, name) === undefined ? '' : ` ${name}="${attr(tag, name)}"`).join('')}>${inner}</span>`
      const buttonInner = html.slice(button.openEnd, button.closeStart)
      const summaryHead = wrap === button ? ['class', 'style'].map((name) => attr(tag, name) === undefined ? '' : ` ${name}="${attr(tag, name)}"`).join('')
        : ['class', 'style'].map((name) => attr(wrapTag, name) === undefined ? '' : ` ${name}="${attr(wrapTag, name)}"`).join('')
      const summaryInner = wrap === button ? buttonInner
        : html.slice(wrap.openEnd, button.start) + buttonSpan(buttonInner) + html.slice(button.end, wrap.closeStart)
      const sideTag = html.slice(side.start, side.openEnd)
      const cleanedSide = hasHidden(sideTag) || side === panel ? html.slice(side.start, side.openEnd).replace(/\shidden(?:\s*=\s*(?:""|"hidden"|'hidden'))?(?=[\s>/])/i, '') + html.slice(side.openEnd, side.end) : html.slice(side.start, side.end)
      const panelTag = html.slice(panel.start, panel.openEnd)
      const withPanelShown = side === panel ? cleanedSide : cleanedSide.replace(panelTag, panelTag.replace(/\shidden(?:\s*=\s*(?:""|"hidden"|'hidden'))?(?=[\s>/])/i, ''))
      const open = attr(tag, 'aria-expanded') === 'true' ? ' open' : ''
      html = html.slice(0, wrap.start) + `<details${open}><summary${summaryHead}>${summaryInner}</summary>${withPanelShown}</details>` + html.slice(side.end)
      folded += 1
      did = true
      break
    }
    if (!did) break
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

// A button that only a script gave a job (a "turn the dial" or "add this word" button) does nothing once the script is gone, yet it is
// still announced and focused as a pressable button. Outside a form, a summary and a built-in piece it is marked disabled: it keeps its
// look and every selector written for buttons, drops out of the tab order, and is announced as unavailable instead of silently doing
// nothing. The copy that tells visitors to press it is the designer's to remove.
function deadButtons(html, report, notes) {
  const root = elementsOf(html)
  if (!root) return html
  const dead = flat(root).filter((node) => node.name === 'button').filter((button) => {
    if (hasDisabled(html.slice(button.start, button.openEnd))) return false
    for (let at = button.parent; at && at.name; at = at.parent) {
      if (at.name === 'summary') return false
      // A button inside a form submits it, unless it is type="button": that kind only ever did what the designer's script told it.
      if (at.name === 'form' && !/\stype\s*=\s*["']?button\b/i.test(html.slice(button.start, button.openEnd))) return false
      if (/\sdata-sb-(?:piece|form)\b/.test(html.slice(at.start, at.openEnd))) return false
    }
    return true
  })
  if (!dead.length) return html
  let out = html
  for (const button of dead.sort((a, b) => b.start - a.start)) {
    let tag = out.slice(button.start, button.openEnd)
    for (const name of ['aria-pressed', 'aria-expanded', 'aria-controls', 'aria-haspopup', 'tabindex']) tag = without(tag, name)
    tag = tag.replace(/^<button\b/i, '<button disabled')
    out = out.slice(0, button.start) + tag + out.slice(button.openEnd)
  }
  report.push({ kind: 'dead-button', count: dead.length, as: 'disabled (same look): these buttons only worked with the designer\'s script; remove any copy that tells visitors to press them' })
  // The button and the sentence that tells visitors to use it, side by side, so both can be removed or rewritten together.
  const labels = [...dead].sort((a, b) => a.start - b.start).map((button) => plain(html.slice(button.openEnd, button.closeStart))).filter(Boolean)
  const visible = out.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<button\b[\s\S]*?<\/button>/gi, '¶').replace(/<\/?(?:h[1-6]|p|li|ul|ol|div|section|header|footer|tr|figcaption|legend|form|br)\b[^>]*>/gi, '¶').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
  const asks = instructionSentences(visible)
  notes.push({ item: [...new Set(labels)].slice(0, 6).join(' | ') || 'button', why: `${dead.length} button${dead.length === 1 ? '' : 's'} did something only with the designer's script and now does nothing (disabled, same look). Remove the buttons, or turn them into a link, a form field or a details/summary` })
  for (const sentence of asks) notes.push({ item: sentence, why: 'this sentence tells visitors to use a button that does nothing now: remove or rewrite it with the button' })
  return out
}
// Sentences that tell a visitor to use something a script made work ("Tap a word to add it"), or promise what it did ("checked items are collected").
export const instructionSentences = (visible, extended = false) => [...new Set((String(visible).replace(/&#0*39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').match(/[^.!?。¶]*[.!?。¶]?/g) ?? []).map((sentence) => sentence.replace(/¶$/, '').trim())
  .filter((sentence) => sentence.length >= 8 && sentence.length <= 160 && /(?:[.!?。]|[다요])$/.test(sentence) && (/\b(?:tap|press|click|choose|pick|select|toggle|turn|drag|slide|swipe|replay|flip|move)\b/i.test(sentence) ||
    (extended && (/\b(?:tick(?:ed)?|check(?:ed)?|collected|gathered|added to|adds? up|moved (?:to|into)|copied (?:to|into)|your (?:list|picks?|choices?|selection))\b/i.test(sentence) ||
      /체크하면|선택하면|고르면|담기|담깁|담김|옮겨|옮기/.test(sentence))))))].slice(0, 4)
const hasDisabled = (tag) => /\sdisabled(?:\s*=|\s|>|\/)/i.test(tag)

// A button that only ticked a checkbox of the same page ("Hair colour" ticks the "Hair colour" box of the booking form) works without a
// script when it is a label for that checkbox: pressing a label ticks its box. Only a button whose text names exactly one checkbox (by its
// label or its value) is converted; anything else stays a dead button and is reported as one.
function buttonsToLabels(html, report) {
  const root = elementsOf(html)
  if (!root) return html
  const nodes = flat(root)
  const norm = (text) => String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  const labels = nodes.filter((node) => node.name === 'label')
  const boxes = [...html.matchAll(/<input\b[^>]*>/gi)].filter(([tag]) => /\stype\s*=\s*["']?checkbox\b/i.test(tag)).map(({ 0: tag, index }) => {
    const node = { start: index, openEnd: index + tag.length, end: index + tag.length }
    const id = attr(tag, 'id')
    const wrapper = labels.find((label) => within(label, node))
    const named = id && labels.find((label) => attr(html.slice(label.start, label.openEnd), 'for') === id)
    return { node, tag, id, texts: [wrapper && plain(html.slice(wrapper.openEnd, wrapper.closeStart)), named && plain(html.slice(named.openEnd, named.closeStart)), attr(tag, 'value')].filter(Boolean).map(norm) }
  })
  if (!boxes.length) return html
  const edits = []
  let count = 0
  for (const button of nodes.filter((node) => node.name === 'button')) {
    const tag = html.slice(button.start, button.openEnd)
    if (hasDisabled(tag) || /\stype\s*=\s*["']?submit/i.test(tag) || (!/\stype\s*=\s*["']?button/i.test(tag) && nodes.some((node) => node.name === 'form' && within(node, button)))) continue
    const text = norm(plain(html.slice(button.openEnd, button.closeStart)))
    // The strongest key that names exactly one checkbox: a data-* value ("data-svc"), the whole text, then its first word ("커트 문의에 담기" ticks "커트").
    const keys = [...[...tag.matchAll(/\sdata-[\w-]+\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((found) => norm(found[1] ?? found[2])), text, text.split(' ')[0]].filter((key) => key.length >= 1)
    let hits = []
    for (const key of keys) {
      const found = boxes.filter((box) => box.texts.includes(key))
      if (found.length === 1) { hits = found; break }
    }
    if (hits.length !== 1) continue
    const box = hits[0]
    if (!box.id) {
      box.id = 'sb-opt-' + (count + 1)
      edits.push({ start: box.node.start, end: box.node.openEnd, text: box.tag.replace(/^<input\b/i, '<input id="' + box.id + '"') })
    }
    let open = tag
    for (const name of ['type', 'aria-pressed', 'aria-expanded', 'aria-controls', 'aria-haspopup', 'tabindex', 'disabled']) open = without(open, name)
    edits.push({ start: button.start, end: button.openEnd, text: open.replace(/^<button\b/i, '<label for="' + box.id + '"') })
    edits.push({ start: button.closeStart, end: button.end, text: '</label>' })
    count += 1
  }
  if (!count) return html
  let out = html
  for (const edit of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  report.push({ kind: 'button-to-label', count, as: 'label for the checkbox it ticked: pressing it ticks the box without a script' })
  return out
}

export function mapInteractions(html) {
  const carried = [], notes = []
  const mapped = buttonsToLabels(nativeDisclosures(flattenTabs(String(html), carried), carried), carried)
  return { html: deadButtons(mapped, carried, notes), carried, notes }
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

// Controls that did something only through the designer's script: a disabled (dead) button, a checkbox or radio outside every form that
// the script copied into the form, and a form the built-in contact form replaced (its own submit handler is gone). The sentences around
// them that promise what they did ("체크하면 아래 예약 문의 장에 담깁니다", "적은 내용은 예약 문의 폼으로 옮겨집니다") are named so they are removed or rewritten.
// A sentence next to controls that still work (real checkboxes inside the form) is true and is left alone.
export function sentencesAroundDeadControls(html, { formReplaced = false } = {}) {
  const root = elementsOf(html)
  if (!root) return []
  const nodes = flat(root).filter((node) => node.name)
  const forms = nodes.filter((node) => node.name === 'form')
  const spots = []
  for (const button of nodes.filter((node) => node.name === 'button' && hasDisabled(html.slice(node.start, node.openEnd)))) spots.push(button)
  for (const match of html.matchAll(/<input\b[^>]*>/gi)) {
    if (!/\stype\s*=\s*["']?(?:checkbox|radio)\b/i.test(match[0]) || /\sform\s*=/i.test(match[0])) continue
    // A box that ticks by itself stays true to "Tick the box when it is done"; only a promise about where the tick goes ("are collected below") is stale.
    if (!forms.some((form) => match.index >= form.start && match.index < form.end)) spots.push({ start: match.index, end: match.index + match[0].length, moved: true })
  }
  // A form the built-in contact form replaced keeps its fields but not what its own script did with them ("moved into the booking form"); one with real checkboxes is not described that way.
  if (formReplaced) for (const form of forms) if (/data-sb-form/.test(html.slice(form.start, form.openEnd)) && !/<input\b[^>]*type\s*=\s*["']?(?:checkbox|radio)/i.test(html.slice(form.start, form.end))) spots.push({ ...form, moved: true })
  const found = []
  for (const spot of spots) {
    // The surrounding blocks, up to five levels, that hold a sentence promising something the controls no longer do.
    let level = 0
    for (let at = nodes.filter((node) => node.start <= spot.start && node.end >= spot.end && node !== spot).sort((a, b) => (b.start - a.start) || (a.end - b.end)); level < 5 && at.length; level += 1) {
      const block = at[level]
      if (!block || ['body', 'html', 'main'].includes(block.name)) break
      const text = html.slice(block.openEnd, block.closeStart ?? block.end).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<\/?(?:h[1-6]|p|li|ul|ol|div|section|header|footer|tr|figcaption|legend|form|br)\b[^>]*>/gi, '¶').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ')
      const here = instructionSentences(text, true).filter((sentence) => !spot.moved || /옮겨|옮기|담기|담깁|담김|collected|gathered|added to|moved|copied|go(?:es)? (?:in|into)|put (?:in|into)/i.test(sentence))
      found.push(...here)
    }
  }
  return [...new Set(found)].slice(0, 6)
}
