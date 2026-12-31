// Fonts a site names are fetched once, on the owner's computer at compile time, and written into the site folder, so a visitor's
// browser never contacts Google Fonts or a CDN. Only what the pages need is kept: the slices (unicode-range) that hold a letter
// the site uses, and the weights the stylesheet asks for. A family that cannot be fetched keeps its CDN link and is reported;
// nothing is dropped silently.
import { createHash } from 'node:crypto'
import { lookup as dnsLookup } from 'node:dns/promises'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { isBlockedIp } from '../core/reference.mjs'
import { OFL_1_1 } from './ofl.mjs'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
export const SHEET_HOSTS = new Set(['fonts.googleapis.com', 'cdn.jsdelivr.net'])
export const FILE_HOSTS = new Set(['fonts.gstatic.com', 'cdn.jsdelivr.net'])
export const FONT_LIMITS = Object.freeze({
  sheet: 2_000_000, file: 700_000,
  // A font that is one file with no slices cannot be cut down to the page's letters without a font tool.
  whole: 250_000,
  site: 6_000_000, timeoutMs: 15_000,
})
export const FONT_DIR = 'public/fonts'
export const FONT_CSS = FONT_DIR + '/sitebrew-fonts.css'

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const hash = (text) => createHash('sha256').update(text).digest('hex')

function hostOk(url, hosts) {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '')
    if (!hosts.has(parsed.hostname) && !hosts.has(hostname)) return false
    if (isIP(hostname) !== 0 && isBlockedIp(hostname)) return false
    return true
  } catch { return false }
}

async function assertAllowedFontUrl(rawUrl, allowedHosts, fetchImpl) {
  let parsed
  try { parsed = new URL(rawUrl) } catch {
    throw Object.assign(new Error('not allowed'), { why: 'not-allowed' })
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw Object.assign(new Error('not allowed'), { why: 'not-allowed' })
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '')
  if (!allowedHosts.has(parsed.hostname) && !allowedHosts.has(hostname)) {
    throw Object.assign(new Error('not allowed'), { why: 'not-allowed' })
  }
  if (isIP(hostname) !== 0) {
    if (isBlockedIp(hostname)) throw Object.assign(new Error('not allowed'), { why: 'not-allowed' })
    return parsed.href
  }
  if (fetchImpl === globalThis.fetch) {
    let addresses
    try {
      addresses = await dnsLookup(hostname, { all: true })
    } catch {
      throw Object.assign(new Error('not allowed'), { why: 'not-allowed' })
    }
    if (!Array.isArray(addresses) || !addresses.length || addresses.some((addr) => isBlockedIp(addr?.address))) {
      throw Object.assign(new Error('not allowed'), { why: 'not-allowed' })
    }
  }
  return parsed.href
}

function rangesOf(text) {
  return text.split(',').map((part) => part.trim().replace(/^U\+/i, '')).filter(Boolean).map((part) => {
    if (part.includes('?')) return [parseInt(part.replaceAll('?', '0'), 16), parseInt(part.replaceAll('?', 'F'), 16)]
    const [from, to = from] = part.split('-')
    return [parseInt(from, 16), parseInt(to, 16)]
  }).filter(([from, to]) => Number.isFinite(from) && Number.isFinite(to))
}

export function parseFontFaces(css, sheetUrl) {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/gi)].map(([, body]) => {
    const declarations = Object.fromEntries(body.split(';').map((part) => {
      const at = part.indexOf(':')
      return at < 1 ? null : [part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim()]
    }).filter(Boolean))
    const srcText = declarations.src ?? ''
    const candidates = [...srcText.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)(?:(?:\s|\/\*[\s\S]*?\*\/)*format\(\s*["']?([\w-]+)["']?\s*\))?/gi)]
      .map(([, rawUrl, format]) => ({ rawUrl, format: format ?? null }))
    if (!candidates.length || !declarations['font-family']) return null
    const preferred = candidates.find(({ rawUrl, format }) =>
      (format && /^woff2(?:-|$)/i.test(format)) || /\.woff2(?:[?#]|$)/i.test(rawUrl)
    ) ?? candidates[0]
    let url
    try { url = new URL(preferred.rawUrl, sheetUrl).href } catch { return null }
    const weight = (declarations['font-weight'] ?? '400').split(/\s+/).map(Number)
    return {
      family: declarations['font-family'].replace(/^["']|["']$/g, ''), style: declarations['font-style'] ?? 'normal',
      weights: weight.every(Number.isFinite) ? weight : [400], variable: weight.length > 1, url,
      format: preferred.format ?? 'woff2',
      range: declarations['unicode-range'] ? rangesOf(declarations['unicode-range']) : null,
    }
  }).filter(Boolean)
}

const hits = (ranges, points) => points.some((point) => ranges.some(([from, to]) => point >= from && point <= to))

// Which static weight the browser would use for a requested weight, given the weights that are there (CSS font matching).
function matchWeight(wanted, available) {
  if (available.includes(wanted)) return wanted
  const lighter = available.filter((weight) => weight < wanted).sort((a, b) => b - a)
  const heavier = available.filter((weight) => weight > wanted).sort((a, b) => a - b)
  if (wanted === 400) return available.includes(500) ? 500 : lighter[0] ?? heavier[0]
  if (wanted === 500) return available.includes(400) ? 400 : lighter[0] ?? heavier[0]
  return wanted > 500 ? heavier[0] ?? lighter[0] : lighter[0] ?? heavier[0]
}

const NAMED = { thin: 100, extralight: 200, light: 300, normal: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900 }
// The weights a stylesheet (and inline styles) ask for, or null when it cannot be told (a variable, bolder, lighter): then all stay.
export function usedWeights(text) {
  const weights = new Set([400, 700])
  for (const [, value] of text.matchAll(/font-weight\s*:\s*([^;}"']+)/gi)) {
    const word = value.trim().toLowerCase().replace(/\s*!important$/, '')
    if (/^\d{3}$/.test(word)) weights.add(Number(word))
    else if (word === 'bold') weights.add(700)
    else if (word === 'normal') weights.add(400)
    else return null
  }
  for (const [, value] of text.matchAll(/(?<![-\w])font\s*:\s*([^;}"']+)/gi)) {
    const lead = /^(?:(?:italic|oblique|small-caps|normal)\s+)*(\d{3}|bold|normal|bolder|lighter)\s/i.exec(value.trim())?.[1]?.toLowerCase()
    if (lead === 'bolder' || lead === 'lighter') return null
    if (lead) weights.add(/^\d/.test(lead) ? Number(lead) : lead === 'bold' ? 700 : 400)
  }
  if (/font-weight\s*:\s*var\(/i.test(text) || /\bwght["']?\s*[,:]?\s*var\(/i.test(text)) return null
  for (const [, name] of text.matchAll(/\bfont-(thin|extralight|light|medium|semibold|extrabold|black)\b/g)) weights.add(NAMED[name])
  return weights
}

async function fetchBytes(fetchImpl, url, limit, allowedHosts, maxRedirects = 5) {
  const signal = AbortSignal.timeout(FONT_LIMITS.timeoutMs)
  let currentUrl = await assertAllowedFontUrl(url, allowedHosts, fetchImpl)
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetchImpl(currentUrl, { headers: { 'user-agent': UA, accept: '*/*' }, redirect: 'manual', signal })
    if (response.status >= 300 && response.status < 400) {
      if (response.body?.cancel) await response.body.cancel().catch((err) => {
        if (process.env.SITEBREW_DEBUG === '1') process.stderr.write(`[sitebrew] font-host redirect body cancel: ${err?.message ?? err}\n`)
      })
      const location = response.headers?.get('location')
      if (!location) throw Object.assign(new Error('HTTP ' + response.status), { why: 'http-' + response.status })
      let nextUrl
      try { nextUrl = new URL(location, currentUrl).href } catch {
        throw Object.assign(new Error('not allowed'), { why: 'not-allowed' })
      }
      currentUrl = await assertAllowedFontUrl(nextUrl, allowedHosts, fetchImpl)
      if (hop === maxRedirects) throw Object.assign(new Error('too many redirects'), { why: 'too-many-redirects' })
      continue
    }
    if (!response.ok) throw Object.assign(new Error('HTTP ' + response.status), { why: 'http-' + response.status })
    if (response.url) await assertAllowedFontUrl(response.url, allowedHosts, fetchImpl)
    const rawLen = response.headers?.get('content-length')
    const contentLength = rawLen !== null && rawLen !== undefined && rawLen !== '' ? Number(rawLen) : NaN
    if (Number.isFinite(contentLength) && contentLength > limit) {
      if (response.body?.cancel) await response.body.cancel().catch((err) => {
        if (process.env.SITEBREW_DEBUG === '1') process.stderr.write(`[sitebrew] font-host content-length cancel: ${err?.message ?? err}\n`)
      })
      throw Object.assign(new Error('too large'), { why: 'too-large' })
    }
    const reader = response.body?.getReader?.()
    if (reader) {
      const chunks = []
      let totalBytes = 0
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          const chunk = Buffer.from(value)
          totalBytes += chunk.length
          if (totalBytes > limit) {
            await reader.cancel().catch((err) => {
              if (process.env.SITEBREW_DEBUG === '1') process.stderr.write(`[sitebrew] font-host reader cancel: ${err?.message ?? err}\n`)
            })
            throw Object.assign(new Error('too large'), { why: 'too-large' })
          }
          chunks.push(chunk)
        }
      } finally {
        reader.releaseLock?.()
      }
      return Buffer.concat(chunks, totalBytes)
    }
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length > limit) throw Object.assign(new Error('too large'), { why: 'too-large' })
    return bytes
  }
  throw Object.assign(new Error('too many redirects'), { why: 'too-many-redirects' })
}

const whyOf = (error) => error?.why ?? (error?.name === 'TimeoutError' ? 'timeout' : error?.name === 'AbortError' ? 'timeout' : 'network')

function cached(cacheDir, key) {
  const file = cacheDir && join(cacheDir, hash(key))
  return file && existsSync(file) ? readFileSync(file) : null
}
function keep(cacheDir, key, bytes) {
  if (!cacheDir) return
  try { mkdirSync(cacheDir, { recursive: true }); writeFileSync(join(cacheDir, hash(key)), bytes) } catch { /* a cache that cannot be written only costs a download */ }
}

async function load(fetchImpl, cacheDir, url, limit, allowedHosts) {
  try {
    const bytes = await fetchBytes(fetchImpl, url, limit, allowedHosts)
    keep(cacheDir, url, bytes)
    return bytes
  } catch (error) {
    if (error?.why === 'not-allowed') throw error
    const old = cached(cacheDir, url)
    if (old) return old
    throw error
  }
}

// The copyright notice and licence text sit in the font's own name table (name ids 0, 13, 14). The WOFF2 container keeps that table
// untransformed inside one Brotli stream, so it can be read without a font library. Returns null when the file is not what it
// should be; the caller then says so instead of guessing a notice.
const KNOWN_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC',
  'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL',
  'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd',
  'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill']
export function readFontNotices(woff) {
  try {
    const numTables = woff.readUInt16BE(12), compressed = woff.readUInt32BE(20)
    let at = 48
    const base128 = () => { let value = 0; for (let i = 0; i < 5; i++) { const byte = woff[at++]; value = value * 128 + (byte & 0x7f); if (!(byte & 0x80)) return value } throw new Error('bad') }
    const tables = []
    for (let i = 0; i < numTables; i++) {
      const flags = woff[at++]
      const index = flags & 0x3f, version = flags >> 6
      const tag = index === 63 ? (at += 4, woff.toString('latin1', at - 4, at)) : KNOWN_TAGS[index]
      const length = base128()
      const transformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0
      tables.push({ tag, size: transformed ? base128() : length })
    }
    const data = brotliDecompressSync(woff.subarray(at, at + compressed))
    let offset = 0
    for (const { tag, size } of tables) {
      if (tag === 'name') return nameStrings(data.subarray(offset, offset + size))
      offset += size
    }
  } catch { /* fall through */ }
  return null
}
function nameStrings(table) {
  const count = table.readUInt16BE(2), strings = table.readUInt16BE(4)
  const found = {}
  for (let i = 0; i < count; i++) {
    const record = 6 + i * 12
    const [platform, , language, id, length, offset] = [0, 2, 4, 6, 8, 10].map((step) => table.readUInt16BE(record + step))
    if (![0, 13, 14].includes(id) || platform !== 3 || (language & 0xff) !== 9 || found[id]) continue
    found[id] = Buffer.from(table.subarray(strings + offset, strings + offset + length)).swap16().toString('utf16le').trim()
  }
  return found[0] ? { copyright: found[0], license: found[13] ?? null, licenseUrl: found[14] ?? null } : null
}

const hostOfLink = (link) => { try { return new URL(link).hostname } catch { return link } }

/**
 * @param links   stylesheet addresses from the font catalog
 * @param text    every string that ships with the site (decides which slices are kept)
 * @param weights weights the stylesheet uses, or null to keep every weight
 * @returns { files, css, hostedLinks, hosted, fellBack, bytes, notice }
 */
export async function hostFonts({ links, text, weights = null, cacheDir, fetchImpl = globalThis.fetch }) {
  const points = [...new Set([...text].map((char) => char.codePointAt(0)))]
  const files = {}
  const sheets = []
  const hostedLinks = []
  const hosted = []
  const fellBack = []
  const notices = new Map()
  let bytes = 0
  const fail = (link, why, family) => fellBack.push({ link, family: family ?? null, host: hostOfLink(link), why })
  for (const link of links) {
    if (!hostOk(link, SHEET_HOSTS)) { fail(link, 'not-allowed'); continue }
    let faces
    try {
      faces = parseFontFaces((await load(fetchImpl, cacheDir, link, FONT_LIMITS.sheet, SHEET_HOSTS)).toString('utf8'), link)
    } catch (error) { fail(link, whyOf(error)); continue }
    if (!faces.length) { fail(link, 'no-font-faces'); continue }
    const family = faces[0].family
    // The slices that hold a letter of the site, then the weights the browser would pick for the weights used.
    let chosen = faces.filter(({ range }) => !range || hits(range, points))
    if (weights) {
      const statics = [...new Set(faces.filter(({ variable }) => !variable).flatMap(({ weights: list }) => list))]
      const picked = new Set([...weights].map((wanted) => matchWeight(wanted, statics)).filter(Boolean))
      chosen = chosen.filter(({ variable, weights: [weight] }) => variable || picked.has(weight))
    }
    if (!chosen.length) { hostedLinks.push(link); hosted.push({ family, files: 0, bytes: 0 }); continue }
    const downloaded = []
    let failure
    for (const face of chosen) {
      if (!hostOk(face.url, FILE_HOSTS)) { failure = 'not-allowed'; break }
      try {
        const data = await load(fetchImpl, cacheDir, face.url, FONT_LIMITS.file, FILE_HOSTS)
        if (data.subarray(0, 4).toString('latin1') !== 'wOF2') { failure = 'not-woff2'; break }
        if (!face.range && data.length > FONT_LIMITS.whole) { failure = 'one-file-too-large'; break }
        downloaded.push({ face, data })
      } catch (error) { failure = whyOf(error); break }
    }
    const size = downloaded.reduce((sum, { data }) => sum + data.length, 0)
    if (!failure && bytes + size > FONT_LIMITS.site) failure = 'site-budget'
    if (failure) { fail(link, failure, family); continue }
    notices.set(family, readFontNotices(downloaded[0].data))
    for (const { face, data } of downloaded) {
      const name = slug(face.family) + '-' + hash(face.url).slice(0, 10) + '.woff2'
      files[FONT_DIR + '/' + name] = data
      sheets.push('@font-face{font-family:' + JSON.stringify(face.family) + ';font-style:' + face.style + ';font-weight:' + face.weights.join(' ') +
        ';font-display:swap;src:url(' + name + ') format(' + JSON.stringify(face.format) + ')' +
        (face.range ? ';unicode-range:' + face.range.map(([from, to]) => 'U+' + from.toString(16).toUpperCase() + (to > from ? '-' + to.toString(16).toUpperCase() : '')).join(',') : '') + '}')
    }
    bytes += size
    hostedLinks.push(link)
    hosted.push({ family, files: downloaded.length, bytes: size })
  }
  const css = sheets.length ? sheets.join('\n') + '\n' : ''
  if (css) {
    files[FONT_CSS] = css
    files[FONT_DIR + '/FONTS.txt'] = fontsTxt({ hosted, hostedLinks, notices })
  }
  return { files, css, hostedLinks, hosted, fellBack, bytes, notice: fontNotice({ hosted, fellBack, bytes }) }
}

// Travels with the font files: who owns each family, under which licence, and the licence text itself (OFL 1.1 asks for both).
function fontsTxt({ hosted, hostedLinks, notices }) {
  const families = hosted.filter(({ files }) => files).map(({ family }) => family)
  return ['Fonts in this folder', '====================', '',
    'These files are copies of the font files that the font servers below deliver, with nothing changed in them. Sitebrew kept the',
    'slices (unicode-range) and weights this site uses. Every family is licensed under the SIL Open Font License 1.1, whose full text',
    'follows the notices. The licence lets the files be used and redistributed with a website; it forbids selling them by themselves.', '',
    'Copyright notices (read from each font file):', '',
    ...families.map((family) => {
      const notice = notices.get(family)
      return '* ' + family + '\n  ' + (notice ? notice.copyright.replace(/\s*\n\s*/g, ' ') + (notice.licenseUrl ? '\n  Licence: ' + notice.licenseUrl : '')
        : 'Copyright notice: see the name table inside the font files of this family (could not be read at compile time).')
    }), '', 'Sources:', ...hostedLinks.map((link) => '* ' + link), '', '', OFL_1_1].join('\n')
}

const WHY = {
  timeout: 'the font server did not answer in time', network: 'there was no connection to the font server', 'too-large': 'a file was larger than allowed',
  'not-allowed': 'the address is not one Sitebrew fetches from', 'too-many-redirects': 'the font server redirected too many times', 'not-woff2': 'the server sent something that is not a font file',
  'no-font-faces': 'the stylesheet listed no font', 'one-file-too-large': 'the font is one large file that cannot be cut down to this site\'s letters',
  'site-budget': 'the site already holds the most font data it may hold',
}
const why = (code) => WHY[code] ?? (code.startsWith('http-') ? 'the font server answered ' + code.slice(5) : code)

export function fontNotice({ hosted, fellBack, bytes }) {
  const lines = []
  if (hosted.length) lines.push('Fonts served from the site itself: ' + hosted.map(({ family }) => family).join(', ') + ' (' + Math.round(bytes / 1024) + ' KB in public/fonts).')
  for (const { family, host, why: code } of fellBack) {
    lines.push((family ?? host) + ' was not copied into the site: ' + why(code) + '. The site still loads it from ' + host +
      ', so a visitor\'s browser contacts that host. Compile again with a connection to host it.')
  }
  return lines
}
