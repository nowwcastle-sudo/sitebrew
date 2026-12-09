import { createHash } from 'node:crypto'
import { extname } from 'node:path'
import { mediaType } from '../core/media.mjs'
import { resolveCustomMedia } from '../core/preflight.mjs'
import { errorWithCode } from '../core/project.mjs'
import { readLocalInputFile } from '../core/safe-path.mjs'
import { generateBrandSvg } from './brand-svg.mjs'
import { CC0_WEBP_PACK, readCc0PackAsset } from './cc0-pack.mjs'
import { createOpenAiImageProvider, createPexelsStockProvider } from './providers.mjs'
import { rasterFormat } from '../core/reference.mjs'

const byteLimit = 10 * 1024 * 1024
const absent = (error) => ['ENOENT', 'ENOTDIR'].includes(error.code)

function readAsset(path, root) {
  try {
    return readLocalInputFile(path, { root, maxBytes: byteLimit })
  } catch (error) {
    if (!absent(error)) throw error
  }
}

function safeSvg(bytes) {
  const svg = bytes.toString('utf8').trim().replace(/^<\?xml[^?]*\?>\s*/i, '')
  if (!/^<svg(?:\s|\/?>)/i.test(svg)) return false
  const allowed = /^(?:svg|title|desc|g|path|rect|circle|ellipse|line|polygon|polyline)$/i
  for (const match of svg.matchAll(/<([^<>]*)>/g)) {
    const tag = /^\/?([a-z]+)(?=\s|\/|$)/i.exec(match[1])
    if (!tag || !allowed.test(tag[1]) || /\b(?:on[\w-]+|(?:[\w.-]+:)?href|style|xmlns:[\w.-]+)\s*=|url\s*\(/i.test(match[1])) return false
  }
  return !/[<>]/.test(svg.replace(/<[^<>]*>/g, '')) && !/&(?!(?:amp|lt|gt|apos|quot);)/.test(svg)
}

function supported(path, bytes) {
  if (!bytes?.length || bytes.length > byteLimit) return false
  switch (mediaType(path)) {
    case 'image/svg+xml': return safeSvg(bytes)
    case 'image/png': case 'image/jpeg': case 'image/webp': return 'image/' + rasterFormat(bytes) === mediaType(path)
    default: return false
  }
}

export async function routeMediaSlots({ ir, projectRoot, mediaRoot, customMediaDir,
  aiGenerator, pexelsProvider, requestImpl, lookupImpl, env = process.env }) {
  const filesToWrite = {}
  const providerWarnings = []
  const openAiKey = env.OPENAI_API_KEY?.trim()
  const pexelsKey = env.PEXELS_API_KEY?.trim()
  if (!aiGenerator && openAiKey && (env.SITEBREW_AI_IMAGES === '1' || env.WF_CODEX_IMAGES === '1')) {
    aiGenerator = createOpenAiImageProvider({ apiKey: openAiKey, requestImpl, lookupImpl })
  }
  if (!pexelsProvider && pexelsKey) {
    pexelsProvider = createPexelsStockProvider({ apiKey: pexelsKey, requestImpl, lookupImpl })
  }
  const routed = structuredClone(ir)
  const custom = customMediaDir ?? resolveCustomMedia(env).dir ?? mediaRoot
  for (const [id, slot] of Object.entries(routed.assets)) {
    if (slot.source === 'empty') continue
    if (!mediaType(slot.path)) throw errorWithCode('INVALID_INPUT', 'Use a supported media path.', { assetId: id })
    let source, path, bytes, attribution, license
    if (slot.source === 'user-file') {
      const userBytes = readAsset(slot.path, projectRoot)
      if (userBytes && !supported(slot.path, userBytes)) {
        throw errorWithCode('INVALID_INPUT', 'The user image has an unsupported or unsafe format.', { assetId: id })
      }
      if (userBytes) ({ source, path } = slot)
    }
    if (!source && custom) {
      const candidate = readAsset(slot.path, custom)
      if (supported(slot.path, candidate)) {
        source = 'custom-media'
        bytes = candidate
        path = slot.path
      }
    }
    for (const [provider, hook] of [['ai-gen', aiGenerator], ['pexels', pexelsProvider]]) {
      if (source || !hook) continue
      try {
        const result = await hook({ slot: structuredClone(slot), brand: structuredClone(ir.brand) })
        if (!result) continue
        const file = result.path
        if (!mediaType(file)) continue
        const content = result.bytes instanceof Uint8Array ? Buffer.from(result.bytes) : readAsset(file, projectRoot)
        if (supported(file, content)) {
          source = provider
          path = file
          bytes = content
          attribution = result.attribution
          license = attribution?.license
        }
      } catch (error) {
        providerWarnings.push({ assetId: id, provider, code: error.code === 'SSRF_BLOCKED' ? 'SSRF_BLOCKED' : 'MEDIA_PROVIDER_FAILED' })
      }
    }
    if (!source && slot.source === 'cc0' && slot.slotType === 'decorative') {
      const packId = Object.hasOwn(CC0_WEBP_PACK, id) ? id : ir.archetypePreset === 'clinic' ? 'cc0-clinic-care' : 'cc0-studio-calm'
      source = 'cc0'
      ;({ path, bytes, license } = readCc0PackAsset(packId))
    }
    if (!source) {
      source = 'brand-svg'
      path = slot.path
      const existing = slot.source === source && mediaType(path) === 'image/svg+xml' ? readAsset(path, projectRoot) : undefined
      if (!supported(path, existing)) {
        bytes = Buffer.from(generateBrandSvg({
          motif: slot.motif, label: slot.alt, brand: ir.brand,
        }))
        if (slot.source !== source || mediaType(path) !== 'image/svg+xml' || existing) path = 'artwork.svg'
      }
    }
    // Preserve existing SVG URLs without creating or overwriting the caller's media path.
    const preservePath = bytes && source === 'brand-svg' && path === slot.path
    let fallbackPath
    if (bytes) {
      const hash = createHash('sha256').update(bytes).digest('hex')
      const managedPath = 'sitebrew-media/' + hash + extname(path).toLowerCase()
      filesToWrite[managedPath] = bytes
      if (preservePath) fallbackPath = managedPath
      else path = managedPath
    }
    const { attribution: previousAttribution, license: previousLicense, fallbackPath: previousFallback, ...input } = slot
    routed.assets[id] = {
      ...input, id, source, path, alt: slot.alt?.trim() || ir.brand.name, mimeType: mediaType(path),
      previewOnly: slot.slotType === 'real-required' ? source !== 'user-file' : false,
      ...(source === 'custom-media' && bytes ? { projectCopy: true } : {}),
      ...(fallbackPath ? { fallbackPath } : {}),
      ...(attribution ? { attribution } : {}),
      ...(license ? { license } : {}),
    }
  }
  return { ir: routed, filesToWrite, providerWarnings }
}
