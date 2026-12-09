import { errorWithCode } from '../core/project.mjs'
import { fetchPinnedBytes, rasterFormat } from '../core/reference.mjs'

const maxBytes = 10 * 1024 * 1024
const failure = (code, message) => () => errorWithCode(code, message)
const errors = {
  failed: failure('MEDIA_PROVIDER_FAILED', 'The image provider did not return a successful response.'),
  timeout: failure('MEDIA_PROVIDER_TIMEOUT', 'The image provider timed out.'),
  tooLarge: failure('MEDIA_PROVIDER_TOO_LARGE', 'The image provider response exceeds the byte limit.'),
}
const invalid = failure('MEDIA_PROVIDER_INVALID_IMAGE', 'The image provider returned an invalid image.')
const nameOf = (slot) => (slot.id ?? slot.alt ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '').slice(0, 80) || 'image'
const describe = (slot, brand) => slot.query || slot.alt || brand.name

function imageFetch({ requestImpl, lookupImpl, timeoutMs = 15000 }) {
  return async (url, hostAllowed, headers, body) => {
    const { bytes } = await fetchPinnedBytes(url, {
      allowHost: (target, host) => target.protocol === 'https:' && !target.port && hostAllowed(host),
      request: requestImpl, lookup: lookupImpl, headers, body, errors, maxBytes,
      timeoutMs: Number.isSafeInteger(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, 15000) : 15000,
    })
    return bytes
  }
}

function parseResponse(bytes) {
  try { return JSON.parse(bytes.toString('utf8')) } catch { throw errors.failed() }
}

function imageResult(prefix, slot, bytes) {
  const format = rasterFormat(bytes)
  if (!format || bytes.length > maxBytes) throw invalid()
  return { path: prefix + nameOf(slot) + '.' + (format === 'jpeg' ? 'jpg' : format),
    bytes, mimeType: 'image/' + format }
}

export function createOpenAiImageProvider({ apiKey, model = 'gpt-image-1', size = '1024x1024', ...options }) {
  const download = imageFetch(options)
  return async ({ slot, brand }) => {
    const body = JSON.stringify({ model, size, prompt: describe(slot, brand), n: 1 })
    const response = await download('https://api.openai.com/v1/images/generations', (host) => host === 'api.openai.com',
      { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, body)
    const image = parseResponse(response)?.data?.[0]
    let bytes
    if (typeof image?.b64_json === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(image.b64_json)) {
      bytes = Buffer.from(image.b64_json, 'base64')
    } else if (typeof image?.url === 'string') {
      bytes = await download(image.url, (host) => /^[a-z0-9]+\.blob\.core\.windows\.net$/.test(host))
    } else throw invalid()
    return { ...imageResult('ai-', slot, bytes), source: 'ai-gen', provider: 'openai' }
  }
}

const decodeImage = (data) => typeof data === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(data)
  ? Buffer.from(data, 'base64') : null

export function createGeminiImageProvider({ apiKey, model = 'gemini-3.1-flash-image', ...options }) {
  const download = imageFetch(options)
  return async ({ slot, brand }) => {
    const body = JSON.stringify({
      contents: [{ parts: [{ text: describe(slot, brand) }] }],
      generationConfig: { responseModalities: ['IMAGE'] },
    })
    const response = await download('https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) + ':generateContent', (host) => host === 'generativelanguage.googleapis.com',
    { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, body)
    for (const candidate of parseResponse(response)?.candidates ?? []) {
      for (const part of candidate.content?.parts ?? []) {
        const bytes = decodeImage(part.inlineData?.data)
        if (bytes) return { ...imageResult('ai-', slot, bytes), source: 'ai-gen', provider: 'gemini' }
      }
    }
    throw invalid()
  }
}

export function createXaiImageProvider({ apiKey, model = 'grok-imagine-image', ...options }) {
  const download = imageFetch(options)
  return async ({ slot, brand }) => {
    const body = JSON.stringify({ model, prompt: describe(slot, brand), n: 1, response_format: 'b64_json' })
    const response = await download('https://api.x.ai/v1/images/generations', (host) => host === 'api.x.ai',
      { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, body)
    const image = parseResponse(response)?.data?.[0]
    const bytes = decodeImage(image?.b64_json) ??
      (typeof image?.url === 'string' ? await download(image.url, (host) => host === 'imgen.x.ai') : null)
    if (!bytes) throw invalid()
    return { ...imageResult('ai-', slot, bytes), source: 'ai-gen', provider: 'xai' }
  }
}

export const allowsStock = (slot) => slot.slotType !== 'real-required' && !/^product/i.test(slot.id ?? '')

export function createPexelsStockProvider({ apiKey, ...options }) {
  const download = imageFetch(options)
  const safeMetadata = (value) => typeof value === 'string' && apiKey && !value.includes(apiKey) ? value : ''
  return async ({ slot, brand }) => {
    if (!allowsStock(slot)) return null
    const query = new URLSearchParams({ query: describe(slot, brand), per_page: '1' })
    const response = await download('https://api.pexels.com/v1/search?' + query, (host) => host === 'api.pexels.com',
      { Authorization: apiKey })
    const item = parseResponse(response)?.photos?.[0]
    if (!item) return null
    const photo = item.src?.large ?? item.src?.original
    if (typeof photo !== 'string') throw invalid()
    const bytes = await download(photo, (host) => host === 'images.pexels.com')
    return { ...imageResult('pexels-', slot, bytes), source: 'pexels', attribution: {
      provider: 'pexels', photographer: safeMetadata(item.photographer), photoUrl: safeMetadata(item.url),
      license: 'Pexels License', licenseUrl: 'https://www.pexels.com/license/',
    } }
  }
}
