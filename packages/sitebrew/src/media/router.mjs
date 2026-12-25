import { createHash } from 'node:crypto'
import { extname, isAbsolute } from 'node:path'
import { ASSET_SOURCES, isRecord, nonempty } from '../core/ir.mjs'
import { mediaType } from '../core/media.mjs'
import { resolveCustomMedia } from '../core/preflight.mjs'
import { errorWithCode } from '../core/project.mjs'
import { isSafeRelativePath, readLocalInputFile } from '../core/safe-path.mjs'
import { allowsStock, createGeminiImageProvider, createOpenAiImageProvider, createPexelsStockProvider,
  createXaiImageProvider } from './providers.mjs'
import { rasterFormat } from '../core/reference.mjs'
import { stripImageMetadata } from '../core/image-metadata.mjs'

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
  const svg = bytes.toString('utf8').trim().replace(/^<\?xml\s[^?]*\?>\s*/i, '')
  if (!/^<svg(?:\s|\/?>)/i.test(svg) || !(/<\/svg\s*>$/i.test(svg) || /^<svg[^<>]*\/>$/i.test(svg))) return false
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

// Pictures are stored without location or camera data; a file that cannot be cleaned is refused.
function cleaned(bytes, assetId) {
  try {
    return stripImageMetadata(bytes)
  } catch (error) {
    if (error.code !== 'IMAGE_METADATA_UNREADABLE') throw error
    throw errorWithCode('INVALID_INPUT', error.message, assetId === undefined ? undefined : { assetId })
  }
}

const managedPath = (bytes, ext) => 'sitebrew-media/' + createHash('sha256').update(bytes).digest('hex') + ext

function mediaAsset(slot, fields) {
  const { attribution, license, fallbackPath, projectCopy, ...input } = slot
  return { ...input, ...fields,
    previewOnly: slot.slotType === 'real-required' && fields.source !== 'user-file' }
}

export function importMediaSlot(ir, projectRoot, payload) {
  const invalid = (message) => errorWithCode('INVALID_INPUT', message)
  if (!isRecord(payload) || Object.keys(payload).some((key) =>
    !['slotId', 'filePath', 'source', 'alt', 'projectRelative'].includes(key))) throw invalid('Provide media import options.')
  const { slotId, filePath, source = 'user-file', alt,
    projectRelative = typeof payload.filePath === 'string' && !isAbsolute(payload.filePath) } = payload
  if (!nonempty(slotId) || !Object.hasOwn(ir.assets, slotId) || !nonempty(filePath) ||
      !['user-file', 'agent-gen', 'stock-free'].includes(source) || (alt !== undefined && typeof alt !== 'string') ||
      typeof projectRelative !== 'boolean') throw invalid('Choose an existing media slot and a local image file.')
  if (projectRelative && !isSafeRelativePath(filePath)) throw invalid('Use a safe project-relative file path.')
  const original = readAsset(filePath, projectRelative ? projectRoot : undefined)
  if (!original) throw invalid('The image file could not be read.')
  const bytes = cleaned(original)
  const format = rasterFormat(bytes) || (safeSvg(bytes) ? 'svg' : null)
  if (!format) throw invalid('Choose a supported raster image or safe SVG.')
  const path = managedPath(bytes, '.' + (format === 'jpeg' ? 'jpg' : format))
  const slot = ir.assets[slotId]
  const asset = mediaAsset(slot, { source, path, alt: alt?.trim() ?? slot.alt, mimeType: mediaType(path) })
  const nextIR = { ...ir, assets: { ...ir.assets, [slotId]: asset } }
  delete nextIR.restoredFromRevision
  return { nextIR, filesToWrite: { [path]: bytes } }
}

export async function routeMediaSlots({ ir, projectRoot, mediaRoot, customMediaDir,
  aiGenerator, pexelsProvider, requestImpl, lookupImpl, env = process.env }) {
  const filesToWrite = {}
  const providerWarnings = []
  const configured = (name, create) => {
    const apiKey = env[name]?.trim()
    if (apiKey) return create({ apiKey, requestImpl, lookupImpl })
  }
  const providers = [
    ['ai-gen', aiGenerator ?? configured('OPENAI_API_KEY', createOpenAiImageProvider)],
    ['ai-gen', configured('GEMINI_API_KEY', createGeminiImageProvider)],
    ['ai-gen', configured('XAI_API_KEY', createXaiImageProvider)],
    ['pexels', pexelsProvider ?? configured('PEXELS_API_KEY', createPexelsStockProvider)],
  ]
  const routed = structuredClone(ir)
  const custom = customMediaDir ?? resolveCustomMedia(env).dir ?? mediaRoot
  for (const [id, slot] of Object.entries(routed.assets)) {
    if (!isRecord(slot) || !ASSET_SOURCES.includes(slot.source)) {
      throw errorWithCode('INVALID_INPUT', 'Use a supported media source.', { assetId: id })
    }
    if ((slot.path != null && !mediaType(slot.path)) ||
        (slot.source !== 'empty' && slot.path == null)) {
      throw errorWithCode('INVALID_INPUT', 'Use a supported media path.', { assetId: id })
    }
    let source, path, bytes, attribution, license
    if (slot.source === 'user-file') {
      const userBytes = readAsset(slot.path, projectRoot)
      if (userBytes && !supported(slot.path, userBytes)) {
        throw errorWithCode('INVALID_INPUT', 'The user image has an unsupported or unsafe format.', { assetId: id })
      }
      if (userBytes) ({ source, path } = slot)
    }
    if (!source && custom && slot.path != null) {
      const candidate = readAsset(slot.path, custom)
      if (supported(slot.path, candidate)) {
        source = 'custom-media'
        bytes = cleaned(candidate, id)
        path = slot.path
      }
    }
    for (const [provider, hook] of providers) {
      if (source) break
      if (!hook || (provider === 'pexels' && !allowsStock({ ...slot, id }))) continue
      try {
        const result = await hook({ slot: structuredClone(slot), brand: structuredClone(ir.brand) })
        if (!result) continue
        const file = result.path
        if (!mediaType(file)) continue
        const content = result.bytes instanceof Uint8Array ? Buffer.from(result.bytes) : readAsset(file, projectRoot)
        if (supported(file, content)) {
          const clean = cleaned(content, id)
          source = provider
          path = file
          bytes = clean
          attribution = result.attribution
          license = attribution?.license
        }
      } catch (error) {
        providerWarnings.push({ assetId: id, provider, code: error.code === 'SSRF_BLOCKED' ? 'SSRF_BLOCKED' : 'MEDIA_PROVIDER_FAILED' })
      }
    }
    if (bytes) {
      path = managedPath(bytes, extname(path).toLowerCase())
      filesToWrite[path] = bytes
    }
    routed.assets[id] = mediaAsset(slot, {
      id, source: source ?? 'empty', path: path ?? null, alt: slot.alt?.trim() || ir.brand.name,
      mimeType: mediaType(path) ?? null,
      ...(source === 'custom-media' && bytes ? { projectCopy: true } : {}),
      ...(attribution ? { attribution } : {}),
      ...(license ? { license } : {}),
    })
  }
  return { ir: routed, filesToWrite, providerWarnings }
}
