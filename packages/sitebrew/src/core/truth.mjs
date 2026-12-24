
import { designBlockers } from '../design/index.mjs'
import { resolveCandidate } from './ir.mjs'
import { legalRequirements } from './legal-gate.mjs'

const PLACEHOLDER = /lorem ipsum|\b(?:TBD|TODO|FIXME)\b|example\.(?:com|org)|your-domain|010-0000-0000|02-000-0000|123-456-7890|홍길동|\[placeholder\]|\{\{[\s\S]*?\}\}/i
// These block publishing, not previewing: the owner needs to see the site to fix it.
const PREVIEW_OK = new Set(['TRUTH_UNVERIFIED_REAL_MEDIA', 'TRUTH_PRIVACY_POLICY_MISSING', 'TRUTH_MEDICAL_AD_RISK'])
const REGULATED = new Set(['clinic', 'store', 'commerce', 'academy', 'salon', 'restaurant', 'medical'])

export function containsPlaceholder(values) {
  const pending = [values]
  const seen = new Set()
  while (pending.length) {
    const value = pending.pop()
    if (typeof value === 'string' && PLACEHOLDER.test(value)) return true
    if (value && typeof value === 'object' && !seen.has(value)) {
      seen.add(value)
      for (const item of Object.values(value)) pending.push(item)
    }
  }
  return false
}

export function runTruthGate(ir, extraTexts = [], { env = process.env, candidateId } = {}) {
  const blockers = []
  const warnings = []
  const view = resolveCandidate(ir, candidateId)
  const sections = Object.values(view.sections)
  if (ir.sampleFactPaths.length > 0) {
    blockers.push({ code: 'TRUTH_SAMPLE_FACTS_PRESENT', paths: [...ir.sampleFactPaths] })
  }
  if (containsPlaceholder([
    ir.verifiedFacts, sections.map(({ props }) => props), view.pages.map(({ title, description }) => [title, description]),
    view.brand.name, view.forms, view.customModules?.map(({ tree }) => tree), extraTexts,
  ])) blockers.push({ code: 'TRUTH_PLACEHOLDER_TEXT' })
  for (const asset of Object.values(view.assets)) {
    // An empty slot is left out of the compiled site (render-model drops source "empty"), so visitors see no placeholder
    // and nothing fake. Anything else that is not the owner's own original photo would be shown, so it blocks publishing.
    if (asset.slotType === 'real-required' && asset.source !== 'empty' && (asset.previewOnly || asset.source !== 'user-file')) {
      blockers.push({ code: 'TRUTH_UNVERIFIED_REAL_MEDIA', assetId: asset.id })
    }
  }
  for (const section of sections) {
    for (const ref of section.factRefs) {
      if (!Object.hasOwn(ir.verifiedFacts, ref) || ir.verifiedFacts[ref] == null) {
        blockers.push({ code: 'TRUTH_FACT_REF_MISSING', sectionId: section.id, factRef: ref })
      }
    }
  }
  if (REGULATED.has(ir.archetypePreset.toLowerCase()) && !env.LAW_API_OC?.trim()) {
    warnings.push({ code: 'LAW_API_OC_UNSET' })
  }
  blockers.push(...designBlockers(view))
  const legal = legalRequirements(ir, view)
  blockers.push(...legal.blockers)
  warnings.push(...legal.warnings)
  const ok = blockers.length === 0
  return { ok, allowPreview: blockers.every(({ code }) => PREVIEW_OK.has(code) || code.startsWith('DESIGN_')),
    allowExternalPublish: ok, blockers, warnings }
}
