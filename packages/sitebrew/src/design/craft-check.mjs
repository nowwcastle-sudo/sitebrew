// Craft warnings on the agent's stylesheet (switch: SITEBREW_CRAFT=check). Deterministic, advisory only: they never block a publish.
const sizesOf = (css) => [...css.matchAll(/font-size\s*:\s*([^;}]+)/gi)].map((match) => match[1].trim().toLowerCase())
const pxOf = (value) => /^(\d+(?:\.\d+)?)px$/.exec(value)?.[1]

export function craftWarnings(design) {
  const css = String(design?.css ?? '')
  if (!css.trim()) return []
  const out = []
  const sizes = sizesOf(css)
  const distinct = new Set(sizes)
  if (distinct.size < 4) out.push({ code: 'DESIGN_CRAFT_FLAT_TYPE', sizes: [...distinct], detail: 'Fewer than four font sizes: headings, lead text, body and small print all look alike. Give the page a real type scale.' })
  const tiny = [...distinct].filter((value) => Number(pxOf(value)) > 0 && Number(pxOf(value)) < 13)
  if (tiny.length) out.push({ code: 'DESIGN_CRAFT_TINY_TEXT', sizes: tiny, detail: 'Text under 13 px is hard to read on a phone; keep small print at 13 px or more.' })
  const families = Array.isArray(design.fonts) ? design.fonts.length : 0
  if (families > 3) out.push({ code: 'DESIGN_CRAFT_TOO_MANY_FONTS', count: families, detail: 'More than three font families. One display face and one text face read as one design.' })
  if (!/@media|clamp\s*\(|min\s*\(|max\s*\(/i.test(css)) out.push({ code: 'DESIGN_CRAFT_NOT_RESPONSIVE', detail: 'No media query or fluid size anywhere: the layout will not adapt to a phone.' })
  if (!/line-height\s*:/i.test(css)) out.push({ code: 'DESIGN_CRAFT_NO_LINE_HEIGHT', detail: 'No line-height set: browser default is tight for reading text. Use about 1.5 to 1.7 for body copy.' })
  if (!/:\s*focus|focus-visible/i.test(css)) out.push({ code: 'DESIGN_CRAFT_NO_FOCUS_STYLE', detail: 'No focus style: a keyboard visitor cannot see where they are.' })
  return out
}
