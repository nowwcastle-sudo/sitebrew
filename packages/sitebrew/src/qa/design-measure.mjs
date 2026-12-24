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
  // Background behind a node: null when an image or gradient sits behind it (cannot be measured by color alone).
  const backdrop = (node) => {
    const layers = []
    for (let at = node; at; at = at.parentElement) {
      const style = win.getComputedStyle(at)
      if (style.backgroundImage !== 'none') return null
      const color = rgba(style.backgroundColor)
      if (color[3] > 0) layers.push(color)
      if (color[3] >= 0.99) break
    }
    return layers.reduceRight((under, layer) => over(layer, under), [255, 255, 255, 1])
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
    if (!node || seen.has(node) || !text.nodeValue.trim() || node.closest('svg, script, style, [aria-hidden="true"]') || !visible(node)) continue
    seen.add(node)
    const style = win.getComputedStyle(node)
    const size = parseFloat(style.fontSize)
    const own = [...node.childNodes].filter((child) => child.nodeType === 3).map((child) => child.nodeValue).join('').trim()
    if (/^(P|LI|DD|TD|BLOCKQUOTE|LABEL)$/.test(node.tagName) && own.length >= 25) bodySizes.push(size)
    const fg = rgba(style.color)
    if (fg[3] === 0) continue
    const back = backdrop(node)
    if (!back) { unknown += 1; continue }
    const alpha = opacityOf(node)
    const shown = over([fg[0], fg[1], fg[2], fg[3] * alpha], back)
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
    const value = ratio(shown, back)
    checked += 1
    if (value < (large ? 3 : 4.5)) fails.push({ scope, text: own.slice(0, 40) || node.textContent.trim().slice(0, 40), ratio: Math.round(value * 100) / 100 })
  }
  bodySizes.sort((a, b) => a - b)
  // A link inside a sentence is exempt (WCAG 2.5.8); a link alone in its block is not.
  const inSentence = (link) => /^(P|LI|SPAN|TD|DD|LABEL|BLOCKQUOTE|EM|STRONG)$/.test(link.parentElement?.tagName ?? '') &&
    link.parentElement.textContent.replace(link.textContent, '').trim().length >= 12
  const targets = [...doc.querySelectorAll('a[href], button, input:not([type=hidden]), textarea, select, summary, [role=button]')]
    .filter((element) => element.getClientRects().length && !element.disabled && !(element.tagName === 'A' && inSentence(element)))
    .map((element) => { const { width, height } = element.getBoundingClientRect(); return { size: Math.min(width, height), label: (element.textContent || element.getAttribute('aria-label') || element.name || element.tagName).trim().slice(0, 30) } })
  // Overflow that matters: text or a control reaching past the screen edge. Pure decoration the page clips is not a defect.
  const edge = doc.documentElement.clientWidth
  const spill = [...doc.body.querySelectorAll('a, button, input, textarea, select, img, h1, h2, h3, h4, p, li, span, label')]
    .filter((node) => visible(node) && ([...node.childNodes].some((child) => child.nodeType === 3 && child.nodeValue.trim()) || !['SPAN', 'P', 'LI', 'LABEL', 'H1', 'H2', 'H3', 'H4'].includes(node.tagName)))
    .filter((node) => !node.closest('svg, [aria-hidden="true"]'))
    .map((node) => node.getBoundingClientRect().right)
  return { scope, spill: Math.ceil(Math.max(0, ...spill)), edge, fails, checked, unknown, bodyMedianPx: bodySizes.length ? bodySizes[Math.floor(bodySizes.length / 2)] : null,
    minTarget: Math.floor(Math.min(10000, ...targets.map(({ size }) => size))),
    smallTargets: targets.filter(({ size }) => size < 24).slice(0, 5).map(({ label, size }) => ({ scope, label, size: Math.floor(size) })) }
}
