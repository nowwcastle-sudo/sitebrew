
import { join } from 'node:path'
import { contactSheet } from '../qa/sheet.mjs'
import { createBrowserPool } from '../qa/browser-pool.mjs'
import { measuredByCandidate, orderBlockers } from '../qa/fix-first.mjs'
import { CANDIDATE_IDS, describeIrErrors, isRecord, resolveCandidate, composeSiteIRFromBrief, validateSiteIR } from '../core/ir.mjs'
import { generateCandidateDeltas } from '../core/grammar.mjs'
import { BRIEF_REFERENCE, normalizeBrief } from '../core/brief.mjs'
import { prepareL2Revision, verifyL2Revision } from '../core/l2.mjs'
import { extractReferenceFromImage, extractReferenceFromUrl } from '../core/reference.mjs'
import { l1Patch } from '../core/l1.mjs'
import { migrateIR } from '../core/migration.mjs'
import { runPreflight } from '../core/preflight.mjs'
import { ensureSitebrewGitignore, errorWithCode, PIN_STATUSES, projectRegistry } from '../core/project.mjs'
import { atomicWriteFileSafe, lstatIfPresent, resolveSafeWritePath } from '../core/safe-path.mjs'
import { runTruthGate } from '../core/truth.mjs'
import { compileSiteToNextjs } from '../compiler/nextjs.mjs'
import { applyLaunchAddon } from '../compiler/launch-addon.mjs'
import { prepareHostedFonts } from '../compiler/host-fonts-step.mjs'
import { computeDeltaMetrics } from '../compiler/render-model.mjs'
import { executeDeploy, prepareDeploy } from '../deploy/gate.mjs'
import { DEPLOY_TARGETS } from '../deploy/types.mjs'
import { importMediaSlot, routeMediaSlots } from '../media/router.mjs'
import { evaluateHardGates } from '../qa/gates.mjs'
import { craftRemediationFor, formatQaLessonsWarning, needsCraftRemediation, recordQaLessons, renderCandidates, runSelfHeal, scoreDraft } from '../qa/self-heal.mjs'
import { runBrowserSmoke } from '../qa/smoke.mjs'
import { previewDesignQa } from '../qa/dry-run-qa.mjs'
import { standInsOnly } from '../qa/stand-ins.mjs'
import { takeDraftShots } from '../qa/shots.mjs'
import { withFileMedia } from '../qa/shot-media.mjs'
import { designFolderPatch, prerenderDesignFolder, readDesignFolder } from '../design/folder.mjs'
import { HOW_TO_CONNECT_FORM } from '../core/form-status.mjs'
import { splitOwnerPending } from '../core/truth.mjs'
import { adoptSite } from '../design/adopt.mjs'
import { riskReason } from '../design/claims.mjs'
import { compareAdoption } from '../qa/compare-shots.mjs'
import { renderPreviewHtml } from '../studio/shell.mjs'
import { craftKit, craftModes } from '../design/craft-base.mjs'
import { openingIdeas } from '../design/openings.mjs'
import { designBlockers, designData, suggestPages } from '../design/index.mjs'
import { pieceAvailability, timezoneAssumption } from '../design/pieces.mjs'

const string = { type: 'string', minLength: 1 }
const object = { type: 'object' }
const revision = { type: 'integer', minimum: 1 }
const boolean = { type: 'boolean' }
const enumString = (...values) => ({ type: 'string', enum: values })
const arrayOf = (items) => ({ type: 'array', items })
const schema = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false })
const projectSchema = (properties = {}, required = []) => schema({ projectId: string, ...properties }, ['projectId', ...required])
const target = enumString(...Object.keys(DEPLOY_TARGETS))
const visibility = enumString('local', 'shared-preview', 'production')

export const TOOLS = [
  ['preflight', 'Check Node and optional local tools, then register a local project.', schema({
    projectDir: string, mediaDir: string, checkBrowser: boolean, requireServer: boolean, create: boolean,
  }, ['projectDir'])],
  ['extract_reference', 'Extract design DNA from one URL or local image.', projectSchema({ url: string, imagePath: string })],
  ['compose_candidates', 'Save revision 1 with three candidates and their QA report. brief accepts: ' + BRIEF_REFERENCE +
    ' Agent-written pages: ordinary files in designFolder/<a|b|c>/ (index.html, menu.html, style.css, drawings .svg), or contentCore.candidates.<a|b|c>.design { concept, fonts, css, pages } (see docs/guides/agent-design.md); dryRun: true saves nothing and lists what a page can bind to.', projectSchema({
    brief: object, contentCore: object, deltas: object, referenceDna: object, runBrowserSmoke: boolean, dryRun: boolean, designFolder: string, autoFixDesign: boolean,
  }, ['brief', 'contentCore'])],
  ['studio_open', 'Open Sitebrew Studio on loopback for this session.', projectSchema({ mode: enumString('compare', 'revise') }, ['mode'])],
  ['pins_list', 'List project pins.', projectSchema({ status: enumString(...PIN_STATUSES) })],
  ['pins_ack', 'Acknowledge applied pins and mark older open pins stale.', projectSchema({
    pinIds: arrayOf(string), appliedRevision: revision,
  }, ['pinIds', 'appliedRevision'])],
  ['revise', 'Apply L1 changes (payload.patch fields: brand, sections, sectionOverrides, copyDelta, pages, verifiedFacts, forms, addPages [{ id, route, title, legal? }], addSections [{ section: { id, componentId, props }, pageId?, afterSectionId? }]), import media, stage or verify an isolated L2 revision, or restore a snapshot.', projectSchema({
    expectedRevision: revision, mode: enumString('L1', 'L2_prepare', 'L2_verify', 'undo', 'media_import'), payload: object, targetRevision: revision,
  }, ['expectedRevision', 'mode'])],
  ['compile', 'Compile the project into owned Next.js code.', projectSchema({
    expectedRevision: revision, outputMode: enumString('static', 'server'), launchAddons: arrayOf(string),
    siteUrl: string, target, allowMissingDbPlan: boolean,
    launchFactoryDir: string, launchBundle: schema({ url: string, sha256: string }, ['url']),
    billingProvider: string, applyLaunchAddon: boolean, acceptDefaultCandidate: boolean, selfHostFonts: boolean,
  }, ['expectedRevision', 'outputMode'])],
  ['deploy_prepare', 'Prepare a one-time approval for the exact compiled artifact, target and visibility.', projectSchema({
    target, visibility, expectedRevision: revision,
  }, ['target', 'expectedRevision'])],
  ['deploy_execute', 'Execute after Studio approval or explicit user confirmation of target, visibility and artifactHash.',
    projectSchema({ approvalId: string, target, visibility, artifactHash: string, retryUnresolved: boolean }, ['approvalId'])],
].map(([name, description, inputSchema]) => ({ name: 'sitebrew_' + name, description, inputSchema }))

const toolByName = new Map(TOOLS.map((tool) => [tool.name, tool]))

export const success = (summary, nextAction, data) => ({ ok: true, summary, nextAction, data, blockers: [] })
export const failure = (code, summary, data = null) => {
  const craft_remediation = needsCraftRemediation(code) ? craftRemediationFor(code) : undefined
  const nextData = craft_remediation && isRecord(data) && !data.craft_remediation
    ? { ...data, craft_remediation }
    : data
  return {
    ok: false,
    summary,
    nextAction: 'resolve_blockers',
    data: nextData,
    blockers: [{ code, ...(craft_remediation ? { craft_remediation } : {}) }],
  }
}

function matches(value, rule) {
  switch (rule.type) {
    case 'string': return typeof value === 'string' && value.trim().length >= (rule.minLength ?? 0) &&
      (!rule.enum || rule.enum.includes(value))
    case 'object': return isRecord(value) && (!rule.properties || Object.keys(value).concat(rule.required).every((key) =>
      Object.hasOwn(rule.properties, key) && matches(value[key], rule.properties[key])))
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

function draftResult(state, summary, includeCandidates, measuredTruth) {
  const { ir, manifest } = state
  const views = includeCandidates
    ? Object.fromEntries(CANDIDATE_IDS.map((id) => [id, resolveCandidate(ir, id)]))
    : undefined
  const truthByCandidate = includeCandidates
    ? measuredTruth ?? Object.fromEntries(CANDIDATE_IDS.map((id) => [id, runTruthGate(ir, [], { candidateId: id })]))
    : undefined
  const truthGate = truthByCandidate?.[ir.selectedCandidate ?? 'a'] ?? runTruthGate(ir)
  const relevant = truthByCandidate ? Object.values(truthByCandidate) : [truthGate]
  const all = splitOwnerPending([...new Map(relevant.flatMap((gate) => gate.blockers)
    .map((blocker) => [JSON.stringify(blocker), blocker])).values()])
  const blockers = all.blocking.map((item) =>
    needsCraftRemediation(item.code) && !item.craft_remediation
      ? { ...item, craft_remediation: craftRemediationFor(item.code) }
      : item)
  const ok = relevant.every((gate) => gate.allowPreview)
  const awaitingGates = truthByCandidate ?? measuredTruth ?? Object.fromEntries((ir.candidates ? CANDIDATE_IDS : [ir.selectedCandidate ?? 'a'])
    .map((id) => [id, runTruthGate(ir, [], { candidateId: id })]))
  const awaiting = Object.entries(awaitingGates).flatMap(([candidateId, gate]) =>
    splitOwnerPending(gate.blockers).awaiting.map((item) => ({ candidateId, ...item })))
  const waiting = awaiting.flatMap(({ route, high = [], low = [] }) => [...high, ...low].map(() => route))
  const important = awaiting.reduce((count, { high = [] }) => count + high.length, 0)
  const decisions = Object.fromEntries(awaiting.reduce((map, { candidateId, high = [], low = [], why = {} }) => {
    const now = map.get(candidateId) ?? { important: 0, kinds: new Set(), plainGroup: 0 }
    now.important += high.length
    for (const sentence of high) now.kinds.add(why[sentence] ?? riskReason(sentence))
    now.plainGroup = Math.max(now.plainGroup, low.length ? 1 : 0, now.plainGroup)
    return map.set(candidateId, now)
  }, new Map()))
  const toConfirm = waiting.length
    ? ` ${waiting.length} sentence${waiting.length === 1 ? '' : 's'} to confirm with the owner across the candidates (${important} important, settled by kind: one decision per kind of sentence; plain description together, one action per candidate). Leave them in and show them to the owner (data.awaitingOwner, data.ownerDecisions).` : ''
  return {
    ok, summary: summary + toConfirm, nextAction: !ok ? 'resolve_blockers' : waiting.length && !blockers.length ? 'confirm_with_owner' : 'studio_open',
    data: {
      projectId: ir.projectId, revision: ir.revision, ir, manifest, truthGate,
      ...(timezoneAssumption(ir) ? { timezoneToConfirm: timezoneAssumption(ir) } : {}),
      ...(awaiting.length ? { ownerDecisions: Object.fromEntries(Object.entries(decisions).map(([id, { important: n, kinds, plainGroup }]) => [id, { importantSentences: n, importantKinds: [...kinds], plainDescriptionInOneAction: plainGroup, decisions: kinds.size + plainGroup }])) } : {}),
      ...(awaiting.length ? { awaitingOwner: awaiting.map(({ candidateId, route, sentences, high, low, shown, why }) => ({ candidateId, route, sentences, high, low, ...(shown ? { shown } : {}), ...(why ? { why } : {}) })) } : {}),
      ...(includeCandidates ? { candidates: views, truthByCandidate, tokenDeltaMetrics: computeDeltaMetrics(ir) } : {}),
      ...(ir.restoredFromRevision === undefined ? {} : { restoredFromRevision: ir.restoredFromRevision }),
    },
    blockers,
  }
}

function designFormReport(report, ir) {
  const withForm = CANDIDATE_IDS.filter((id) => Object.values(ir.candidates?.[id]?.design?.pages ?? {}).some((html) => /data-sb-form\s*=/.test(html)))
  if (!withForm.length || report.forms?.status === 'connected') return report
  return { ...report, warnings: (report.warnings ?? []).filter((warning) => !/^The brief asks for a form/.test(warning)), forms: { ...report.forms, status: 'mail-app', candidates: withForm,
    message: 'The contact form on candidate ' + withForm.join(', ') + ' opens the visitor\'s mail app; nothing is collected on the site. ' + HOW_TO_CONNECT_FORM } }
}

const hasDesign = (ir) => Object.values(ir.candidates ?? {}).some((candidate) => candidate?.design)

async function measureInBrowser({ ir, renderedByCandidate = renderCandidates(ir), ...rest }, env, { chromePath, browserPool } = {}) {
  const resolvedChrome = chromePath ?? runPreflight({ env }).data.browser.path
  const pages = Object.values(renderedByCandidate).flat().map(({ html }) => html)
  const browserResult = await runBrowserSmoke({ chromePath: resolvedChrome, htmlByViewport: { 1440: pages, 768: pages, 375: pages }, browserPool, env })
  return { ...rest, ir, renderedByCandidate, ...scoreDraft({ ir, renderedByCandidate, browserResult, env }), browserResult }
}

function writeTurnReceipt(projectRoot, context, revision) {
  try {
    const env = context?.env ?? process.env
    const sbDir = resolveSafeWritePath(projectRoot, '.sitebrew')
    if (!lstatIfPresent(sbDir)?.isDirectory()) return
    ensureSitebrewGitignore(projectRoot, { env, onlyIfDirExists: true })
    const sessionId = String(context?.sessionId ?? env?.ANTIGRAVITY_CONVERSATION_ID ?? env?.CLAUDE_SESSION_ID ?? env?.CODEX_THREAD_ID ?? '')
    atomicWriteFileSafe(projectRoot, '.sitebrew/turn_receipt.json', JSON.stringify({
      sessionId,
      revision,
      updatedAt: new Date().toISOString(),
    }) + '\n', 'utf8')
  } catch {
  }
}

function unresolvedPinQaBlockers(state, pinIds, env) {
  const targetPins = state.pins.filter((pin) => pinIds.includes(pin.pinId))
  const candidateIds = targetPins.length
    ? [...new Set(targetPins.map((pin) => pin.candidateId))]
    : [state.ir.selectedCandidate ?? 'a']
  const renderedByCandidate = renderCandidates(state.ir)
  const gates = evaluateHardGates({ ir: state.ir, renderedByCandidate, candidateIds, env, requireBrowser: false })
  const hardBlockers = []
  if (gates.truthGate.allowPreview === false) {
    for (const [candidateId, truth] of Object.entries(gates.truthGate.byCandidate)) {
      for (const blocker of splitOwnerPending(truth.blockers).blocking) hardBlockers.push({ gate: 'truthGate', candidateId, ...blocker })
    }
  }
  if (gates.a11y.status === 'fail') hardBlockers.push(...gates.a11y.issues.map((item) => ({ gate: 'a11y', ...item })))
  if (gates.mobileOverflow.staticCheck === 'fail') {
    hardBlockers.push(...gates.mobileOverflow.issues.map((item) => ({ gate: 'mobileOverflow', ...item })))
  }
  if (gates.antiSlop.status === 'fail') hardBlockers.push(...gates.antiSlop.issues.map((item) => ({ gate: 'antiSlop', ...item })))
  for (const candidateId of candidateIds) {
    if (!state.ir.candidates?.[candidateId]?.design) continue
    for (const blocker of designBlockers(resolveCandidate(state.ir, candidateId))) {
      if (blocker.code !== 'DESIGN_ADDED_TEXT_UNREVIEWED') hardBlockers.push({ gate: 'design', candidateId, ...blocker })
    }
  }
  return standInsOnly(hardBlockers, state.ir) ? [] : hardBlockers
}

const qaSummary = ({ ir, status, score, gatesPassed, gatesTotal, blockingReasons, hardGates, passesRun, fixesApplied, browserResult }) => {
  const { ordered, fixFirst } = orderBlockers(blockingReasons)
  return qaSummaryOf({ ir, status, score, gatesPassed, gatesTotal, blockingReasons: ordered, ...(fixFirst.length ? { fixFirst, craft_remediation: craftRemediationFor(fixFirst[0].code) } : {}), hardGates, passesRun, fixesApplied, browserResult })
}
const qaSummaryOf = ({ ir, status, score, gatesPassed, gatesTotal, blockingReasons, fixFirst, craft_remediation, hardGates, passesRun, fixesApplied, browserResult }) =>
  ({ status, score, gatesPassed, gatesTotal, ...(fixFirst ? { fixFirst } : {}), ...(craft_remediation ? { craft_remediation } : {}), blockingReasons, hardGates, passesRun, fixesApplied,
    ...(standInsOnly(blockingReasons, ir) ? { standIns: standInsOnly(blockingReasons, ir) } : {}),
    ...(hardGates?.truthGate?.awaitingOwner?.length ? { awaitingOwner: hardGates.truthGate.awaitingOwner } : {}), ...(browserResult ? { browserResult } : {}) })

function missingMediaSlots(ir) {
  const views = CANDIDATE_IDS.map((id) => resolveCandidate(ir, id))
  return Object.values(ir.assets).filter(({ source }) => source === 'empty').map((slot) => {
    const sections = views.flatMap((view) => Object.values(view.sections).filter(({ assetIds }) => assetIds.includes(slot.id)))
    return {
      assetId: slot.id, slotType: slot.slotType, alt: slot.alt,
      sectionIds: [...new Set(sections.map(({ id }) => id))],
      recommendedAspect: slot.recommendedAspect ?? slot.aspect ?? (sections.some(({ componentId }) => componentId.includes('hero')) ? '16:9' : '4:3'),
      promptHint: slot.promptHint ?? slot.query ?? slot.alt,
    }
  })
}

async function adoptionCompare(folderRead, ir, chromePath, browserPool) {
  const pairs = Object.entries(folderRead?.sources ?? {}).flatMap(([candidate, routes]) => routes['/'] && ir.candidates?.[candidate]?.design ? [{
    candidate, route: '/', originalFile: routes['/'], adoptedHtml: renderPreviewHtml(ir, { candidateId: candidate, route: '/' }) }] : [])
  return pairs.length && (browserPool || chromePath) ? compareAdoption({ chromePath, pairs, browserPool }) : undefined
}

export async function callTool(name, args, registry = projectRegistry, context = {}) {
  try {
    const tool = toolByName.get(name)
    if (!tool) return failure('UNKNOWN_TOOL', 'Unknown Sitebrew tool.')
    validateArguments(args, tool.inputSchema)
    if (name === 'sitebrew_preflight') return runPreflight(args, registry)
    const { projectRoot, projectId, mediaRoot } = registry.resolveProject(args.projectId)
    const studio = context.studioManager?.get(projectId)
    const notifyRevision = (state) => studio?.refresh('revision', { revision: state.ir.revision }, state.ir)
    switch (name) {
      case 'sitebrew_compose_candidates': {
        try {
          registry.readProject(projectRoot, 0)
        } catch (error) {
          if (error.code !== 'REVISION_CONFLICT') throw error
          throw errorWithCode('REVISION_CONFLICT', `This project already has revision ${error.details?.currentRevision}. ` +
            'Compose runs once per project: use sitebrew_revise to change it, or a new projectId (or projectDir) for a fresh site.', error.details)
        }
        for (const [where, group] of [['contentCore.candidates', args.contentCore?.candidates], ['deltas', args.deltas], ['brief.candidates', args.brief?.candidates]]) {
          for (const [id, patch] of Object.entries(isRecord(group) ? group : {})) {
            const loose = ['pages', 'css', 'fonts', 'concept'].filter((key) => isRecord(patch) && patch[key] !== undefined)
            if (loose.length) throw errorWithCode('INVALID_INPUT', `${where}.${id} has ${loose.join(', ')} at the top. Put them inside a "design" object: { design: { concept, fonts, css, pages } }.`)
          }
        }
        for (const patch of Object.values(isRecord(args.contentCore?.candidates) ? args.contentCore.candidates : {})) {
          if (isRecord(patch?.design)) { delete patch.design.reviewedText; delete patch.design.review }
        }
        const env = context.env ?? process.env
        const chromePath = runPreflight({ env }).data.browser.path
        const browserPool = chromePath ? createBrowserPool(chromePath, { env }) : undefined
        try {
          let folderRead
          if (args.designFolder !== undefined) {
            folderRead = readDesignFolder(projectRoot, args.designFolder)
            await prerenderDesignFolder(folderRead, projectRoot, args.designFolder, chromePath, { browserPool })
            const given = Object.keys(isRecord(args.contentCore?.candidates) ? args.contentCore.candidates : {}).filter((id) => folderRead.candidates[id])
            if (given.length) throw errorWithCode('INVALID_INPUT', `Candidate ${given.join(', ')} comes from designFolder and from contentCore.candidates. Use one.`)
            args = { ...args, contentCore: { ...args.contentCore, candidates: { ...args.contentCore?.candidates, ...folderRead.candidates } } }
          }
          const normalized = normalizeBrief(args)
          const adoptions = {}
          const adoptedRoutes = {}
          let probe
          for (const [id, patch] of Object.entries(isRecord(args.contentCore?.candidates) ? args.contentCore.candidates : {})) {
            if (!isRecord(patch?.adopt)) continue
            probe ??= composeSiteIRFromBrief({ projectId, brief: normalized.brief, contentCore: { ...normalized.contentCore, candidates: undefined } })
            const { design, report, titles } = adoptSite({ pages: patch.adopt.pages, concept: patch.adopt.concept,
              facts: probe.verifiedFacts ?? {}, brandName: probe.brand?.name ?? '' })
            const { adopt: _adopt, ...rest } = patch
            args.contentCore.candidates[id] = { ...rest, design }
            adoptions[id] = report
            adoptedRoutes[id] = titles
          }
          if (normalized.report.empty) {
            throw errorWithCode('INVALID_INPUT', 'The brief has no usable content. Give at least name plus the business facts to show ' +
              '(hours, services, contact, ...). Accepted fields: ' + BRIEF_REFERENCE, { inputReport: normalized.report })
          }
          args = { ...args, brief: normalized.brief, contentCore: normalized.contentCore }
          const adoptedTitles = Object.assign({}, ...Object.values(adoptedRoutes))
          if (Object.keys(adoptedTitles).length) {
            const known = [...(args.contentCore.pages ?? args.brief.pages ?? [])]
            const added = Object.keys(adoptedTitles).filter((route) => !known.some((page) => page.route === route))
              .map((route) => ({ id: route === '/' ? 'home' : route.slice(1).replace(/[^\w-]+/g, '-'), route, title: adoptedTitles[route] || args.contentCore.brand?.name || 'Sitebrew', sectionIds: [] }))
            args.contentCore = { ...args.contentCore, pages: [...known, ...added] }
          }
          let deltas
          try {
            deltas = generateCandidateDeltas(args)
          } catch (error) {
            if (error.code !== 'CANDIDATE_DISTANCE' || !CANDIDATE_IDS.every((id) => isRecord(args.deltas?.[id]))) throw error
            deltas = args.deltas
          }
          const draft = migrateIR(composeSiteIRFromBrief({ projectId, brief: args.brief, contentCore: args.contentCore, deltas }))
          if (args.dryRun) {
            const check = validateSiteIR(draft)
            if (!check.valid) throw errorWithCode('INVALID_SITE_IR', describeIrErrors(check.errors), { errors: check.errors })
            const qaLessonsWarning = formatQaLessonsWarning(projectRoot)
            const { screenshots: previewPictures, ...qaPreview } = args.runBrowserSmoke === false ? {}
              : await previewDesignQa({ ir: draft, env, chromePath, projectRoot, browserPool, autoFixDesign: args.autoFixDesign }) ?? {}
            return success('Dry run: nothing was saved.', 'compose_candidates', {
              bindable: { ...designData(resolveCandidate(draft, 'a')), pages: draft.pages.map(({ id, route, title, description }) => ({ id, route, title, description })),
                assets: Object.values(draft.assets).map(({ id, path, source, slotType, alt }) => ({ id, path, source, slotType, alt })),
                pieces: pieceAvailability(resolveCandidate(draft, 'a')),
                ...(craftKit() ? { craftKit: craftKit() } : {}),
                ...(craftModes().has('ideas') ? { openingIdeas: openingIdeas(resolveCandidate(draft, 'a')) } : {}),
                suggestedPages: suggestPages(resolveCandidate(draft, 'a')) },
              ...(qaLessonsWarning ? { qaLessonsWarning } : {}),
              ...(Object.keys(qaPreview).length ? { qaPreview } : {}),
              ...(previewPictures ? { screenshots: previewPictures } : {}),
              ...(hasDesign(draft) ? { designBlockers: Object.fromEntries(CANDIDATE_IDS.filter((id) => draft.candidates[id]?.design)
                .map((id) => [id, designBlockers(resolveCandidate(draft, id))])) } : {}),
              inputReport: normalized.report, ...(Object.keys(adoptions).length ? { adoptionReport: adoptions } : {}),
              ...(folderRead ? { designFolder: { found: folderRead.found, notes: folderRead.notes } } : {}),
              ...(folderRead && !process.env.SITEBREW_NO_BROWSER ? { adoptionCompare: await adoptionCompare(folderRead, draft, chromePath, browserPool) } : {}) })
          }
          const { ir, filesToWrite, providerWarnings } = await routeMediaSlots({ ir: draft, projectRoot, mediaRoot, env,
            aiGenerator: context.aiGenerator, pexelsProvider: context.pexelsProvider,
            requestImpl: context.requestImpl, lookupImpl: context.lookupImpl })
          const { valid, errors } = validateSiteIR(ir)
          if (!valid) throw errorWithCode('INVALID_SITE_IR', describeIrErrors(errors), { errors })
          const healed = runSelfHeal({ ir, env, autoFixDesign: args.autoFixDesign })
          const finalReport = (args.runBrowserSmoke ?? hasDesign(healed.ir)) ? await measureInBrowser(healed, env, { chromePath, browserPool }) : healed
          recordQaLessons(projectRoot, finalReport.blockingReasons, { env })
          const qaReport = qaSummary(finalReport)
          const { hardGates } = finalReport
          const state = registry.commitRevision({ projectRoot, expectedRevision: 0, nextIR: healed.ir,
            filesToWrite, summary: 'Compose candidates' })
          writeTurnReceipt(projectRoot, context, state.ir.revision)
          notifyRevision(state)
          const result = draftResult(state, 'Candidate drafts saved.', true, hardGates.truthGate.byCandidate)
          result.data.qaReport = { ...qaReport, measuredByCandidate: measuredByCandidate(finalReport.blockingReasons) }
          result.summary += orderBlockers(finalReport.blockingReasons).line
          const screenshots = await takeDraftShots({ renderedByCandidate: withFileMedia(finalReport.renderedByCandidate ?? renderCandidates(state.ir), [projectRoot, mediaRoot]), ir: state.ir,
            chromePath, projectRoot, browserPool })
          if (screenshots) {
            const sheet = await contactSheet({ files: screenshots.files, outDir: join(projectRoot, '.sitebrew', 'shots') }).catch((error) => {
              process.stderr.write(`[sitebrew] contactSheet failed: ${error?.message ?? error}\n`)
              return null
            })
            result.data.screenshots = sheet ? { ...screenshots, sheet } : screenshots
          }
          result.data.inputReport = designFormReport(normalized.report, state.ir)
          if (folderRead && !process.env.SITEBREW_NO_BROWSER) {
            const compared = await adoptionCompare(folderRead, state.ir, chromePath, browserPool)
            if (compared) result.data.adoptionCompare = compared
          }
          if (Object.keys(adoptions).length) result.data.adoptionReport = adoptions
          if (folderRead) result.data.designFolder = { found: folderRead.found, notes: folderRead.notes }
          result.data.missingMediaSlots = missingMediaSlots(state.ir)
          if (providerWarnings.length) result.data.providerWarnings = providerWarnings
          return result
        } finally {
          await browserPool?.close()
        }
      }
      case 'sitebrew_pins_list': return success('Pins loaded.', 'review_pins', { pins: registry.listPins(projectRoot, args.status) })
      case 'sitebrew_pins_ack': {
        const env = context.env ?? process.env
        const state = registry.readProject(projectRoot, args.appliedRevision)
        const hardBlockers = unresolvedPinQaBlockers(state, args.pinIds, env)
        if (hardBlockers.length) {
          throw errorWithCode('QA_BLOCKERS_UNRESOLVED',
            `Cannot acknowledge pins while revision ${args.appliedRevision} has ${hardBlockers.length} unresolved hard QA blocker(s).`,
            { appliedRevision: args.appliedRevision, hardBlockers, craft_remediation: craftRemediationFor(hardBlockers[0].code) })
        }
        const pins = registry.ackPins(projectRoot, args)
        writeTurnReceipt(projectRoot, context, args.appliedRevision)
        studio?.refresh('pin', { pins })
        return success('Pins updated.', 'review_pins', { pins })
      }
      case 'sitebrew_revise': {
        const { expectedRevision, mode, payload } = args
        const options = { projectRoot, projectId, expectedRevision, payload, registry }
        if (mode === 'L2_prepare') {
          return success('L2 workspace prepared.', 'stage_l2_module', prepareL2Revision(options))
        }
        if (mode === 'L2_verify') {
          const result = await verifyL2Revision(options)
          if (studio) notifyRevision(registry.readProject(projectRoot, result.revision))
          return success('L2 workspace verified and promoted.', 'review_revision', result)
        }
        if (mode === 'undo') {
          const state = registry.undoRevision({ projectRoot, expectedRevision, targetRevision: args.targetRevision ?? payload?.targetRevision })
          notifyRevision(state)
          return draftResult(state, 'Snapshot restored at a new revision.', false)
        }
        const { ir } = registry.readProject(projectRoot, expectedRevision)
        if (mode === 'media_import') {
          const state = registry.commitRevision({ projectRoot, expectedRevision, ...importMediaSlot(ir, projectRoot, payload),
            summary: 'Import media' })
          notifyRevision(state)
          return draftResult(state, 'Media imported.', false)
        }
        const { ackPinIds = [], autoFixDesign, ...asked } = payload ?? {}
        const env = context.env ?? process.env
        const chromePath = runPreflight({ env }).data.browser.path
        const browserPool = chromePath ? createBrowserPool(chromePath, { env }) : undefined
        try {
          const folded = asked.designFolder === undefined
            ? { patch: asked }
            : await designFolderPatch(ir, projectRoot, asked, { chromePath, browserPool })
          const patch = folded.patch
          const patchedIR = l1Patch(ir, patch)
          const healed = patch.design ? runSelfHeal({ ir: patchedIR, env, autoFixDesign }) : { ir: patchedIR, fixesApplied: [], passesRun: 0 }
          const state = registry.commitRevision({ projectRoot, expectedRevision, nextIR: healed.ir, ackPinIds,
            summary: 'Apply L1 patch' })
          writeTurnReceipt(projectRoot, context, state.ir.revision)
          notifyRevision(state)
          const saved = draftResult(state, 'L1 revision saved.', false)
          if (folded.folder) saved.data.designFolder = { found: folded.folder.found, notes: folded.folder.notes }
          if (folded.adoptionReport && Object.keys(folded.adoptionReport).length) saved.data.adoptionReport = folded.adoptionReport
          if (patch.design) {
            const measured = await measureInBrowser({ ir: state.ir, fixesApplied: healed.fixesApplied, passesRun: healed.passesRun }, env, { chromePath, browserPool })
            recordQaLessons(projectRoot, measured.blockingReasons, { env })
            saved.data.qaReport = qaSummary(measured)
            saved.summary += orderBlockers(measured.blockingReasons).line
            const named = Object.keys(patch.design).filter((id) => CANDIDATE_IDS.includes(id))
            const screenshots = await takeDraftShots({ renderedByCandidate: withFileMedia(measured.renderedByCandidate, [projectRoot, mediaRoot]), ir: state.ir,
              chromePath, projectRoot, only: patch.design.all ? undefined : named, browserPool })
            if (screenshots) saved.data.screenshots = screenshots
          }
          return saved
        } finally {
          await browserPool?.close()
        }
      }
      case 'sitebrew_extract_reference': {
        if (Boolean(args.url) === Boolean(args.imagePath)) {
          throw errorWithCode('INVALID_INPUT', 'Provide exactly one reference URL or image path.')
        }
        const referenceDna = args.url ? await extractReferenceFromUrl(args.url, context.referenceDeps)
          : extractReferenceFromImage({ imagePath: args.imagePath, root: mediaRoot ?? projectRoot })
        return success('Reference DNA extracted.', 'compose_candidates', { referenceDna })
      }
      case 'sitebrew_studio_open': {
        if (!context.studioManager) throw errorWithCode('INVALID_INPUT', 'Studio requires a session StudioManager.')
        const { mode, controlUrl, launchUrl, previewOrigin, l2PreviewOrigin, revision, ports } = await context.studioManager.open({
          projectId, mode: args.mode, registry,
        })
        return success('Sitebrew Studio is listening on loopback.', 'inspect_studio', {
          projectId, mode, controlUrl, launchUrl, previewOrigin, l2PreviewOrigin: l2PreviewOrigin ?? null, revision, ports,
        })
      }
      case 'sitebrew_compile': {
        const { ir: current, manifest: built } = registry.readProject(projectRoot)
        if (!built.compilation && current?.candidates && current.selectedCandidate === undefined && args.acceptDefaultCandidate !== true) {
          return { ok: false, summary: 'No candidate has been picked yet.', nextAction: 'pick_candidate', data: { candidates: Object.keys(current.candidates) },
            blockers: [{ code: 'CANDIDATE_NOT_CHOSEN', fix: 'Ask the owner which of the three candidates to build. They pick in Studio (sitebrew_studio_open, mode compare), ' +
              'or you save the answer with sitebrew_revise mode L1 and payload { patch: { selectedCandidate: "a" | "b" | "c" } }, then compile the next revision. ' +
              'Only when the owner says to build the first one as it is, pass acceptDefaultCandidate true.' }] }
        }
        const options = { ...args, projectRoot, projectId, registry, env: context.env, nodeVersion: context.nodeVersion }
        options.hostedFonts = await prepareHostedFonts({ ...options, fetchImpl: context.fontFetch })
        const apply = args.launchAddons?.length && (args.applyLaunchAddon || args.launchFactoryDir || args.launchBundle)
        const result = apply && args.outputMode === 'server'
          ? await applyLaunchAddon({ ...options, requestImpl: context.requestImpl, lookupImpl: context.lookupImpl,
            smokeRunner: context.smokeRunner })
          : compileSiteToNextjs(options)
        if (result.ok && studio) notifyRevision(registry.readProject(projectRoot))
        return result
      }
      case 'sitebrew_deploy_prepare': {
        const result = prepareDeploy({ ...args, projectRoot, projectId, registry, env: context.env })
        if (result.ok) {
          writeTurnReceipt(projectRoot, context, args.expectedRevision)
          studio?.refresh('approval', {})
        }
        return result
      }
      case 'sitebrew_deploy_execute': {
        const result = await executeDeploy({ ...context.deploy, projectRoot, projectId, approvalId: args.approvalId,
          confirmation: args, retryUnresolved: args.retryUnresolved === true, registry, env: context.env, session: context.deploySession })
        writeTurnReceipt(projectRoot, context, result.data?.expectedRevision ?? null)
        studio?.refresh('approval', {})
        return result
      }
      default: return failure('UNKNOWN_TOOL', 'Unknown Sitebrew tool.')
    }
  } catch (error) {
    if (typeof error.code === 'string' && /^[A-Z][A-Z0-9_]+$/.test(error.code) && !/^E[A-Z0-9]+$/.test(error.code)) {
      return failure(error.code, error.message, error.details ?? null)
    }
    if (process.env.SITEBREW_DEBUG === '1') process.stderr.write(String(error.stack ?? error) + '\n')
    return failure('OPERATION_FAILED', 'The project operation failed.')
  }
}
