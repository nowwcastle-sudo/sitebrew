import { allPendingSentences } from '../design/index.mjs'
import { riskReason, sentenceRisk } from '../design/claims.mjs'
import { settle } from '../design/review.mjs'
import { CANDIDATE_IDS, isRecord, mergeBrand, mergeSections, resolveCandidate } from './ir.mjs'
import { formEndpointProblem } from './form-status.mjs'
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
  // The contact link was made from the email or phone fact: when that fact changes, the link (and the sentence "this opens an email to ...") follows it.
  const link = ir.forms?.contactLink
  if (link && isRecord(patch.verifiedFacts) && !Object.hasOwn(patch, 'forms')) {
    const [before, after] = link.type === 'mailto' ? [ir.verifiedFacts?.email, patch.verifiedFacts.email] : link.type === 'tel' ? [ir.verifiedFacts?.phone, patch.verifiedFacts.phone] : []
    const bare = (value) => String(value ?? '').replace(/^(?:mailto|tel):/i, '').trim()
    const same = (a, b) => link.type === 'tel' ? a.replace(/\D/g, '') === b.replace(/\D/g, '') : a.toLowerCase() === b.toLowerCase()
    if (before && after && bare(after) !== bare(before) && same(bare(link.value), bare(before))) next.forms = { ...ir.forms, contactLink: { ...link, value: bare(after) } }
  }
  const wrongEndpoint = formEndpointProblem(patch.forms?.submitForm)
  if (wrongEndpoint) throw errorWithCode('INVALID_INPUT', wrongEndpoint)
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
// patch.design.all = { vars: { '--accent': '#2a6' } } sets named CSS custom properties on every designed candidate at once
// (a main-colour request must reach all three, not one). Each candidate keeps its colours as variables on body for this to bite.
function sharedVars(ir, vars) {
  if (!isRecord(vars) || !Object.keys(vars).length) throw errorWithCode('INVALID_INPUT', 'design.all.vars is { "--name": "value" }.')
  const declarations = Object.entries(vars).map(([name, value]) => {
    if (!/^--[\w-]{1,40}$/.test(name) || typeof value !== 'string' || !/^[#\w\s.,%()/-]{1,60}$/.test(value)) {
      throw errorWithCode('INVALID_INPUT', `Invalid custom property ${name}.`)
    }
    return name + ':' + value
  }).join(';')
  const candidates = Object.fromEntries(Object.entries(ir.candidates ?? {}).map(([id, candidate]) => [id, candidate?.design
    ? { ...candidate, design: { ...candidate.design, css: (candidate.design.css ?? '') + '\nbody{' + declarations + '}' } } : candidate]))
  return candidates
}

function designPatch(ir, patch) {
  let candidates = ir.candidates ?? {}
  if (patch.all !== undefined) {
    if (!isRecord(patch.all)) throw errorWithCode('INVALID_INPUT', 'design.all is { vars: { "--name": "value" } }.')
    candidates = sharedVars({ ...ir, candidates }, patch.all.vars)
    const { all: _all, ...others } = patch
    patch = others
  }
  for (const [id, edit] of Object.entries(patch)) {
    const current = candidates[id]?.design
    if (!CANDIDATE_IDS.includes(id) || !current) {
      throw errorWithCode('INVALID_INPUT', `Candidate ${id} has no agent-written design to edit. Send it with the first compose.`)
    }
    if (!isRecord(edit) || (edit.pages !== undefined && (!isRecord(edit.pages) || Object.values(edit.pages).some((page) => typeof page !== 'string')))) {
      throw errorWithCode('INVALID_INPUT', 'Design edit needs { pages: { route: html }, css?, fonts?, concept? }.')
    }
    const { pages, review, acknowledgeAddedText: _old, reviewedText: _older, ...rest } = edit
    const design = { ...current, ...rest, pages: { ...current.pages, ...pages } }
    candidates = { ...candidates, [id]: { ...candidates[id], design } }
    if (review !== undefined) candidates = reviewDesign({ ...ir, candidates }, id, review, 'chat').candidates
  }
  return { ...ir, candidates }
}

const REVIEW_ACTIONS = ['accept', 'accept-low', 'accept-all', 'accept-reason', 'remove', 'remove-all', 'remove-reason', 'edit']
const REASONS = ['figure', 'rule', 'advice', 'promise', 'practice']

// The owner settles text the designer added. From chat the owner's own words are required, so an agent cannot quietly
// confirm for them; Studio passes by 'studio' because there a person pressed the button.
export function reviewDesign(ir, id, input, by) {
  const design = ir.candidates?.[id]?.design
  if (!design) throw errorWithCode('INVALID_INPUT', `Candidate ${id} has no agent-written design to review.`)
  if (!isRecord(input) || !REVIEW_ACTIONS.includes(input.action)) {
    throw errorWithCode('INVALID_INPUT', 'review.action is one of ' + REVIEW_ACTIONS.join(', ') + '.')
  }
  if (by === 'chat' && !(typeof input.ownerQuote === 'string' && input.ownerQuote.trim().length >= 3)) {
    throw errorWithCode('INVALID_INPUT', 'review.ownerQuote must quote the owner\'s own words that settle this. Never settle text for the owner.')
  }
  const pending = allPendingSentences(resolveCandidate(ir, id))
  const sentence = typeof input.sentence === 'string' ? input.sentence.replace(/\s+/g, ' ').trim() : ''
  if (input.action.endsWith('-reason') && !REASONS.includes(input.reason)) {
    throw errorWithCode('INVALID_INPUT', 'review.reason is one of ' + REASONS.join(', ') + ': the owner settles every important sentence of that kind at once.')
  }
  if (!input.action.endsWith('-all') && !input.action.endsWith('-reason') && input.action !== 'accept-low' && !pending.includes(sentence)) {
    throw errorWithCode('INVALID_INPUT', 'review.sentence must be one of the waiting sentences.', { waiting: pending })
  }
  if (input.action === 'edit' && !(typeof input.text === 'string' && input.text.trim() && input.text.length <= 400)) {
    throw errorWithCode('INVALID_INPUT', 'review.text is the owner\'s replacement sentence (up to 400 characters).')
  }
  const next = settle(design, { ...input, sentence, by, quote: input.ownerQuote }, input.action === 'accept-low' ? pending.filter((item) => sentenceRisk(item) === 'low')
    : input.action.endsWith('-reason') ? pending.filter((item) => sentenceRisk(item) === 'high' && riskReason(item) === input.reason) : pending)
  return { ...ir, candidates: { ...ir.candidates, [id]: { ...ir.candidates[id], design: next } } }
}
