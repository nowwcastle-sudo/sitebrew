// "Did the guard step keep the design?" Captures the statically-isolated original page and the adopted page via the shared
// Chrome CDP pool, then compares pixels in pure Node (zero extra Chrome processes).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createBrowserPool } from './browser-pool.mjs'
import { escapeStyleText } from '../design/css.mjs'
import { injectIntoHtmlHead, scanHtmlCommentEnd } from '../design/html.mjs'
import { decodePng, diffRgbaBands } from './png.mjs'

const WIDTH = 1440
const HEIGHT = 3600
const BANDS = 12
const STRICT_CSP = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"
const EXTERNAL_URL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i
const VOID_BLOCKED = new Set(['base', 'embed', 'frame'])
const RAWTEXT_BLOCKED = new Set(['script', 'iframe', 'noscript', 'noembed', 'xmp'])
const CONTAINER_BLOCKED = new Set(['object', 'applet', 'frameset', 'template', 'math', 'svg'])
const RAWTEXT_PRESERVED = new Set(['title', 'textarea'])
const STRIP_CSS_IMPORT = /@import\b[^;{}\r\n]*(?:;|\r?\n|(?=\})|$)/gi
const NAMED_ENTITIES = {
  quot: '"', apos: "'", amp: '&', lt: '<', gt: '>', colon: ':', tab: '\t', newline: '\n', nbsp: '\u00a0',
  lpar: '(', rpar: ')', sol: '/', period: '.', num: '#', semi: ';', comma: ',', excl: '!', quest: '?',
  equals: '=', plus: '+', hyphen: '-', lowbar: '_', ast: '*', bsol: '\\',
}
const URL_ATTRS = new Set(['src', 'href', 'poster', 'xlink:href', 'background', 'ping', 'action', 'formaction', 'longdesc', 'usemap', 'cite', 'data'])

const decodeHtmlEntities = (text) => String(text ?? '').replace(
  /&(?:#0*(\d+);?|#x0*([\da-f]+);?|(quot|apos|amp|lt|gt|colon|tab|newline|nbsp|lpar|rpar|sol|period|num|semi|comma|excl|quest|equals|plus|hyphen|lowbar|ast|bsol);|(quot|amp|lt|gt|QUOT|AMP|LT|GT|nbsp)(?![=A-Za-z0-9]))/gi,
  (match, dec, hex, name, legacyName) => {
    if (dec) {
      const code = Number(dec)
      if (code === 9 || code === 10 || code === 12 || code === 13 || (code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff))) {
        return String.fromCodePoint(code)
      }
      return code >= 0 && code < 32 ? '' : match
    }
    if (hex) {
      const code = parseInt(hex, 16)
      if (code === 9 || code === 10 || code === 12 || code === 13 || (code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff))) {
        return String.fromCodePoint(code)
      }
      return code >= 0 && code < 32 ? '' : match
    }
    if (legacyName) {
      if (legacyName === 'nbsp' || /^(?:quot|amp|lt|gt)$/i.test(legacyName)) {
        return NAMED_ENTITIES[legacyName.toLowerCase()] ?? match
      }
      return match
    }
    return NAMED_ENTITIES[name.toLowerCase()] ?? match
  },
)

function scanCssStringEnd(s, quotePos) {
  const q = s[quotePos]
  let j = quotePos + 1
  while (j < s.length && s[j] !== q) {
    if (s[j] === '\\') {
      j += s.startsWith('\r\n', j + 1) ? 3 : 2
    } else if (s[j] === '\n' || s[j] === '\r' || s[j] === '\f') {
      return { end: j + 1, contentEnd: j, closed: false }
    } else {
      j++
    }
  }
  const contentEnd = j
  return { end: j < s.length ? j + 1 : j, contentEnd, closed: j < s.length }
}

function consumeBadUrlRemnants(s, pos) {
  while (pos < s.length) {
    if (s[pos] === '\\' && pos + 1 < s.length) {
      pos += s.startsWith('\r\n', pos + 1) ? 3 : 2
    } else if (s[pos] === ')') {
      return pos + 1
    } else {
      pos++
    }
  }
  return pos
}

const stripCssComments = (text) => {
  const s = String(text ?? '')
  let out = ''
  let i = 0
  while (i < s.length) {
    if (s.startsWith('/*', i)) {
      const end = s.indexOf('*/', i + 2)
      i = end < 0 ? s.length : end + 2
      continue
    }
    const ch = s[i]
    if (ch === '"' || ch === "'") {
      const { end } = scanCssStringEnd(s, i)
      out += s.slice(i, end)
      i = end
      continue
    }
    if (/^url\(/i.test(s.slice(i)) && (i === 0 || !/[\w-]/.test(s[i - 1]))) {
      out += s.slice(i, i + 4)
      let pos = i + 4
      while (pos < s.length) {
        while (pos < s.length && /\s/.test(s[pos])) { out += s[pos]; pos++ }
        if (s.startsWith('/*', pos)) {
          const end = s.indexOf('*/', pos + 2)
          pos = end < 0 ? s.length : end + 2
          continue
        }
        break
      }
      if (pos < s.length && (s[pos] === '"' || s[pos] === "'")) {
        const { end, closed } = scanCssStringEnd(s, pos)
        out += s.slice(pos, end)
        pos = end
        if (!closed) { i = pos; continue }
        while (pos < s.length) {
          while (pos < s.length && /\s/.test(s[pos])) { out += s[pos]; pos++ }
          if (s.startsWith('/*', pos)) {
            const end = s.indexOf('*/', pos + 2)
            pos = end < 0 ? s.length : end + 2
            continue
          }
          break
        }
        if (s[pos] === ')') { out += ')'; pos++ }
        i = pos
        continue
      }
      while (pos < s.length && s[pos] !== ')') {
        if (s[pos] === '\\' && pos + 1 < s.length) {
          const step = s.startsWith('\r\n', pos + 1) ? 3 : 2
          out += s.slice(pos, pos + step)
          pos += step
        } else { out += s[pos]; pos++ }
      }
      if (s[pos] === ')') { out += ')'; pos++ }
      i = pos
      continue
    }
    out += ch
    i++
  }
  return out
}

const decodeCssEscapes = (text) => String(text ?? '').replace(/\\(?:([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\f])?|([^\r\n\f0-9a-fA-F]))/g, (match, hex, ch) => {
  if (ch) return ch === '"' || ch === "'" || ch === '\\' ? match : ch
  const code = parseInt(hex, 16)
  if (code === 0x0a || code === 0x0c || code === 0x0d || code === 0x22 || code === 0x27 || code === 0x5c) return match
  if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\ufffd'
  return String.fromCodePoint(code)
})

const normalizeCssUrlValue = (raw) => String(raw ?? '')
  .replace(/\\(\r\n|[\r\n\f])/g, '')
  .replace(/\\(?:([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\f])?|([^\r\n\f0-9a-fA-F]))/g, (_, hex, ch) => {
    if (ch) return ch
    const code = parseInt(hex, 16)
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\ufffd'
    return String.fromCodePoint(code)
  })
  .replace(/[\x00-\x20\x7f]+/g, '')

function sanitizeCssUrls(css) {
  const s = String(css ?? '')
  let out = ''
  let i = 0
  while (i < s.length) {
    const ch = s[i]
    if (ch === '"' || ch === "'") {
      const { end } = scanCssStringEnd(s, i)
      out += s.slice(i, end)
      i = end
      continue
    }
    if (/^url\(/i.test(s.slice(i)) && (i === 0 || !/[\w-]/.test(s[i - 1]))) {
      let pos = i + 4
      while (pos < s.length && /\s/.test(s[pos])) pos++
      let rawUrl = ''
      let validToken = true
      if (pos < s.length && (s[pos] === '"' || s[pos] === "'")) {
        const { end, contentEnd, closed } = scanCssStringEnd(s, pos)
        if (!closed) {
          out += s.slice(i, end)
          i = end
          continue
        }
        rawUrl = s.slice(pos + 1, contentEnd).trim()
        pos = end
        while (pos < s.length && /\s/.test(s[pos])) pos++
        if (s[pos] === ')') pos++
      } else {
        const start = pos
        while (pos < s.length && s[pos] !== ')') {
          if (s[pos] === '\\' && pos + 1 < s.length) pos += s.startsWith('\r\n', pos + 1) ? 3 : 2
          else if (s[pos] === '\n' || s[pos] === '\r' || s[pos] === '\f') { validToken = false; pos++; break }
          else pos++
        }
        if (!validToken) {
          const badEnd = consumeBadUrlRemnants(s, pos)
          out += s.slice(i, badEnd)
          i = badEnd
          continue
        }
        rawUrl = s.slice(start, pos).trim()
        if (s[pos] === ')') pos++
      }
      const normalized = normalizeCssUrlValue(rawUrl)
      if (normalized && !normalized.startsWith('#') && !/^data:/i.test(normalized) && EXTERNAL_URL.test(normalized)) {
        out += 'none'
      } else {
        out += s.slice(i, pos)
      }
      i = pos
      continue
    }
    out += ch
    i++
  }
  return out
}

function sanitizeCssText(css) {
  return escapeStyleText(
    sanitizeCssUrls(
      decodeCssEscapes(stripCssComments(css)).replace(STRIP_CSS_IMPORT, ''),
    ),
  )
}

function sanitizeSrcset(raw) {
  const text = decodeHtmlEntities(raw).trim()
  if (!text) return null
  const kept = []
  let i = 0
  while (i < text.length) {
    while (i < text.length && /[\s,]/.test(text[i])) i++
    if (i >= text.length) break
    const urlStart = i
    while (i < text.length && !/\s/.test(text[i])) i++
    let url = text.slice(urlStart, i)
    let descriptor = ''
    if (url.endsWith(',') && (!/^data:/i.test(url) || /^data:[^,]*,$/i.test(url))) {
      url = url.replace(/,+$/, '')
    } else {
      while (i < text.length && /\s/.test(text[i])) i++
      if (i < text.length && text[i] !== ',') {
        const descStart = i
        let inParen = false
        while (i < text.length && (inParen || text[i] !== ',')) {
          if (text[i] === '(') inParen = true
          else if (text[i] === ')') inParen = false
          i++
        }
        descriptor = text.slice(descStart, i).trim()
      }
      if (text[i] === ',') i++
    }
    const trimmedUrl = url.replace(/[\x00-\x1f\x7f]+/g, '').trim()
    const normalizedUrl = trimmedUrl.replace(/\s+/g, '')
    if (!normalizedUrl) continue
    if (/[:/\\]/.test(descriptor)) continue
    if (/^data:/i.test(normalizedUrl) || !EXTERNAL_URL.test(normalizedUrl)) {
      kept.push(descriptor ? `${trimmedUrl} ${descriptor}` : trimmedUrl)
    }
  }
  return kept.length ? kept.join(', ') : null
}

function scanOpeningTag(html, lt, collectAttrs = true) {
  let pos = lt + 1
  while (pos < html.length && /[\w-]/.test(html[pos])) pos++
  const tagName = html.slice(lt + 1, pos)
  const lowerTag = tagName.toLowerCase()
  const attrs = collectAttrs ? [] : null
  let selfClose = false
  while (pos < html.length) {
    while (pos < html.length && (html[pos] === '/' || /\s/.test(html[pos]))) {
      if (html[pos] === '/' && html[pos + 1] === '>') { selfClose = true; pos++; break }
      pos++
    }
    if (pos >= html.length || html[pos] === '>') break
    const nameStart = pos
    while (pos < html.length && !/[\s=/>"']/.test(html[pos])) pos++
    const attrName = html.slice(nameStart, pos)
    if (!attrName) { pos++; continue }
    while (pos < html.length && /\s/.test(html[pos])) pos++
    let rawValue = null
    let quote = ''
    if (html[pos] === '=') {
      pos++
      while (pos < html.length && /\s/.test(html[pos])) pos++
      if (html[pos] === '"' || html[pos] === "'") {
        quote = html[pos]
        pos++
        const valStart = pos
        while (pos < html.length && html[pos] !== quote) pos++
        rawValue = html.slice(valStart, pos)
        if (html[pos] === quote) pos++
      } else {
        const valStart = pos
        while (pos < html.length && !/[\s>]/.test(html[pos])) {
          if (html[pos] === '/' && html[pos + 1] === '>') break
          pos++
        }
        rawValue = html.slice(valStart, pos)
      }
    }
    if (attrs) attrs.push({ name: attrName, rawValue, quote })
  }
  if (html[pos] === '>') pos++
  return { tagName, lowerTag, attrs, selfClose, endPos: pos }
}

function consumeBalancedContainer(html, startPos, targetLowerTag) {
  const foreignStack = targetLowerTag === 'svg' || targetLowerTag === 'math' ? [targetLowerTag] : []
  const isForeign = () => foreignStack.length > 0 && foreignStack[foreignStack.length - 1] !== 'foreignobject'
  let depth = 1
  let i = startPos
  while (i < html.length) {
    const lt = html.indexOf('<', i)
    if (lt < 0) return html.length
    if (html.startsWith('<!--', lt)) {
      i = scanHtmlCommentEnd(html, lt)
      continue
    }
    if (html[lt + 1] === '/') {
      const closeMatch = /^<\/([A-Za-z][\w-]*)(?=[\s/>]|$)[^>]*>/.exec(html.slice(lt))
      if (!closeMatch) { i = lt + 1; continue }
      const lowerClose = closeMatch[1].toLowerCase()
      i = lt + closeMatch[0].length
      const idx = foreignStack.lastIndexOf(lowerClose)
      if (idx >= 0) foreignStack.length = idx
      if (lowerClose === targetLowerTag) {
        depth--
        if (depth <= 0) return i
      }
      continue
    }
    if (isForeign() && html.startsWith('<![CDATA[', lt)) {
      const end = html.indexOf(']]>', lt + 9)
      i = end < 0 ? html.length : end + 3
      continue
    }
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const gt = html.indexOf('>', lt + 2)
      i = gt < 0 ? html.length : gt + 1
      continue
    }
    if (lt + 1 >= html.length || !/[A-Za-z]/.test(html[lt + 1])) {
      i = lt + 1
      continue
    }
    const { lowerTag, selfClose, endPos } = scanOpeningTag(html, lt, false)
    i = endPos
    if (lowerTag === targetLowerTag && !selfClose) {
      depth++
    }
    const wasForeign = isForeign()
    if (!selfClose && (lowerTag === 'svg' || lowerTag === 'math' || (wasForeign && lowerTag === 'foreignobject'))) {
      foreignStack.push(lowerTag)
    }
    if (!wasForeign && (lowerTag === 'style' || RAWTEXT_PRESERVED.has(lowerTag) || RAWTEXT_BLOCKED.has(lowerTag))) {
      const closer = new RegExp(`<\\/${lowerTag}(?=[\\s/>])[^>]*>`, 'gi')
      closer.lastIndex = i
      const closeMatch = closer.exec(html)
      i = closeMatch ? closer.lastIndex : html.length
    }
  }
  return html.length
}

function scanAndSanitizeHtml(html, baseDir) {
  let out = ''
  let i = 0
  while (i < html.length) {
    const lt = html.indexOf('<', i)
    if (lt < 0) { out += html.slice(i); break }
    out += html.slice(i, lt)
    if (html.startsWith('<!--', lt)) {
      const close = scanHtmlCommentEnd(html, lt)
      out += html.slice(lt, close)
      i = close
      continue
    }
    if (html[lt + 1] === '/') {
      const closeMatch = /^<\/([A-Za-z][\w-]*)(?=[\s/>]|$)[^>]*>/.exec(html.slice(lt))
      if (!closeMatch) {
        out += '<'
        i = lt + 1
        continue
      }
      const lowerClose = closeMatch[1].toLowerCase()
      i = lt + closeMatch[0].length
      if (VOID_BLOCKED.has(lowerClose) || RAWTEXT_BLOCKED.has(lowerClose) || CONTAINER_BLOCKED.has(lowerClose)) {
        continue
      }
      out += `</${closeMatch[1]}>`
      continue
    }
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const gt = html.indexOf('>', lt + 2)
      const close = gt < 0 ? html.length : gt + 1
      out += html.slice(lt, close)
      i = close
      continue
    }
    if (lt + 1 >= html.length || !/[A-Za-z]/.test(html[lt + 1])) {
      out += '<'
      i = lt + 1
      continue
    }
    const { tagName, lowerTag, attrs, selfClose, endPos } = scanOpeningTag(html, lt, true)
    i = endPos

    if (VOID_BLOCKED.has(lowerTag)) continue
    if (RAWTEXT_BLOCKED.has(lowerTag)) {
      const closer = new RegExp(`<\\/${lowerTag}(?=[\\s/>])[^>]*>`, 'gi')
      closer.lastIndex = i
      const closeMatch = closer.exec(html)
      i = closeMatch ? closer.lastIndex : html.length
      continue
    }
    if (CONTAINER_BLOCKED.has(lowerTag)) {
      if (!selfClose) i = consumeBalancedContainer(html, i, lowerTag)
      continue
    }
    if (lowerTag === 'meta' && attrs.some((a) => a.name.toLowerCase() === 'http-equiv' && /(?:content-security-policy|refresh)/i.test(decodeHtmlEntities(a.rawValue ?? '').replace(/[\x00-\x20\x7f]+/g, '')))) {
      continue
    }
    if (lowerTag === 'link') {
      const rel = attrs.find((a) => a.name.toLowerCase() === 'rel')?.rawValue ?? ''
      const href = attrs.find((a) => a.name.toLowerCase() === 'href')?.rawValue ?? ''
      if (/stylesheet/i.test(rel) && baseDir && href && !EXTERNAL_URL.test(href)) {
        const target = resolve(baseDir, href.split(/[?#]/)[0])
        const relPath = relative(baseDir, target)
        if (!relPath.startsWith('..') && !isAbsolute(relPath)) {
          try {
            const css = sanitizeCssText(readFileSync(target, 'utf8'))
            out += `<style>${css}</style>`
          } catch (error) {
            process.stderr.write(`[sitebrew] compare-shots: failed to read stylesheet ${href}: ${error?.message ?? error}\n`)
          }
        }
      }
      continue
    }
    const kept = []
    for (const attr of attrs) {
      const lowerName = attr.name.toLowerCase()
      if (lowerName.startsWith('on')) continue
      if (lowerName === 'srcset' && attr.rawValue !== null) {
        const cleanSrcset = sanitizeSrcset(attr.rawValue)
        if (!cleanSrcset) continue
        const q = attr.quote || '"'
        kept.push(`${attr.name}=${q}${cleanSrcset.replaceAll(q, q === '"' ? '&quot;' : '&#39;')}${q}`)
        continue
      }
      if (lowerName === 'style' && attr.rawValue !== null) {
        const cleanStyle = sanitizeCssText(decodeHtmlEntities(attr.rawValue))
        const q = attr.quote || '"'
        kept.push(`${attr.name}=${q}${cleanStyle.replaceAll(q, q === '"' ? '&quot;' : '&#39;')}${q}`)
        continue
      }
      if (URL_ATTRS.has(lowerName) && attr.rawValue !== null) {
        const normalizedVal = decodeHtmlEntities(attr.rawValue).replace(/[\x00-\x20\x7f]+/g, '')
        if (EXTERNAL_URL.test(normalizedVal) && !/^data:/i.test(normalizedVal) && !(lowerName === 'href' && lowerTag === 'a')) continue
      }
      if (attr.rawValue === null) kept.push(attr.name)
      else if (attr.quote) kept.push(`${attr.name}=${attr.quote}${attr.rawValue}${attr.quote}`)
      else kept.push(`${attr.name}=${attr.rawValue}`)
    }
    if (lowerTag === 'style') {
      const closer = /<\/style(?=[\s/>])[^>]*>/gi
      closer.lastIndex = i
      const closeMatch = closer.exec(html)
      const bodyEnd = closeMatch ? closeMatch.index : html.length
      const css = sanitizeCssText(html.slice(i, bodyEnd))
      out += `<${tagName}${kept.length ? ' ' + kept.join(' ') : ''}>${css}</style>`
      i = closeMatch ? closer.lastIndex : html.length
      continue
    }
    out += `<${tagName}${kept.length ? ' ' + kept.join(' ') : ''}${selfClose ? ' /' : ''}>`
    if (RAWTEXT_PRESERVED.has(lowerTag) && !selfClose) {
      const closer = new RegExp(`<\\/${lowerTag}(?=[\\s/>])[^>]*>`, 'gi')
      closer.lastIndex = i
      const closeMatch = closer.exec(html)
      if (!closeMatch) {
        out += html.slice(i)
        i = html.length
      } else {
        out += html.slice(i, closeMatch.index) + `</${lowerTag}>`
        i = closer.lastIndex
      }
    }
  }
  return out
}

export function sanitizeOriginalHtml(html, baseDir) {
  const clean = scanAndSanitizeHtml(String(html ?? ''), baseDir)
  const meta = `<meta http-equiv="Content-Security-Policy" content="${STRICT_CSP}">`
  return injectIntoHtmlHead(clean, meta, { fallbackPrepend: true })
}

async function capturePngBuffer(pool, file) {
  return pool.withTab({ width: WIDTH, height: HEIGHT, timeoutMs: 25000 }, async ({ call, waitForLoad }) => {
    await call('Page.enable')
    const loaded = waitForLoad(8000)
    await call('Page.navigate', { url: pathToFileURL(file).href })
    await loaded
    await call('Runtime.evaluate', {
      expression: 'Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]).then(() => new Promise(r => setTimeout(r, 100)))',
      awaitPromise: true,
    })
    const { data } = await call('Page.captureScreenshot', { format: 'png' })
    return Buffer.from(data, 'base64')
  })
}

const where = (index) => `${Math.round(index / BANDS * 100)}–${Math.round((index + 1) / BANDS * 100)}% down the page`

// pairs: [{ candidate, route, originalFile, adoptedHtml }]. Answers { candidate, route, diff, worst, hint } per pair.
export async function compareAdoption({ chromePath, pairs, browserPool }) {
  if (!pairs?.length) return []
  if (!browserPool && !chromePath) return pairs.map(({ candidate, route }) => ({ candidate, route, measured: false }))
  const temp = mkdtempSync(join(tmpdir(), 'sb-compare-'))
  const ownPool = !browserPool
  const pool = browserPool ?? createBrowserPool(chromePath)
  try {
    const out = []
    for (const [at, { candidate, route, originalFile, adoptedHtml }] of pairs.entries()) {
      try {
        const sanitizedFile = join(temp, `original-${at}.html`)
        const adoptedFile = join(temp, `adopted-${at}.html`)
        const rawOriginal = readFileSync(originalFile, 'utf8')
        writeFileSync(sanitizedFile, sanitizeOriginalHtml(rawOriginal, dirname(originalFile)))
        writeFileSync(adoptedFile, adoptedHtml)
        const [pngA, pngB] = await Promise.all([
          capturePngBuffer(pool, sanitizedFile),
          capturePngBuffer(pool, adoptedFile),
        ])
        const result = diffRgbaBands(decodePng(pngA), decodePng(pngB), BANDS)
        const worst = result.bands.map((diff, index) => ({ diff, index })).sort((a, b) => b.diff - a.diff)[0]
        const differs = result.diff > 0.12 || worst.diff > 0.35
        out.push({
          candidate, route, measured: true, diff: Math.round(result.diff * 100) / 100,
          ...(differs ? {
            worst: where(worst.index),
            hint: 'The page Sitebrew shows differs from the one you wrote, most ' + where(worst.index) +
              '. A font, a drawing, a part a script built or a section may be missing: compare the two and fix the files or the report items in adoptionReport.',
          } : {}),
        })
      } catch (error) {
        const reason = error?.message ? String(error.message).slice(0, 160) : 'compare failed'
        process.stderr.write(`[sitebrew] compareAdoption(${candidate} ${route}): ${reason}\n`)
        out.push({ candidate, route, measured: false, error: reason })
      }
    }
    return out
  } finally {
    if (ownPool) await pool.close()
    try { rmSync(temp, { recursive: true, force: true }) } catch { /* temp only */ }
  }
}
