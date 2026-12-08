
import { CANDIDATE_IDS, isRecord, mergeBrand, mergeSections, resolveCandidate, composeSiteIRFromBrief } from '../core/ir.mjs'
import { runPreflight } from '../core/preflight.mjs'
import { errorWithCode, PIN_STATUSES, projectRegistry } from '../core/project.mjs'
import { runTruthGate } from '../core/truth.mjs'

const string = { type: 'string', minLength: 1 }
const object = { type: 'object' }
const revision = { type: 'integer', minimum: 1 }
const boolean = { type: 'boolean' }
const enumString = (...values) => ({ type: 'string', enum: values })
const arrayOf = (items) => ({ type: 'array', items })
const schema = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false })
const projectSchema = (properties = {}, required = []) => schema({ projectId: string, ...properties }, ['projectId', ...required])

export const TOOLS = [
  ['preflight', 'Check Node and optional local tools, then register a local project.', schema({
    projectDir: string, mediaDir: string, checkBrowser: boolean, requireServer: boolean, create: boolean,
  }, ['projectDir'])],
  ['extract_reference', 'Extract design DNA from a reference. Planned for PR 3.', projectSchema({ url: string, imagePath: string })],
  ['compose_candidates', 'Save revision 1 with three candidates and run Truth Gate.', projectSchema({
    brief: object, contentCore: object, deltas: object,
  }, ['brief', 'contentCore', 'deltas'])],
  ['studio_open', 'Open Sitebrew Studio. Planned for PR 2.', projectSchema({ mode: enumString('compare', 'revise') }, ['mode'])],
  ['pins_list', 'List project pins.', projectSchema({ status: enumString(...PIN_STATUSES) })],
  ['pins_ack', 'Acknowledge applied pins and mark older open pins stale.', projectSchema({
    pinIds: arrayOf(string), appliedRevision: revision,
  }, ['pinIds', 'appliedRevision'])],
  ['revise', 'Apply L1 changes or restore a snapshot at a new revision. L2 is planned for PR 3.', projectSchema({
    expectedRevision: revision, mode: enumString('L1', 'L2_prepare', 'L2_verify', 'undo'), payload: object, targetRevision: revision,
  }, ['expectedRevision', 'mode'])],
  ['compile', 'Compile the project into owned Next.js code. Planned for PR 2.', projectSchema({
    expectedRevision: revision, outputMode: enumString('static', 'server'), launchAddons: arrayOf(string),
  }, ['expectedRevision', 'outputMode'])],
  ['deploy_prepare', 'Prepare a deployment approval. Planned for PR 4.', projectSchema({
    target: enumString('instant-share', 'vercel', 'cloudflare-pages', 'github-pages', 'netlify', 'aws', 'docker'),
    expectedRevision: revision,
  }, ['target', 'expectedRevision'])],
  ['deploy_execute', 'Execute an approved deployment. Planned for PR 4.', projectSchema({ approvalId: string }, ['approvalId'])],
].map(([name, description, inputSchema]) => ({ name: 'sitebrew_' + name, description, inputSchema }))

const toolByName = new Map(TOOLS.map((tool) => [tool.name, tool]))

export const success = (summary, nextAction, data) => ({ ok: true, summary, nextAction, data, blockers: [] })
export const failure = (code, summary, data = null) => ({
  ok: false, summary, nextAction: 'resolve_blockers', data, blockers: [{ code }],
})

function matches(value, rule) {
  switch (rule.type) {
    case 'string': return typeof value === 'string' && value.trim().length >= (rule.minLength ?? 0) &&
      (!rule.enum || rule.enum.includes(value))
    case 'object': return isRecord(value)
    case 'boolean': return typeof value === 'boolean'
    case 'integer': return Number.isSafeInteger(value) && value >= rule.minimum
    case 'array': return Array.isArray(value) && value.every((item) => matches(item, rule.items))
    default: return false
  }
}

function validateArguments(args, { properties, required }) {
  if (!isRecord(args)) throw errorWithCode('INVALID_INPUT', 'Tool arguments must be a JSON object.')
  const keys = new Set([...required, ...Object.keys(args)])
  for (const key of keys) {
    if (!Object.hasOwn(properties, key) || !matches(args[key], properties[key])) {
      throw errorWithCode('INVALID_INPUT', 'Invalid tool argument: ' + key)
    }
  }
}

function draftResult(state, summary, includeCandidates) {
  const { ir, manifest } = state
  const views = includeCandidates
    ? Object.fromEntries(CANDIDATE_IDS.map((id) => [id, resolveCandidate(ir, id)]))
    : undefined
  const truthByCandidate = includeCandidates
    ? Object.fromEntries(CANDIDATE_IDS.map((id) => [id, runTruthGate(ir, [], { candidateId: id })]))
    : undefined
  const truthGate = runTruthGate(ir)
  const relevant = truthByCandidate ? Object.values(truthByCandidate) : [truthGate]
  const blockers = [...new Map(relevant.flatMap((gate) => gate.blockers)
    .map((blocker) => [JSON.stringify(blocker), blocker])).values()]
  const ok = relevant.every((gate) => gate.allowPreview)
  return {
    ok, summary, nextAction: ok ? 'studio_open' : 'resolve_blockers',
    data: {
      projectId: ir.projectId, revision: ir.revision, ir, manifest, truthGate,
      ...(includeCandidates ? { candidates: views, truthByCandidate } : {}),
      ...(ir.restoredFromRevision === undefined ? {} : { restoredFromRevision: ir.restoredFromRevision }),
    },
    blockers,
  }
}

function l1Patch(ir, payload = {}) {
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

const planned = (tool, plannedPR) => ({
  ...failure('NOT_IMPLEMENTED_YET', tool + ' is planned for PR ' + plannedPR + '.', { tool, plannedPR }),
  nextAction: 'await_feature',
})

export function callTool(name, args, registry = projectRegistry) {
  try {
    const tool = toolByName.get(name)
    if (!tool) return failure('UNKNOWN_TOOL', 'Unknown Sitebrew tool.')
    validateArguments(args, tool.inputSchema)
    if (name === 'sitebrew_preflight') return runPreflight(args, registry)
    const { projectRoot, projectId } = registry.resolveProject(args.projectId)
    switch (name) {
      case 'sitebrew_compose_candidates': {
        const nextIR = composeSiteIRFromBrief({ projectId, brief: args.brief, contentCore: args.contentCore, deltas: args.deltas })
        const state = registry.commitRevision({ projectRoot, expectedRevision: 0, nextIR, summary: 'Compose candidates' })
        return draftResult(state, 'Candidate drafts saved.', true)
      }
      case 'sitebrew_pins_list': return success('Pins loaded.', 'review_pins', { pins: registry.listPins(projectRoot, args.status) })
      case 'sitebrew_pins_ack': return success('Pins updated.', 'review_pins', { pins: registry.ackPins(projectRoot, args) })
      case 'sitebrew_revise': {
        const { expectedRevision, mode, payload } = args
        if (mode === 'undo') {
          const state = registry.undoRevision({ projectRoot, expectedRevision, targetRevision: args.targetRevision ?? payload?.targetRevision })
          return draftResult(state, 'Snapshot restored at a new revision.', false)
        }
        const { ir } = registry.readProject(projectRoot, expectedRevision)
        if (mode !== 'L1') return planned(name + ':' + mode, 3)
        const state = registry.commitRevision({ projectRoot, expectedRevision, nextIR: l1Patch(ir, payload), summary: 'Apply L1 patch' })
        return draftResult(state, 'L1 revision saved.', false)
      }
      case 'sitebrew_extract_reference': return planned(name, 3)
      case 'sitebrew_studio_open': return planned(name, 2)
      case 'sitebrew_compile': return planned(name, 2)
      case 'sitebrew_deploy_prepare':
      case 'sitebrew_deploy_execute': return planned(name, 4)
      default: return failure('UNKNOWN_TOOL', 'Unknown Sitebrew tool.')
    }
  } catch (error) {
    if (typeof error.code === 'string' && /^[A-Z][A-Z_]+$/.test(error.code) && !/^E[A-Z]+$/.test(error.code)) {
      return failure(error.code, error.message, error.details ?? null)
    }
    if (process.env.SITEBREW_DEBUG === '1') process.stderr.write(String(error.stack ?? error) + '\n')
    return failure('OPERATION_FAILED', 'The project operation failed.')
  }
}
