export const htmlBody = (html) => (/<body\b[^>]*>([^]*?)<\/body\s*>/i.exec(html)?.[1] ?? html)
  .replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1\s*>/gi, '')

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
function decodeEntity(match, named, number, hex) {
  if (named) {
    const key = named.toLowerCase()
    return Object.hasOwn(entities, key) ? entities[key] : match
  }
  const code = number ? Number(number) : parseInt(hex, 16)
  return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : match
}

export const htmlText = (html) => htmlBody(html).replace(/<[^>]*>/g, ' ')
  .replace(/&(?:([a-z]+)|#(\d{1,7})|#x([\da-f]{1,6}));/gi, decodeEntity).replace(/\s+/g, ' ').trim()
export const htmlCss = (html) => [...html.matchAll(/<style\b[^>]*>([^]*?)<\/style\s*>/gi)].map((match) => match[1]).join('\n')

export function attribute(tag, name) {
  const match = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag)
  return match?.[1] ?? match?.[2] ?? match?.[3]
}

export const hasClass = (tag, name) => attribute(tag, 'class')?.split(/\s+/).includes(name) ?? false
export const openingTags = (html) => Array.from(html.matchAll(/<[a-z][\w:-]*\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi),
  ([tag]) => tag)

export function pageSections(html) {
  const body = htmlBody(html)
  const main = /<main\b[^>]*>([^]*?)<\/main\s*>/i.exec(body)?.[1] ?? body
  const sections = []
  let start, depth = 0
  for (const match of main.matchAll(/<\/?section\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    if (match[0][1] !== '/') {
      if (depth++ === 0) start = match
    } else if (depth && --depth === 0) {
      sections.push({ tag: start[0], html: main.slice(start.index, match.index) })
    }
  }
  return sections
}
