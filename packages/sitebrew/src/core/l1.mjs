import { allAddedSentences } from '../design/index.mjs'
import { CANDIDATE_IDS, isRecord, mergeBrand, mergeSections, resolveCandidate } from './ir.mjs'
import { errorWithCode } from './project.mjs'

export function l1Patch(ir, payload = {}) {
  const { patch = payload } = payload
  if (!isRecord(patch) || Object.keys(patch).length === 0) {
    throw errorWithCode('INVALID_INPUT', 'Provide an L1 patch.')
  }
  let next = { ...ir }
  delete next.restoredFromRevision
  const replace = ['locale', 'locales', 'archetypePreset', 'verifiedFacts', 'sampleFactPaths', 'globals', 'pages',
    'assets', 'candidates', 'selectedCandidate', 'forms']
  const merge = ['brand', 'brandOverrides', 'sections', 'sectionOverrides', 'copyDelta', 'design']
  for (const [key, value] of Object.entries(patch)) {
    if (replace.includes(key)) next[key] = value
    else if (['addSections', 'addPages'].includes(key) && Array.isArray(value)) continue
    else if (!merge.includes(key) || !isRecord(value)) throw errorWithCode('INVALID_INPUT', 'Invalid L1 patch field: ' + key)
  }
  next.brand = mergeBrand(mergeBrand(ir.brand, patch.brand), patch.brandOverrides)
  next.sections = mergeSections(mergeSections(ir.sections, patch.sections), patch.sectionOverrides)
  if (patch.addPages) next = addPages(next, patch.addPages)
  if (patch.addSections) next = addSections(next, patch.addSections)
  if (patch.design) next = designPatch(next, patch.design)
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

// patch.addSections: [{ section: { id, componentId, props, kind?, factRefs?, assetIds? }, pageId?, afterSectionId? }]
// Adds new sections to existing pages. Without afterSectionId the section goes to the end of the page.
function addSections(ir, entries) {
  let { sections, pages } = ir
  for (const entry of entries) {
    const section = entry?.section
    if (!isRecord(section) || typeof section.id !== 'string' || typeof section.componentId !== 'string' || !isRecord(section.props)) {
      throw errorWithCode('INVALID_INPUT', 'Each added section needs section.id, section.componentId and section.props.')
    }
    if (Object.hasOwn(sections, section.id)) throw errorWithCode('INVALID_INPUT', `Section ${section.id} already exists. Edit it with sections or sectionOverrides.`)
    const page = pages.find((candidate) => candidate.id === (entry.pageId ?? pages[0]?.id))
    if (!page) throw errorWithCode('INVALID_INPUT', `Unknown pageId ${entry.pageId}. Pages: ${pages.map((p) => p.id).join(', ')}.`)
    const at = entry.afterSectionId === undefined ? page.sectionIds.length : page.sectionIds.indexOf(entry.afterSectionId) + 1
    if (entry.afterSectionId !== undefined && at === 0) throw errorWithCode('INVALID_INPUT', `afterSectionId ${entry.afterSectionId} is not on page ${page.id}.`)
    const sectionIds = [...page.sectionIds.slice(0, at), section.id, ...page.sectionIds.slice(at)]
    sections = { ...sections, [section.id]: { kind: 'block', assetIds: [], factRefs: [], ...section } }
    pages = pages.map((candidate) => candidate === page ? { ...page, sectionIds } : candidate)
  }
  return { ...ir, sections, pages }
}

// patch.addPages: [{ id, route, title, description?, legal? }]. New pages start empty; fill them with addSections.
function addPages(ir, entries) {
  const pages = [...ir.pages]
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.route !== 'string' || typeof entry.title !== 'string') {
      throw errorWithCode('INVALID_INPUT', 'Each added page needs id, route and title.')
    }
    if (pages.some((page) => page.id === entry.id || page.route === entry.route)) {
      throw errorWithCode('INVALID_INPUT', `A page with id ${entry.id} or route ${entry.route} already exists.`)
    }
    pages.push({ id: entry.id, route: entry.route, title: entry.title, ...(entry.description ? { description: entry.description } : {}),
      ...(entry.legal === true ? { legal: true } : {}), sectionIds: [] })
  }
  return { ...ir, pages }
}

// patch.design: { a: { pages: { '/': html }, css?, fonts?, concept? } } edits an agent-written candidate in place.
// Pages merge by route, so one page can change without resending the others. Safety checks run in the truth gate and at render.
function designPatch(ir, patch) {
  let candidates = ir.candidates ?? {}
  for (const [id, edit] of Object.entries(patch)) {
    const current = candidates[id]?.design
    if (!CANDIDATE_IDS.includes(id) || !current) {
      throw errorWithCode('INVALID_INPUT', `Candidate ${id} has no agent-written design to edit. Send it with the first compose.`)
    }
    if (!isRecord(edit) || (edit.pages !== undefined && (!isRecord(edit.pages) || Object.values(edit.pages).some((page) => typeof page !== 'string')))) {
      throw errorWithCode('INVALID_INPUT', 'Design edit needs { pages: { route: html }, css?, fonts?, concept? }.')
    }
    const { pages, acknowledgeAddedText, reviewedText: _ignored, ...rest } = edit
    let design = { ...current, ...rest, pages: { ...current.pages, ...pages } }
    candidates = { ...candidates, [id]: { ...candidates[id], design } }
    // The owner has read the sentences the designer added and accepts them. Only the sentences standing now are accepted.
    if (acknowledgeAddedText === true) {
      design = { ...design, reviewedText: allAddedSentences(resolveCandidate({ ...ir, candidates }, id)) }
      candidates = { ...candidates, [id]: { ...candidates[id], design } }
    }
  }
  return { ...ir, candidates }
}
