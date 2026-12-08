import { CANDIDATE_IDS, isRecord, mergeBrand, mergeSections } from './ir.mjs'
import { errorWithCode } from './project.mjs'

export function l1Patch(ir, payload = {}) {
  const { patch = payload } = payload
  if (!isRecord(patch) || Object.keys(patch).length === 0) {
    throw errorWithCode('INVALID_INPUT', 'Provide an L1 patch.')
  }
  const next = { ...ir }
  delete next.restoredFromRevision
  const replace = ['locale', 'locales', 'archetypePreset', 'verifiedFacts', 'sampleFactPaths', 'globals', 'pages',
    'assets', 'candidates', 'selectedCandidate', 'forms']
  const merge = ['brand', 'brandOverrides', 'sections', 'sectionOverrides', 'copyDelta']
  for (const [key, value] of Object.entries(patch)) {
    if (replace.includes(key)) next[key] = value
    else if (!merge.includes(key) || !isRecord(value)) throw errorWithCode('INVALID_INPUT', 'Invalid L1 patch field: ' + key)
  }
  next.brand = mergeBrand(mergeBrand(ir.brand, patch.brand), patch.brandOverrides)
  next.sections = mergeSections(mergeSections(ir.sections, patch.sections), patch.sectionOverrides)
  if (patch.copyDelta) {
    const id = next.selectedCandidate ?? 'a'
    if (!CANDIDATE_IDS.includes(id) || !Object.hasOwn(next.candidates ?? {}, id)) {
      throw errorWithCode('INVALID_INPUT', 'Copy delta requires an existing candidate.')
    }
    const candidate = next.candidates[id]
    next.candidates = { ...next.candidates, [id]: { ...candidate, copyDelta: { ...candidate.copyDelta, ...patch.copyDelta } } }
  }
  return next
}
