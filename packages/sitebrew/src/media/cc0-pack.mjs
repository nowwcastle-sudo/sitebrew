import { readFileSync } from 'node:fs'
import { rasterFormat } from '../core/reference.mjs'
import { generateBrandSvg } from './brand-svg.mjs'

// Original geometric artwork dedicated to the public domain (CC0 1.0).
export const CC0_PACK = Object.freeze({
  'cc0-studio-calm': generateBrandSvg({ motif: 'brand-wave', brand: { colors: { primary: '#38576b', secondary: '#dde8e9' } } }),
  'cc0-clinic-care': generateBrandSvg({ motif: 'hero-motif', brand: { colors: { primary: '#388075', secondary: '#dceee7' } } }),
  'cc0-product-grid': generateBrandSvg({ motif: 'editorial-grid', brand: { colors: { primary: '#8d5640', secondary: '#efd8c9' } } }),
})

export const CC0_WEBP_PACK = Object.freeze(Object.fromEntries([
  'studio-calm', 'clinic-care', 'product-grid', 'saas-mesh', 'portfolio-paper', 'editorial-warm',
].map((name) => ['cc0-' + name, 'cc0-pack/cc0-' + name + '.webp'])))

export function readCc0PackAsset(id) {
  if (!Object.hasOwn(CC0_WEBP_PACK, id)) throw new Error('Unknown CC0 artwork.')
  const path = CC0_WEBP_PACK[id]
  const bytes = readFileSync(new URL('../../assets/' + path, import.meta.url))
  if (rasterFormat(bytes) !== 'webp') throw new Error('Invalid bundled WebP artwork.')
  return { path, bytes, mimeType: 'image/webp', license: 'CC0-1.0' }
}
