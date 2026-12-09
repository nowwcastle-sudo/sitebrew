
import { CANDIDATE_IDS, isRecord, SCHEMA_VERSION } from './ir.mjs'
import { isHeroRegion, resolveHeroTopology } from '../compiler/topologies/index.mjs'

export function migrateIR(ir) {
  if (isRecord(ir?.assets) && Object.values(ir.assets).some(isLegacyArtwork)) {
    ir = { ...ir, assets: Object.fromEntries(Object.entries(ir.assets).map(([id, asset]) => {
      if (!isLegacyArtwork(asset)) return [id, asset]
      const { fallbackPath, attribution, license, projectCopy, ...slot } = asset
      return [id, { ...slot, source: 'empty', path: null, mimeType: null, previewOnly: slot.slotType === 'real-required' }]
    })) }
  }
  if (ir?.schemaVersion !== '1.0.0') return ir
  let candidates = ir.candidates
  if (isRecord(candidates)) {
    candidates = { ...candidates }
    const home = Array.isArray(ir.pages) && ir.pages.find((page) => page?.route === '/' && !page.legal)
    for (const id of CANDIDATE_IDS) {
      const delta = candidates[id]
      if (!isRecord(delta)) continue
      const hero = Array.isArray(home?.sectionIds) && home.sectionIds.map((key) => {
        const section = ir.sections?.[key]
        const override = delta.sectionOverrides?.[key]
        return section && { ...section, ...override, props: { ...section.props, ...override?.props } }
      }).find((section) => section && !section.hidden && isHeroRegion(section))
      candidates[id] = { axes: {}, copyDelta: {}, ...delta,
        ...(delta.heroTopology === undefined && hero ? { heroTopology: resolveHeroTopology(hero) } : {}) }
    }
  }
  return { ...ir, schemaVersion: SCHEMA_VERSION, ...(candidates === undefined ? {} : { candidates }) }
}

const isLegacyArtwork = (asset) => ['cc0', 'brand-svg'].includes(asset?.source)

export function migrateManifest(manifest) {
  return manifest?.schemaVersion === '1.0.0' ? { ...manifest, schemaVersion: SCHEMA_VERSION } : manifest
}
