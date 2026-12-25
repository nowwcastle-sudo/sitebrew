// The families named by a `font:` shorthand value ("700 clamp(2rem, 4vw, 3rem)/1.1 Fraunces, serif"). The size can be a length, a
// keyword or a size function (clamp, calc, min, max); the family list is whatever follows the size and the optional /line-height.
const SIZE_FUNCTION = /\b(?:clamp|calc|min|max)\(/i
const SIZE = /(?:^|\s)(?:\d*\.?\d+(?:px|rem|em|%|pt|vw|vh|ch)|(?:x{1,2}-)?(?:small|large)|medium|smaller|larger)(?:\s*\/\s*[\w.%-]+)?\s+(.+)$/i

// A size function with its nested brackets becomes a plain length, so what is left reads like an ordinary shorthand.
function withoutSizeFunctions(text) {
  let out = String(text)
  for (let match = SIZE_FUNCTION.exec(out); match; match = SIZE_FUNCTION.exec(out)) {
    let depth = 0, end = -1
    for (let at = match.index + match[0].length - 1; at < out.length; at++) {
      if (out[at] === '(') depth += 1
      else if (out[at] === ')' && --depth === 0) { end = at; break }
    }
    if (end < 0) break
    out = out.slice(0, match.index) + '1rem' + out.slice(end + 1)
  }
  return out
}

export function shorthandFamilies(value) {
  const list = SIZE.exec(withoutSizeFunctions(value).trim())?.[1]
  if (!list) return []
  return list.replace(/\s*!important\s*$/i, '').split(',').map((name) => name.trim().replace(/^(['"])(.*)\1$/, '$2')).filter(Boolean)
}
