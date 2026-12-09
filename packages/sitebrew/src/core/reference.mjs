import { lookup as dnsLookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import { readLocalInputFile } from './safe-path.mjs'
import { errorWithCode } from './project.mjs'

const ipv4Ranges = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]
const ipv4Number = (ip) => ip.split('.').reduce((sum, octet) => sum * 256 + Number(octet), 0)
const blockedV4 = (number) => ipv4Ranges.some(([base, prefix]) => {
  const size = 2 ** (32 - prefix)
  return Math.floor(number / size) === Math.floor(ipv4Number(base) / size)
})

export function isBlockedIp(ip) {
  if (typeof ip !== 'string' || ip.includes('%')) return true
  if (isIP(ip) === 4) return blockedV4(ipv4Number(ip))
  if (isIP(ip) !== 6) return true
  const canonical = new URL('http://[' + ip + ']/').hostname.slice(1, -1)
  const mapped = /^::ffff:([a-f\d]+):([a-f\d]+)$/.exec(canonical)
  if (mapped) return blockedV4(parseInt(mapped[1], 16) * 65536 + parseInt(mapped[2], 16))
  // Only global unicast, excluding special-purpose prefixes within that allocation.
  const [first, second] = canonical.split(':').map((part) => parseInt(part, 16))
  return (first & 0xe000) !== 0x2000 || first === 0x2002 ||
    (first === 0x2001 && (second < 0x200 || second === 0xdb8 || Number.isNaN(second))) ||
    (first === 0x3fff && (second < 0x1000 || Number.isNaN(second)))
}

const invalid = (message) => errorWithCode('INVALID_INPUT', message)
const blocked = () => errorWithCode('SSRF_BLOCKED', 'The reference host has an unsafe address or credentials.')
const timeout = () => errorWithCode('REFERENCE_TIMEOUT', 'The reference request timed out.')
const tooLarge = () => errorWithCode('REFERENCE_TOO_LARGE', 'The reference response exceeds the byte limit.')

function parseUrl(input, base) {
  if (typeof input !== 'string' || /[\\\x00-\x1f\x7f]/.test(input)) throw invalid('Use a valid reference URL.')
  let url
  try { url = new URL(input, base) } catch { throw invalid('Use a valid reference URL.') }
  if (!['http:', 'https:'].includes(url.protocol)) throw invalid('Use an HTTP or HTTPS reference.')
  if (url.username || url.password || /^(?:https?:)?\/\/[^/?#]*@/i.test(input.trim())) throw blocked()
  url.hash = ''
  return url
}

function fetchHop(url, hostname, pinned, { request, maxBytes, signal, headers, body, acceptType, allowRedirects, errors }) {
  return new Promise((resolve, reject) => {
    const send = request ?? (url.protocol === 'https:' ? httpsRequest : httpRequest)
    const onResponse = (res) => {
      res.on('error', () => reject(errors.failed()))
      const status = res.statusCode
      if (allowRedirects && status >= 300 && status < 400 && res.headers.location) {
        resolve({ redirect: res.headers.location })
        res.destroy()
        return
      }
      const contentType = res.headers['content-type']
      if (!(status >= 200 && status < 300) || (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity') ||
          (contentType && acceptType && !acceptType.test(contentType))) {
        reject(errors.failed())
        res.destroy()
        return
      }
      const chunks = []
      let size = 0
      res.on('data', (chunk) => {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += bytes.length
        if (size > maxBytes) {
          reject(errors.tooLarge())
          res.destroy()
        } else chunks.push(bytes)
      })
      res.once('end', () => resolve({ bytes: Buffer.concat(chunks) }))
      res.once('close', () => reject(errors.failed()))
      if (Number(res.headers['content-length']) > maxBytes) {
        reject(errors.tooLarge())
        res.destroy()
      }
    }
    try {
      const req = send({
        protocol: url.protocol, hostname, port: url.port || undefined, path: url.pathname + url.search,
        method: body === undefined ? 'GET' : 'POST',
        headers: { ...headers, Host: url.host, 'Accept-Encoding': 'identity' }, agent: false, signal,
        ...(url.protocol === 'https:' ? { rejectUnauthorized: true } : {}),
        ...(url.protocol === 'https:' && !isIP(hostname) ? { servername: hostname } : {}),
        lookup: (_host, options, callback) => options?.all
          ? callback(null, [pinned]) : callback(null, pinned.address, pinned.family),
      }, onResponse)
      req.on('error', () => reject(errors.failed()))
      signal.addEventListener('abort', () => req.destroy(signal.reason), { once: true })
      req.end(body)
    } catch {
      reject(errors.failed())
    }
  })
}

const cssColor = /#[\da-f]{3,8}\b|\b(?:oklch|rgba?)\([\d.e%, /+-]+\)/gi
const validColor = /^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|(?:oklch|rgba?)\([\d.e%, /+-]+\))$/i
const unique = (values, max) => [...new Set(values)].slice(0, max)

function attribute(tag, name) {
  const match = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag)
  return match?.slice(1).find((item) => item !== undefined)
}

function styling(text, themeColor) {
  const colors = unique([themeColor, ...(text.match(cssColor) ?? [])].filter((value) => validColor.test(value ?? ''))
    .map((value) => value.toLowerCase()), 12)
  const fonts = unique([...text.matchAll(/\bfont-family\s*:\s*([^;}<]{1,120})/gi)]
    .map((match) => match[1].split(',')[0].trim().replace(/^(['"])(.*)\1$/, '$2'))
    .filter((value) => /^[\p{L}\p{N} ._-]+$/u.test(value)), 4)
  const background = /\bbackground(?:-color)?\s*:\s*([^;}<]+)/i.exec(text)?.[1].trim()
  const hex = /^#([\da-f]{6}|[\da-f]{3})\b/i.exec(background ?? '')?.[1]
  const rgb = hex?.length === 3 ? [...hex].map((ch) => ch + ch) : hex?.match(/../g)
  const darkHex = rgb && rgb.every((channel) => parseInt(channel, 16) < 100)
  const rgbBackground = /^rgba?\(\s*([\d.]+%?)[,\s]+([\d.]+%?)[,\s]+([\d.]+%?)/i.exec(background ?? '')
  const darkRgb = rgbBackground?.slice(1).every((channel) => parseFloat(channel) < (channel.endsWith('%') ? 39 : 100))
  const lightness = /^(?:oklch)\(\s*([\d.]+)(%?)/i.exec(background ?? '')
  const dark = darkHex || darkRgb || (lightness && Number(lightness[1]) < (lightness[2] ? 42 : 0.42)) ||
    /^black\b/i.test(background ?? '') || /\bcolor-scheme\s*:\s*dark\b|\bdata-theme=["']dark["']/i.test(text)
  const radius = /\bborder-radius\s*:\s*([\d.]+)(px|rem|%)/i.exec(text)
  const px = radius ? Number(radius[1]) * (radius[2] === 'rem' ? 16 : 1) : null
  return { colors, fonts, mode: dark ? 'dark' : 'light',
    radiusHint: px === null ? null : px === 0 ? 'none' : px <= 5 ? 'sm' : px <= 10 ? 'md' : px <= 24 ? 'lg' : 'full' }
}

export async function fetchPinnedBytes(urlString, {
  lookup = dnsLookup, request, maxRedirects = 0, timeoutMs = 8000, maxBytes = 2 * 1024 * 1024,
  headers, body, acceptType, allowHost = () => true, allowLoopback = false, allowRedirects = maxRedirects > 0,
  errors = { timeout, tooLarge, failed: () => errorWithCode('REFERENCE_FETCH_FAILED', 'The reference did not return a readable success response.') },
} = {}) {
  if (![maxRedirects, timeoutMs, maxBytes].every(Number.isSafeInteger) ||
      maxRedirects < 0 || timeoutMs < 1 || timeoutMs > 2147483647 || maxBytes < 1) throw invalid('Invalid reference limits.')
  let url = parseUrl(urlString)
  const controller = new AbortController()
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = errors.timeout()
      reject(error)
      controller.abort(error)
    }, timeoutMs)
  })
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const hostname = url.hostname.replace(/^\[|\]$/g, '')
      if (!allowHost(url, hostname)) throw blocked()
      const loopback = allowLoopback && ['localhost', '127.0.0.1', '::1'].includes(hostname)
      const family = isIP(hostname)
      const addresses = family ? [{ address: hostname, family }]
        : await Promise.race([Promise.resolve().then(() => lookup(hostname, { all: true, verbatim: true }))
          .catch(() => { throw blocked() }), deadline])
      if (!Array.isArray(addresses) || !addresses.length ||
          addresses.some((item) => !item || item.family !== isIP(item.address) ||
            (loopback ? !['127.0.0.1', '::1'].includes(item.address) : isBlockedIp(item.address)))) throw blocked()
      const { bytes, redirect } = await Promise.race([
        fetchHop(url, hostname, addresses[0], { request, maxBytes, signal: controller.signal, headers, body,
          acceptType, allowRedirects, errors }), deadline,
      ])
      if (redirect !== undefined) {
        if (hop === maxRedirects) throw errorWithCode('TOO_MANY_REDIRECTS', 'The reference redirected too many times.')
        url = parseUrl(redirect, url)
        continue
      }
      return { bytes, url: url.href }
    }
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

export async function extractReferenceFromUrl(urlString, { maxRedirects = 3, ...options } = {}) {
  const { bytes, url } = await fetchPinnedBytes(urlString, { ...options, maxRedirects, allowRedirects: true,
    headers: { Accept: 'text/html' }, acceptType: /^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i })
  const safeText = bytes.toString('utf8').replace(/<!--[^]*?(?:-->|$)|<script\b[^<>]*>[^]*?(?:<\/script\s*>|$)/gi, '')
  const theme = (safeText.match(/<meta\b[^<>]*>/gi) ?? [])
    .find((tag) => attribute(tag, 'name')?.toLowerCase() === 'theme-color')
  const title = /<title\b[^>]*>([^<]*)<\/title\s*>/i.exec(safeText)?.[1] ?? ''
  return { sourceType: 'url', url, ...styling(safeText, theme && attribute(theme, 'content')),
    keywords: unique(title.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{2,32}/gu) ?? [], 12) }
}

function dimensions(buffer) {
  if (buffer.length >= 24 && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      buffer.readUInt32BE(8) === 13 && buffer.toString('ascii', 12, 16) === 'IHDR') {
    return ['png', buffer.readUInt32BE(16), buffer.readUInt32BE(20)]
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    const kind = buffer.toString('ascii', 12, 16)
    if (kind === 'VP8X' && buffer.length >= 30) return ['webp', 1 + buffer.readUIntLE(24, 3), 1 + buffer.readUIntLE(27, 3)]
    if (kind === 'VP8L' && buffer.length >= 25 && buffer[20] === 0x2f) {
      const bits = buffer.readUInt32LE(21)
      return ['webp', 1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)]
    }
    if (kind === 'VP8 ' && buffer.length >= 30 && buffer.readUIntBE(23, 3) === 0x9d012a) {
      return ['webp', buffer.readUInt16LE(26) & 0x3fff, buffer.readUInt16LE(28) & 0x3fff]
    }
    return ['webp']
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    let i = 2
    while (i + 4 <= buffer.length && buffer[i] === 0xff) {
      const marker = buffer[i + 1]
      if (marker === 0xff) { i++; continue }
      if (marker === 0xda || marker === 0xd9) break
      const length = buffer.readUInt16BE(i + 2)
      if (length < 2 || i + 2 + length > buffer.length) break
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 8) {
        return ['jpeg', buffer.readUInt16BE(i + 7), buffer.readUInt16BE(i + 5)]
      }
      i += 2 + length
    }
    return ['jpeg']
  }
  return []
}

export function rasterFormat(bytes) {
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png'
  return dimensions(bytes)[0]
}

export function extractReferenceFromImage({ imagePath, root, mediaRoot }) {
  const trusted = mediaRoot ?? root
  if (typeof trusted !== 'string' || !trusted.trim()) throw invalid('Register a trusted image root.')
  const bytes = readLocalInputFile(imagePath, { root: trusted, maxBytes: 10 * 1024 * 1024 })
  let [format, width, height] = dimensions(bytes)
  let cues = ''
  if (!format) {
    cues = bytes.toString('utf8').trim().replace(/^<\?xml[^?]*\?>\s*/i, '')
    const svg = /^<svg(?=\s|\/?>)[^>]*>/i.exec(cues)?.[0]
    if (!svg) throw invalid('Use a PNG, JPEG, WebP or SVG image.')
    format = 'svg'
    const viewBox = attribute(svg, 'viewBox')?.trim().split(/[\s,]+/).map(Number)
    const size = (key, index) => {
      const value = attribute(svg, key)
      return /^\d+(?:\.\d+)?(?:px)?$/i.test(value ?? '') ? parseFloat(value) : viewBox?.[index]
    }
    width = size('width', 2)
    height = size('height', 3)
  }
  const measured = [width, height].every((n) => Number.isFinite(n) && n > 0)
  return { sourceType: 'image', format, ...styling(cues), keywords: [],
    ...(measured ? { width, height, aspectRatio: width / height } : {}) }
}
