// "Did the guard step keep the design?" Captures the statically-isolated original page and the adopted page via the shared
// Chrome CDP pool, then compares pixels in pure Node (zero extra Chrome processes).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createBrowserPool } from './browser-pool.mjs'
import { decodePng, diffRgbaBands } from './png.mjs'

const WIDTH = 1440
const HEIGHT = 3600
const BANDS = 12
const STRICT_CSP = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"
const EXTERNAL_URL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i
const BLOCKED_CONTAINERS = ['iframe', 'object', 'embed', 'base', 'frame', 'frameset', 'applet']

function stripTagHandlersAndExternalUrls(html, baseDir) {
  let out = ''
  let i = 0
  while (i < html.length) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4)
      const close = end < 0 ? html.length : end + 3
      out += html.slice(i, close)
      i = close
      continue
    }
    const lt = html.indexOf('<', i)
    if (lt < 0) { out += html.slice(i); break }
    out += html.slice(i, lt)
    if (lt + 1 >= html.length || !/[A-Za-z]/.test(html[lt + 1])) {
      out += '<'
      i = lt + 1
      continue
    }
    // Scan opening tag respecting quoted attribute values
    let pos = lt + 1
    while (pos < html.length && /[\w-]/.test(html[pos])) pos++
    const tagName = html.slice(lt + 1, pos)
    const lowerTag = tagName.toLowerCase()
    const attrs = []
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
      attrs.push({ name: attrName, rawValue, quote })
    }
    if (html[pos] === '>') pos++
    i = pos

    if (lowerTag === 'meta' && attrs.some((a) => a.name.toLowerCase() === 'http-equiv' && /content-security-policy/i.test(a.rawValue ?? ''))) {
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
            const css = readFileSync(target, 'utf8')
              .replace(/@import[^;]*;/gi, '')
              .replace(/url\(\s*["']?(?:https?:|\/\/)[^)]*\)/gi, 'none')
              .replace(/<\/style/gi, '')
            out += `<style>${css}</style>`
          } catch { /* unreadable local stylesheet */ }
        }
      }
      continue
    }
    const kept = []
    for (const attr of attrs) {
      const lowerName = attr.name.toLowerCase()
      if (lowerName.startsWith('on')) continue
      if ((lowerName === 'src' || lowerName === 'href' || lowerName === 'poster' || lowerName === 'xlink:href') &&
          attr.rawValue !== null && EXTERNAL_URL.test(attr.rawValue.trim()) && !/^data:/i.test(attr.rawValue.trim())) {
        if (lowerTag !== 'a') continue
      }
      if (attr.rawValue === null) kept.push(attr.name)
      else if (attr.quote) kept.push(`${attr.name}=${attr.quote}${attr.rawValue}${attr.quote}`)
      else kept.push(`${attr.name}=${attr.rawValue}`)
    }
    out += `<${tagName}${kept.length ? ' ' + kept.join(' ') : ''}${selfClose ? ' /' : ''}>`
  }
  return out
}

export function sanitizeOriginalHtml(html, baseDir) {
  let clean = String(html)
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*>/gi, '')
  for (const tag of BLOCKED_CONTAINERS) {
    clean = clean
      .replace(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), '')
      .replace(new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi'), '')
  }
  clean = clean.replace(/<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi, (_, attrs, css) =>
    `<style${attrs}>${css.replace(/@import[^;]*;/gi, '').replace(/url\(\s*["']?(?:https?:|\/\/)[^)]*\)/gi, 'none')}</style>`)
  clean = stripTagHandlersAndExternalUrls(clean, baseDir)
  const meta = `<meta http-equiv="Content-Security-Policy" content="${STRICT_CSP}">`
  return /<head\b[^>]*>/i.test(clean)
    ? clean.replace(/<head\b[^>]*>/i, (head) => head + meta)
    : meta + clean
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
      } catch {
        out.push({ candidate, route, measured: false })
      }
    }
    return out
  } finally {
    if (ownPool) await pool.close()
    try { rmSync(temp, { recursive: true, force: true }) } catch { /* temp only */ }
  }
}
