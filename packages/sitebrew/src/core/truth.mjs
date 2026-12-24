
import { designBlockers, designWarnings } from '../design/index.mjs'
import { resolveCandidate } from './ir.mjs'
import { legalRequirements } from './legal-gate.mjs'

export const PLACEHOLDER = /lorem ipsum|\b(?:TBD|TODO|FIXME)\b|example\.(?:com|org|net)|\.example\b|your-domain|010-0000-0000|02-000-0000|123-456-7890|홍길동|\[placeholder\]|\{\{[\s\S]*?\}\}/i
// These block publishing, not previewing: the owner needs to see the site to fix it.
const PREVIEW_OK = new Set(['TRUTH_PLACEHOLDER_TEXT', 'TRUTH_UNVERIFIED_REAL_MEDIA', 'TRUTH_PRIVACY_POLICY_MISSING', 'TRUTH_MEDICAL_AD_RISK'])
// Blockers that only the owner can clear, by reading and deciding. They stop publishing, but they are the normal end of
// drafting, not a defect: the draft is complete and waits for the owner.
export const OWNER_PENDING = new Set(['DESIGN_ADDED_TEXT_UNREVIEWED'])
export const splitOwnerPending = (blockers) => ({
  blocking: blockers.filter(({ code }) => !OWNER_PENDING.has(code)),
  awaiting: blockers.filter(({ code }) => OWNER_PENDING.has(code)),
})

const REGULATED = new Set(['clinic', 'store', 'commerce', 'academy', 'salon', 'restaurant', 'medical'])

// Every placeholder-looking string with where it sits (a path) so the owner or agent can fix the right thing.
export function findPlaceholders(values, limit = 8) {
  const found = []
  const seen = new Set()
  const walk = (value, path) => {
    if (found.length >= limit) return
    if (typeof value === 'string') {
      const match = PLACEHOLDER.exec(value)
      if (match) found.push({ path, text: match[0].slice(0, 40) })
    } else if (value && typeof value === 'object' && !seen.has(value)) {
      seen.add(value)
      for (const [key, item] of Object.entries(value)) walk(item, path ? path + '.' + key : key)
    }
  }
  walk(values, '')
  return found
}

export const containsPlaceholder = (values) => findPlaceholders(values, 1).length > 0

export function runTruthGate(ir, extraTexts = [], { env = process.env, candidateId } = {}) {
  const blockers = []
  const warnings = []
  const view = resolveCandidate(ir, candidateId)
  const sections = Object.values(view.sections)
  if (ir.sampleFactPaths.length > 0) {
    blockers.push({ code: 'TRUTH_SAMPLE_FACTS_PRESENT', paths: [...ir.sampleFactPaths] })
  }
  const placeholders = findPlaceholders({
    facts: ir.verifiedFacts, sections: sections.map(({ props }) => props), pages: view.pages.map(({ title, description }) => [title, description]),
    brand: view.brand.name, forms: view.forms, customModules: view.customModules?.map(({ tree }) => tree), renderedText: extraTexts,
  })
  if (placeholders.length) blockers.push({ code: 'TRUTH_PLACEHOLDER_TEXT', found: placeholders })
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
  warnings.push(...legal.warnings, ...designWarnings(view))
  const ok = blockers.length === 0
  return { ok, allowPreview: blockers.every(({ code }) => PREVIEW_OK.has(code) || code.startsWith('DESIGN_')),
    allowExternalPublish: ok, blockers, warnings }
}
