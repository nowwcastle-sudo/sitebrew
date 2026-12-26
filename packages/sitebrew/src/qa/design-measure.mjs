// Runs inside the smoke page (it is stringified into it), so it must not use imports or outer names.
// Measures what only a browser can: real text contrast against the real background, body text size,
// and the smallest touch target that is not a link inside a sentence.
export function designMeasure(doc, host) {
  const win = doc.defaultView
  const canvas = host.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const rgba = (css) => {
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = '#000'
    ctx.fillStyle = css
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
    return [r, g, b, a / 255]
  }
  const over = (top, under) => {
    const alpha = top[3] + under[3] * (1 - top[3])
    return alpha === 0 ? [0, 0, 0, 0] : [0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / alpha).concat(alpha)
  }
  const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
  const ratio = (x, y) => { const [a, b] = [lum(x), lum(y)].sort((p, q) => q - p); return (a + 0.05) / (b + 0.05) }
  // Backgrounds behind a node, as every colour the text can sit on: null when a real picture sits behind it (colour alone cannot tell).
  // A drawn pattern or texture (an SVG data address) leaves the colour under it as the backdrop; a gradient gives one colour per stop plus the colour under it
  // (a stripe or a small no-repeat gradient leaves it showing), and then the best of them counts (text over a gradient is only reported when it fails on every one).
  const backdrop = (node) => {
    const layers = []
    for (let at = node; at; at = at.parentElement) {
      const style = win.getComputedStyle(at)
      const image = style.backgroundImage
      let stops = null
      if (image !== 'none') {
        if (/url\(\s*["']?data:image\/svg\+xml/i.test(image) && !/(?:^|[\s,])url\((?!\s*["']?data:image\/svg)/i.test(image)) {
          // A drawn texture may paint its own solid shapes (roof tiles in brick red): the colours it uses count as places the text can sit.
          let source = image
          try { source = decodeURIComponent(image) } catch { /* keep the raw text */ }
          stops = [...new Set(source.match(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi) ?? [])].slice(0, 12).map((hex) => rgba(hex.length === 4 ? '#' + [...hex.slice(1)].map((c) => c + c).join('') : hex))
        }
        else if (/gradient\(/i.test(image) && !/url\(/i.test(image)) stops = (image.match(/rgba?\([^)]*\)/g) ?? []).map(rgba).filter((color) => color[3] > 0)
        else return null
        if (/gradient\(/i.test(image) && !stops.length) return null
      }
      const color = rgba(style.backgroundColor)
      layers.push({ color, stops })
      if (color[3] >= 0.99 && !stops?.length) break
      if (color[3] >= 0.99 && stops?.length && stops.every((stop) => stop[3] >= 0.99)) break
    }
    let bases = [[255, 255, 255, 1]]
    let gradient = false
    for (const { color, stops } of layers.reverse()) {
      if (color[3] > 0) bases = bases.map((under) => over(color, under))
      if (stops?.length) { gradient = true; bases = bases.flatMap((under) => [under, ...stops.map((stop) => over(stop, under))]).slice(0, 24) }
    }
    return { bases, gradient }
  }
  const opacityOf = (node) => { let value = 1; for (let at = node; at; at = at.parentElement) value *= Number(win.getComputedStyle(at).opacity); return value }
  const visible = (node) => node.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  const scope = doc.querySelector('.sbd-root')?.getAttribute('data-sbd') ?? null
  const fails = []
  let checked = 0, unknown = 0
  const bodySizes = []
  const walker = doc.createTreeWalker(doc.body, win.NodeFilter.SHOW_TEXT)
  const seen = new Set()
  for (let text = walker.nextNode(); text && checked < 600; text = walker.nextNode()) {
    const node = text.parentElement
    if (!node || seen.has(node) || !text.nodeValue.trim() || node.closest('svg, script, style') || !visible(node)) continue
    seen.add(node)
    const style = win.getComputedStyle(node)
    const size = parseFloat(style.fontSize)
    const own = [...node.childNodes].filter((child) => child.nodeType === 3).map((child) => child.nodeValue).join('').trim()
    // Text hidden from readers (a big decorative word) is still drawn, and the accessibility audit still measures its contrast; it only does not count as body text.
    if (/^(P|LI|DD|TD|BLOCKQUOTE|LABEL)$/.test(node.tagName) && own.length >= 25 && !node.closest('[aria-hidden="true"]')) bodySizes.push(size)
    const fg = rgba(style.color)
    if (fg[3] === 0) continue
    const back = backdrop(node)
    if (!back) { unknown += 1; continue }
    const alpha = opacityOf(node)
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
    const values = back.bases.map((base) => ratio(over([fg[0], fg[1], fg[2], fg[3] * alpha], base), base))
    const value = back.gradient ? Math.max(...values) : Math.min(...values)
    checked += 1
    if (value < (large ? 3 : 4.5)) fails.push({ scope, text: own.slice(0, 40) || node.textContent.trim().slice(0, 40), ratio: Math.round(value * 100) / 100 })
  }
  bodySizes.sort((a, b) => a - b)
  // A link inside a sentence is exempt (WCAG 2.5.8); a link alone in its block is not.
  // A button or link that something else sits on cannot be pressed, however good it looks. Checked on the whole page at once.
  const frame = win.frameElement
  const heightBefore = frame?.style.height
  if (frame) frame.style.height = doc.documentElement.scrollHeight + 'px'
  const covered = [...doc.querySelectorAll('a[href], button, input:not([type=hidden]), textarea, select, summary')]
    .filter((control) => control.getClientRects().length && visible(control))
    .flatMap((control) => {
      const { left, top, width, height } = control.getBoundingClientRect()
      if (width < 2 || height < 2) return []
      const above = doc.elementFromPoint(left + width / 2, top + height / 2)
      return above && above !== control && !control.contains(above) && !above.contains(control) && win.getComputedStyle(above).pointerEvents !== 'none'
        ? [{ scope, label: (control.textContent || control.getAttribute('aria-label') || control.tagName).trim().slice(0, 30), by: above.tagName.toLowerCase() + (above.getAttribute('class') ? '.' + above.getAttribute('class').split(/\s+/)[0] : '') }]
        : []
    })
  // A field or button cut off by a box that hides its overflow (a form wider than its card on a phone).
  const clipped = [...doc.querySelectorAll('a[href], button, input:not([type=hidden]), textarea, select')]
    .filter((control) => control.getClientRects().length && visible(control))
    // A skip link waits off the edge of the page until it is focused: that is its job, not a clipped control.
    .filter((control) => !(control.tagName === 'A' && /^#/.test(control.getAttribute('href') ?? '') && /skip|jump to|main content|본문|건너/i.test(control.textContent ?? '')))
    .flatMap((control) => {
      const box = control.getBoundingClientRect()
      for (let at = control.parentElement; at && at !== doc.body && at !== doc.documentElement; at = at.parentElement) {
        const style = win.getComputedStyle(at)
        if (!/^(hidden|clip)$/.test(style.overflowX) && !/^(hidden|clip)$/.test(style.overflowY)) continue
        const area = at.getBoundingClientRect()
        const hidesX = /^(hidden|clip)$/.test(style.overflowX)
        const hidesY = /^(hidden|clip)$/.test(style.overflowY)
        if ((hidesX && (box.right > area.right + 2 || box.left < area.left - 2)) || (hidesY && (box.bottom > area.bottom + 2 || box.top < area.top - 2))) {
          return [{ scope, label: (control.textContent || control.getAttribute('aria-label') || control.name || control.tagName).trim().slice(0, 30) }]
        }
      }
      return []
    })
  // Two pieces of text drawn on top of each other. Decoration hidden from readers is left out.
  // Text kept for screen readers only (a 1px box that hides its overflow, or a clip rectangle of nothing) is not on the page for a sighted visitor.
  const hiddenFromSight = (owner) => {
    for (let at = owner; at && at !== doc.body; at = at.parentElement) {
      const style = win.getComputedStyle(at)
      if (/inset\(\s*(?:50%|100%)|rect\(\s*0(?:px)?[ ,]+0(?:px)?[ ,]+0(?:px)?[ ,]+0/.test(style.clipPath + ' ' + style.clip)) return true
      if (/^(?:hidden|clip)$/.test(style.overflowX) || /^(?:hidden|clip)$/.test(style.overflowY)) {
        const box = at.getBoundingClientRect()
        if (box.width <= 2 || box.height <= 2) return true
      }
    }
    return false
  }
  const crushed = []
  const edgeText = []
  const wordBroken = []
  const phoneWrapped = []
  const edge2 = doc.documentElement.clientWidth
  const lines = []
  const reader = doc.createTreeWalker(doc.body, win.NodeFilter.SHOW_TEXT)
  for (let node = reader.nextNode(); node && lines.length < 900; node = reader.nextNode()) {
    const owner = node.parentElement
    if (!node.nodeValue.trim() || !owner || owner.closest('svg, script, style, [aria-hidden="true"]') || !visible(owner) || hiddenFromSight(owner)) continue
    const range = doc.createRange()
    range.selectNodeContents(node)
    const box = range.getBoundingClientRect()
    // One entry per drawn line, not per text node: a heading broken over three lines has three small boxes, and only the one that
    // runs into the paragraph below matters (the box of the whole node would dilute it).
    for (const rect of range.getClientRects()) if (rect.width > 2 && rect.height > 2) lines.push({ owner, box: rect, text: node.nodeValue.trim().slice(0, 24) })
    if (box.width > 2 && box.height > 2 && !range.getClientRects().length) lines.push({ owner, box, text: node.nodeValue.trim().slice(0, 24) })
    // Text squeezed into a sliver (a word per line) or pressed against the screen edge reads as broken on a phone.
    const rects = [...range.getClientRects()].filter((rect) => rect.width > 1)
    const rows = new Set(rects.map((rect) => Math.round(rect.top / 4))).size
    const length = node.nodeValue.trim().length
    if (((length >= 24 && rows >= 4) || (length >= 12 && rows >= 3)) && length / rows < 6) crushed.push({ scope, text: node.nodeValue.trim().slice(0, 30), charsPerLine: Math.round(length / rows) })
    // A phone number broken over two lines cannot be read out or remembered. Each number is measured on its own, not its paragraph.
    for (const match of node.nodeValue.matchAll(/\+?\(?\d{2,4}\)?[\s.-]\d{3,4}[\s.-]\d{3,4}/g)) {
      const part = doc.createRange()
      part.setStart(node, match.index)
      part.setEnd(node, match.index + match[0].length)
      if (new Set([...part.getClientRects()].filter((rect) => rect.width > 1).map((rect) => Math.round(rect.top / 4))).size > 1) phoneWrapped.push({ scope, text: match[0] })
    }
    // A heading whose word is cut across two lines ("Circuit directo/ry") reads as broken at any width.
    if (/^H[1-3]$/.test(owner.tagName) && /[A-Za-z가-힣]{6,}/.test(node.nodeValue)) {
      for (const word of node.nodeValue.matchAll(/[A-Za-z가-힣]{6,}/g)) {
        const part = doc.createRange()
        part.setStart(node, word.index)
        part.setEnd(node, word.index + word[0].length)
        const rows = new Set([...part.getClientRects()].filter((rect) => rect.width > 1).map((rect) => Math.round(rect.top / 4)))
        if (rows.size > 1 && win.getComputedStyle(owner).wordBreak !== 'keep-all') { wordBroken.push({ scope, text: word[0] }); break }
      }
    }
    // Text parked entirely off the page (a skip link waiting at left:-999px) is not pressed against the edge: nobody sees it.
    // Phones: any text near an edge. Wider windows: text sitting flush against the edge (a box pushed to the window side), but not text that deliberately bleeds past it.
    const flush = edge2 <= 480 ? (box.right > 0 && box.left < edge2 && (box.left < 6 || box.right > edge2 - 6)) : (box.left >= 0 && box.right <= edge2 && (box.left < 6 || box.right > edge2 - 6))
    if (flush && length >= 4 && win.getComputedStyle(owner).position !== 'fixed') edgeText.push({ scope, text: node.nodeValue.trim().slice(0, 30) })
  }
  // Text that something else lies over: a picture, a drawing, a coloured box or a bar painted above it hides it, however good it looks.
  // Checked on the whole page at once, so a bar fixed to the bottom is tested where it lands on the last lines of the page. Text drawn
  // on top of a picture is fine (the picture sits below it); a texture laid over the whole page is left alone.
  const textCovered = []
  const lift = doc.createElement('style')
  lift.textContent = '*{pointer-events:auto!important}'
  doc.head.append(lift)
  const paints = (element) => {
    if (/^(?:IMG|SVG|CANVAS|VIDEO|PICTURE)$/i.test(element.tagName)) return true
    const style = win.getComputedStyle(element)
    if (Number(style.opacity) < 0.5) return false
    if (style.backgroundImage !== 'none') return true
    const color = style.backgroundColor
    return !/^transparent$/i.test(color) && (/^rgba\(/i.test(color) ? Number(color.match(/[\d.]+/g)[3]) >= 0.5 : true)
  }
  const pageWide = (element) => { const box = element.getBoundingClientRect(); return box.width >= edge2 * 0.9 && box.height >= doc.documentElement.clientHeight * 0.9 }
  const checkedOwners = new Set()
  for (const line of lines) {
    const { owner } = line
    if (textCovered.length >= 5 || checkedOwners.has(owner) || owner.closest('a[href], button, summary, [role=button]')) continue
    checkedOwners.add(owner)
    const box = owner.getBoundingClientRect()
    if (box.width < 8 || box.height < 8) continue
    const above = doc.elementFromPoint(box.left + Math.min(box.width / 2, 40), box.top + box.height / 2)
    if (above && above !== owner && !owner.contains(above) && !above.contains(owner) && paints(above) && !pageWide(above)) {
      textCovered.push({ scope, text: line.text, by: above.tagName.toLowerCase() + (above.getAttribute('class') ? '.' + above.getAttribute('class').split(/\s+/)[0] : '') })
    }
  }
  lift.remove()
  // On a phone a header whose links pile up in rows (or fill a third of the screen) needs a menu button, or one scrolling row.
  const navStacked = []
  if (edge2 <= 480) {
    const high = win.innerHeight || doc.documentElement.clientHeight
    for (const header of doc.querySelectorAll('header, nav')) {
      if (!visible(header) || header.parentElement?.closest('header, nav')) continue
      const links = [...header.querySelectorAll('a[href]')].filter((link) => visible(link))
      const rows = new Set(links.map((link) => Math.round(link.getBoundingClientRect().top / 8))).size
      const box = header.getBoundingClientRect()
      const folds = header.querySelector('summary, button[aria-expanded], [aria-controls], [aria-haspopup]')
      const piled = links.length >= 4 && rows >= 3 && box.height > high * 0.2
      if (!folds && (piled || (header.tagName === 'HEADER' && box.height > high * 0.33 && links.length >= 3)) && getComputedStyle(header).position !== 'fixed') {
        navStacked.push({ scope, links: links.length, rows, heightPercent: Math.round((box.height / high) * 100) })
      }
    }
  }
  const overlaps = []
  for (let i = 0; i < lines.length && overlaps.length < 5; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i], b = lines[j]
      if (a.owner === b.owner || a.owner.contains(b.owner) || b.owner.contains(a.owner)) continue
      const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left)
      const h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top)
      if (w > 2 && h > 2 && (w * h) / Math.min(a.box.width * a.box.height, b.box.width * b.box.height) > 0.5) { overlaps.push({ scope, a: a.text, b: b.text, covered: Math.round(100 * (w * h) / Math.min(a.box.width * a.box.height, b.box.width * b.box.height)) + '%' }); break }
    }
  }
  // Letters drawn inside a picture (a dial, a sign, a chart label) that run into the page's own text, or into each other.
  const drawn = [...doc.querySelectorAll('svg text')].filter((node) => visible(node) && !hiddenFromSight(node.closest('svg'))).slice(0, 80).map((node) => ({ node, box: node.getBoundingClientRect(), text: node.textContent.trim().slice(0, 24) })).filter(({ box, text }) => text && box.width > 4 && box.height > 4)
  const cover = (a, b) => {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    return w > 2 && h > 2 ? (w * h) / Math.min(a.width * a.height, b.width * b.height) : 0
  }
  for (let i = 0; i < drawn.length && overlaps.length < 5; i++) {
    const line = lines.find((other) => cover(drawn[i].box, other.box) > 0.25)
    if (line) { overlaps.push({ scope, a: drawn[i].text, b: line.text }); continue }
    const twin = drawn.slice(i + 1).find((other) => other.node.closest('svg') === drawn[i].node.closest('svg') && cover(drawn[i].box, other.box) > 0.5)
    if (twin) overlaps.push({ scope, a: drawn[i].text, b: twin.text })
  }
  // Page shape: how much of the width the content uses, whether anything is drawn, and whether the page names itself and links onward.
  const rootNode = doc.querySelector('.sbd-root')
  const brand = (rootNode?.getAttribute('data-sb-brand') ?? '').trim().toLowerCase()
  const pageCount = Number(rootNode?.getAttribute('data-sb-pages') ?? 1)
  let left = edge2, right = 0, visual = 0
  for (const node of doc.body.querySelectorAll('*')) {
    if (!visible(node)) continue
    const box = node.getBoundingClientRect()
    if (box.width < 2 || box.height < 2) continue
    const own = [...node.childNodes].some((child) => child.nodeType === 3 && child.nodeValue.trim())
    const media = /^(IMG|SVG|CANVAS|INPUT|TEXTAREA|SELECT|BUTTON)$/i.test(node.tagName)
    if (own || media) { left = Math.min(left, box.left); right = Math.max(right, box.right) }
    if (/^(IMG|svg)$/i.test(node.tagName) && !node.parentElement.closest('svg')) visual = Math.max(visual, box.width * box.height)
  }
  const top = (node) => node.getBoundingClientRect().top < 200
  const inHeader = [...doc.querySelectorAll('header *, nav *, a, h1, strong, span, p, div')].some((node) => visible(node) && top(node) &&
    [...node.childNodes].some((child) => child.nodeType === 3 && child.nodeValue.toLowerCase().includes(brand)) && brand)
  const here = win.location.pathname
  const links = new Set([...doc.querySelectorAll('nav a[href], header a[href], a[href]')]
    .filter((link) => link.closest('nav, header') || (visible(link) && top(link)))
    .map((link) => link.getAttribute('href')).filter((href) => /^\/(?!\/)/.test(href)))
  if (frame) frame.style.height = heightBefore
  const inSentence = (link) => /^(P|LI|SPAN|TD|DD|LABEL|BLOCKQUOTE|EM|STRONG)$/.test(link.parentElement?.tagName ?? '') &&
    link.parentElement.textContent.replace(link.textContent, '').trim().length >= 12
  const targets = [...doc.querySelectorAll('a[href], button, input:not([type=hidden]), textarea, select, summary, [role=button]')]
    .filter((element) => element.getClientRects().length && !element.disabled && !(element.tagName === 'A' && inSentence(element)))
    .map((element) => { const { width, height } = element.getBoundingClientRect(); return { size: Math.min(width, height), label: (element.textContent || element.getAttribute('aria-label') || element.name || element.tagName).trim().slice(0, 30) + ' <' + element.tagName.toLowerCase() + (element.getAttribute('class') ? ' class=' + element.getAttribute('class').split(/\s+/)[0] : '') + '>' } })
  // Overflow that matters: text or a control reaching past the screen edge. Pure decoration the page clips is not a defect.
  const edge = doc.documentElement.clientWidth
  const spill = [...doc.body.querySelectorAll('a, button, input, textarea, select, img, h1, h2, h3, h4, p, li, span, label')]
    .filter((node) => visible(node) && ([...node.childNodes].some((child) => child.nodeType === 3 && child.nodeValue.trim()) || !['SPAN', 'P', 'LI', 'LABEL', 'H1', 'H2', 'H3', 'H4'].includes(node.tagName)))
    .filter((node) => !node.closest('svg, [aria-hidden="true"]'))
    .map((node) => node.getBoundingClientRect().right)
  return { scope, layout: { spanRatio: right > left ? (right - left) / edge2 : 0, visualArea: Math.round(visual), brandInHeader: Boolean(inHeader) || !brand, textChars: doc.body.innerText.replace(/\s+/g, ' ').trim().length, hangulChars: (doc.body.innerText.match(/[가-힣]/g) ?? []).length, navLinks: links.size, pageCount }, covered: covered.slice(0, 5), textCovered, crushed: crushed.slice(0, 5), edgeText: edgeText.slice(0, 5), phoneWrapped: phoneWrapped.slice(0, 5), wordBroken: wordBroken.slice(0, 5), navStacked: navStacked.slice(0, 3), clipped: clipped.slice(0, 5), overlaps, spill: Math.ceil(Math.max(0, ...spill)), edge, fails, checked, unknown, bodyMedianPx: bodySizes.length ? bodySizes[Math.floor(bodySizes.length / 2)] : null,
    minTarget: Math.floor(Math.min(10000, ...targets.map(({ size }) => size))),
    smallTargets: targets.filter(({ size }) => size < 24).slice(0, 5).map(({ label, size }) => ({ scope, label, size: Math.floor(size) })) }
}
