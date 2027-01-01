import { CANDIDATE_IDS, resolveCandidate } from '../core/ir.mjs'
import { generateCandidateDeltas } from '../core/grammar.mjs'
import { ensureSitebrewGitignore } from '../core/project.mjs'
import { atomicWriteFileSafe, lstatIfPresent, readLocalInputFile, resolveSafeWritePath } from '../core/safe-path.mjs'
import { resolveDesignTokens } from '../core/tokens.mjs'
import { splitOwnerPending } from '../core/truth.mjs'
import { renderPreviewHtml } from '../studio/shell.mjs'
import { evaluateHardGates, themeContrast } from './gates.mjs'

const QA_LESSONS_PATH = '.sitebrew/qa-lessons.jsonl'
const QA_LESSONS_MAX = 50

const REMEDIATIONS = {
  H1_COUNT: 'Keep exactly one <h1> per route; demote secondary page headings to <h2>.\nPlace the single <h1> inside the first screen at 1440x900 and 375x812.',
  KOREAN_KEEP_ALL: 'Add body { word-break: keep-all; overflow-wrap: break-word; } for Korean pages.\nAvoid word-break: break-all on headings or body paragraphs.',
  MOBILE_STATIC: 'Add body { overflow-x: clip; } and img, svg, video { max-width: 100%; }.\nEnsure flex/grid children allow shrinking with min-width: 0 at 375px.',
  HORIZONTAL_OVERFLOW: 'Constrain media and wide containers with max-width: 100% and min-width: 0.\nStack multi-column rows below 720px so scrollWidth <= clientWidth at 375px.',
  FOCUS_VISIBLE: 'Provide a visible :focus-visible outline (>= 2px solid) on interactive elements.\nNever set :focus-visible { outline: none } without a high-contrast replacement.',
  LOW_CONTRAST: 'Raise text-to-surface contrast to >= 4.5:1 (>= 3.0:1 for large display text).\nCheck decorative and muted labels against their actual painted background.',
  THIN_PAGE: 'Render all brief facts, services, hours, and FAQ items visibly on the home route.\nReach >= 350 Korean chars (>= 700 Latin chars) using verified owner facts.',
  TEXT_AT_EDGE: 'Add padding-inline: 20px on main and header containers at 375px.\nKeep visible text at least 6px away from viewport edges.',
  TEXT_CRUSHED: 'Give text columns at least 8ch width at 375px by stacking side-by-side rows.\nWrap long labels instead of squeezing prose next to fixed-width blocks.',
  TAP_TARGET_TOO_SMALL: 'Ensure interactive controls and links measure >= 24x24px (>= 44px preferred).\nAdd padding-block or min-height: 24px on inline action links.',
  QA_BLOCKERS_UNRESOLVED: 'Inspect hardBlockers and fix failing QA, Truth, or Design checks with sitebrew_revise.\nCall sitebrew_pins_ack only after the applied revision has zero hard blockers.',
  APPROVAL_NOT_FOUND: 'Call sitebrew_deploy_prepare to mint a 64-hex approvalId for this project.\nAsk the owner to confirm target, visibility, and artifactHash before deploying.',
  APPROVAL_ALREADY_USED: 'Each deployment approval is single-use and was already consumed.\nCall sitebrew_deploy_prepare for a fresh approvalId and confirm with the owner.',
  APPROVAL_EXPIRED: 'This deployment approval expired after 24 hours.\nCall sitebrew_deploy_prepare for a fresh approvalId and re-confirm before deploying.',
  APPROVAL_HASH_MISMATCH: 'Compiled output changed or drifted after approval was prepared.\nRe-run sitebrew_compile if needed, then call sitebrew_deploy_prepare for a new approval.',
  APPROVAL_CONFIRMATION_REQUIRED: 'Pass target, visibility, and artifactHash matching the prepared approval (or confirm in Studio).\nVerify explicit owner approval for external shared-preview or production targets.',
  APPROVAL_CONFIRMATION_MISMATCH: 'Ensure target, visibility, and artifactHash exactly match the prepared approval.\nIf the owner changed target or visibility, call sitebrew_deploy_prepare again.',
  COMPILED_OUTPUT_REQUIRED: 'Compile the current revision with sitebrew_compile before preparing deployment.\nVerify expectedRevision matches manifest.revision.',
  COMPILED_OUTPUT_MISSING: 'One or more compiled files are missing from the project directory.\nRe-run sitebrew_compile at the current revision to restore owned files.',
  FILE_OWNERSHIP_CONFLICT: 'Do not hand-edit Sitebrew-owned compiled files or conflicting deploy config files.\nRe-run sitebrew_compile or move custom code into an isolated L2 module.',
  TARGET_UNSUPPORTED_FOR_SERVER: 'Static targets cannot host outputMode "server" builds.\nRe-compile with outputMode "static" or deploy to vercel, aws, or docker.',
  INVALID_DEPLOY_TARGET: 'Select a supported target from DEPLOY_TARGETS (e.g. cloudflare-workers, vercel, docker).\nMatch target capabilities to the compiled outputMode.',
  INVALID_VISIBILITY: 'Choose a visibility supported by the selected deployment target (local, shared-preview, production).\nCheck target capabilities in deliver/references/targets.md.',
  PROJECT_STATE_INVALID: 'Compiled output references an unmanaged file outside Sitebrew ownership.\nRe-run sitebrew_compile cleanly before calling sitebrew_deploy_prepare.',
  PROJECT_BUSY: 'Another deployment modified .sitebrew/project.json concurrently during execution.\nInspect manifest.lastDeploy and prepare a fresh approval if needed.',
}

const REMEDIATION_CODE_RE = /^(?:TRUTH_|DESIGN_|QA_|APPROVAL_|DEPLOY_|COMPILED_OUTPUT_|FILE_OWNERSHIP_|TARGET_UNSUPPORTED_|INVALID_DEPLOY_TARGET$|INVALID_VISIBILITY$|CLOUDFLARE_|VERCEL_|NETLIFY_|INSTANT_SHARE_|AWS_|DOCKER_|GITHUB_PAGES_|LAUNCH_)/

export function needsCraftRemediation(code) {
  if (typeof code !== 'string') return false
  return Object.hasOwn(REMEDIATIONS, code) || REMEDIATION_CODE_RE.test(code)
}

export function craftRemediationFor(code) {
  if (Object.hasOwn(REMEDIATIONS, code)) return REMEDIATIONS[code]
  const text = String(code ?? '')
  if (text.startsWith('TRUTH_')) {
    return 'Replace unverified claims or placeholders with owner-provided verifiedFacts.\nLeave missing real-required photos empty until the owner supplies user-file media.'
  }
  if (text.startsWith('DESIGN_')) {
    return 'Align design HTML/CSS with bindable facts, allowed catalog fonts, and route parity.\nRun sitebrew_compose_candidates with dryRun: true to verify zero designBlockers.'
  }
  if (text.startsWith('APPROVAL_')) {
    return 'Call sitebrew_deploy_prepare to mint a fresh 64-hex approvalId for the current build.\nConfirm matching target, visibility, and artifactHash with the owner before executing.'
  }
  if (/^(?:DEPLOY_|CLOUDFLARE_|VERCEL_|NETLIFY_|INSTANT_SHARE_|AWS_|DOCKER_|GITHUB_PAGES_|LAUNCH_)/.test(text)) {
    return 'Check provider CLI authentication, required environment variables, and compiled output.\nAfter resolving the blocker, run sitebrew_deploy_prepare for a fresh approval.'
  }
  return 'Inspect qaReport.fixFirst and resolve the failing gate with a minimal L1/design patch.\nRe-verify at 1440px, 768px, and 375px before acknowledging pins or compiling.'
}

export function renderCandidates(ir) {
  const ids = ir.candidates ? CANDIDATE_IDS : [ir.selectedCandidate ?? 'a']
  return Object.fromEntries(ids.map((id) => {
    const { pages, sections } = resolveCandidate(ir, id)
    return [id, pages.map(({ route, sectionIds }) => ({
      route, sections: sectionIds.map((key) => sections[key]), html: renderPreviewHtml(ir, { candidateId: id, route }),
    }))]
  }))
}

function normalizeHeadings(ir) {
  for (const { sectionId, tree } of ir.customModules) {
    const uses = ir.pages.filter(({ sectionIds }) => sectionIds.includes(sectionId))
    let permitH1 = uses.length > 0 && uses.every(({ sectionIds }) => sectionIds[0] === sectionId) &&
      ![ir.globals.headerSectionId, ir.globals.footerSectionId].includes(sectionId)
    const walk = (node) => {
      if (!node || typeof node === 'string') return
      if (node.tag === 'h1') {
        if (!permitH1) node.tag = 'h2'
        permitH1 = false
      }
      node.children?.forEach(walk)
    }
    walk(tree)
  }
}

export function normalizeDesignHtmlHeadings(source) {
  const text = String(source ?? '')
  const pattern = /<!--[\s\S]*?-->|<(?:script|style|svg)\b[^>]*\/\s*>|<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/h1(\s*)>|<h1(?=[\s>/])([^>]*)>/gi
  let seenFirst = false
  let changed = false
  const stack = []
  let cursor = 0
  let out = ''
  let match
  while ((match = pattern.exec(text))) {
    out += text.slice(cursor, match.index)
    cursor = pattern.lastIndex
    const [whole, skippedTag, closeSpace, openRest] = match
    if (whole.startsWith('<!--') || skippedTag !== undefined || /^<(?:script|style|svg)\b/i.test(whole)) {
      out += whole
      continue
    }
    if (closeSpace !== undefined) {
      const tag = stack.pop() ?? (seenFirst ? 'h2' : 'h1')
      if (tag === 'h2') changed = true
      out += `</${tag}${closeSpace}>`
      continue
    }
    const selfClosing = /\/\s*$/.test(openRest)
    if (!seenFirst) {
      seenFirst = true
      if (!selfClosing) stack.push('h1')
      out += whole
    } else {
      changed = true
      if (!selfClosing) stack.push('h2')
      out += `<h2${openRest}>`
    }
  }
  out += text.slice(cursor)
  return { html: out, changed }
}

function healDesignCandidate(ir, id, hardGates, renderedPages = []) {
  const design = ir.candidates ? ir.candidates[id]?.design : ir.design
  if (!design || typeof design !== 'object') return []
  const applied = []
  if (design.pages && typeof design.pages === 'object') {
    let h1Fixed = false
    const nextPages = { ...design.pages }
    for (const [route, html] of Object.entries(design.pages)) {
      if (typeof html !== 'string') continue
      const { html: normalized, changed } = normalizeDesignHtmlHeadings(html)
      if (changed) {
        nextPages[route] = normalized
        h1Fixed = true
      }
    }
    if (h1Fixed) {
      design.pages = nextPages
      applied.push({ code: 'H1_GRAMMAR', candidateId: id })
    }
  }

  let css = String(design.css ?? '')
  const cleanCss = () => css.replace(/\/\*[\s\S]*?\*\//g, '')
  const appendRule = (rule) => { css = css.trim() ? css + '\n' + rule : rule }

  const isKo = /^ko\b/i.test(ir.locale ?? '') ||
    Object.values(design.pages ?? {}).some((html) => /\blang\s*=\s*["']?ko\b/i.test(String(html))) ||
    renderedPages.some((page) => /\blang\s*=\s*["']?ko\b/i.test(String(page?.html ?? ''))) ||
    hardGates.antiSlop.issues.some((item) => item.code === 'KOREAN_KEEP_ALL' && item.candidateId === id)

  if (isKo) {
    const current = cleanCss()
    const rootBadBreakRe = /((?:^|[}\s])(?:html|body|:root|\*)(?:\s*,\s*(?:html|body|:root|\*))*\s*\{[^}]*?)\bword-break\s*:\s*(?:normal|break-all)\b/gi
    const hasRootBadBreak = rootBadBreakRe.test(current)
    const hasKeepAll = /\bword-break\s*:\s*keep-all\b/i.test(current)
    const gateFailed = hardGates.antiSlop.issues.some((item) => item.code === 'KOREAN_KEEP_ALL' && item.candidateId === id)
    if (hasRootBadBreak || !hasKeepAll || gateFailed) {
      if (hasRootBadBreak) {
        css = css.replace(/((?:^|[}\s])(?:html|body|:root|\*)(?:\s*,\s*(?:html|body|:root|\*))*\s*\{[^}]*?)\bword-break\s*:\s*(?:normal|break-all)\b/gi, '$1word-break:keep-all')
      }
      if (!/\bword-break\s*:\s*keep-all\b/i.test(cleanCss())) {
        appendRule('body{word-break:keep-all;overflow-wrap:break-word}')
      }
      applied.push({ code: 'KOREAN_KEEP_ALL', candidateId: id })
    }
  }

  const currentForOverflow = cleanCss()
  const missingOverflowClip = !/\boverflow-x\s*:\s*clip\b/i.test(currentForOverflow) || /\boverflow-x\s*:\s*visible\b/i.test(currentForOverflow)
  const missingMaxWidth = !/\bmax-width\s*:\s*100%\s*(?:;|\}|$)/i.test(currentForOverflow)
  const overflowGateFailed = hardGates.mobileOverflow.issues.some((item) => item.code === 'MOBILE_STATIC' && item.candidateId === id)
  if (missingOverflowClip || missingMaxWidth || overflowGateFailed) {
    if (/\boverflow-x\s*:\s*visible\b/i.test(currentForOverflow)) {
      css = css.replace(/\boverflow-x\s*:\s*visible\b/gi, 'overflow-x:clip')
    }
    if (!/\boverflow-x\s*:\s*clip\b/i.test(cleanCss())) appendRule('body{overflow-x:clip}')
    if (!/\bmax-width\s*:\s*100%\s*(?:;|\}|$)/i.test(cleanCss())) appendRule('img,svg,video{max-width:100%}')
    applied.push({ code: 'OVERFLOW', candidateId: id })
  }

  const currentForFocus = cleanCss()
  const hasFocusOutline = /:focus-visible[^{}]*\{[^{}]*(?:outline|box-shadow)\s*:\s*(?!none\b|0(?:px)?\s*[;}])[^;}\s]/i.test(currentForFocus)
  const focusGateFailed = hardGates.a11y.issues.some((item) => item.code === 'FOCUS_VISIBLE' && item.candidateId === id)
  if (!hasFocusOutline || focusGateFailed) {
    if (/:focus-visible[^{}]*\{[^{}]*outline\s*:\s*(?:none|0(?:px)?)\b/i.test(currentForFocus)) {
      css = css.replace(/(:focus-visible[^{}]*\{[^{}]*)outline\s*:\s*(?:none|0(?:px)?)\b/gi, '$1outline:3px solid currentColor')
    } else {
      appendRule(':focus-visible{outline:3px solid currentColor;outline-offset:2px}')
    }
    applied.push({ code: 'FOCUS_VISIBLE', candidateId: id })
  }

  if (css !== String(design.css ?? '')) design.css = css
  return applied
}

export function scoreDraft({ hardGates, ...options }) {
  hardGates ??= evaluateHardGates(options)
  const gates = Object.entries(hardGates)
  const gatesTotal = gates.length
  const gatesPassed = gates.filter(([, gate]) => gate.status === 'pass').length
  const blockingReasons = gates.flatMap(([gate, result]) => {
    if (result.status !== 'fail') return []
    const issues = gate === 'truthGate' ? Object.entries(result.byCandidate).flatMap(([candidateId, truth]) =>
      splitOwnerPending(truth.blockers).blocking.map((blocker) => ({ candidateId, ...blocker }))) : result.issues
    return issues?.length ? issues.map((item) => ({ gate, ...item })) :
      [{ gate, ...(result.assetIds ? { assetIds: result.assetIds } : {}), ...(result.pairs ? { pairs: result.pairs } : {}) }]
  })
  const status = blockingReasons.length ? 'blocked' : gatesPassed === gatesTotal ? 'pass' : 'unchecked'
  return { status, gatesPassed, gatesTotal, blockingReasons, score: 100 * gatesPassed / gatesTotal, hardGates }
}

export function runSelfHeal({ ir: original, renderedByCandidate, browserResult, env, outputTarget, strictExport, autoFixDesign = true }) {
  const ir = structuredClone(original)
  let rendered = renderedByCandidate ?? renderCandidates(ir)
  let browser = browserResult
  const fixesApplied = []
  let passesRun = 0
  const evaluate = () => evaluateHardGates({ ir, renderedByCandidate: rendered, browserResult: browser, env, outputTarget, strictExport })
  let hardGates = evaluate()
  const ids = ir.candidates ? CANDIDATE_IDS : [ir.selectedCandidate ?? 'a']
  for (let pass = 0; pass < 2; pass++) {
    const fixes = []
    const designed = (id) => Boolean(ir.candidates ? ir.candidates[id]?.design : ir.design)
    if (hardGates.candidateDistance.status === 'fail' && !ids.some(designed)) {
      const preserved = Object.fromEntries(ids.map((id) => {
        const { recipeId, axes, ...rest } = ir.candidates[id]
        return [id, rest]
      }))
      let candidates
      for (const keep of [['a', 'b'], ['a', 'c'], ['a'], []]) {
        try {
          candidates = generateCandidateDeltas({ brief: ir, deltas: { ...preserved,
            ...Object.fromEntries(keep.map((id) => [id, ir.candidates[id]])) } })
          break
        } catch (error) {
          if (error.code !== 'CANDIDATE_DISTANCE' && error.code !== 'INVALID_INPUT') throw error
        }
      }
      if (candidates) {
        ir.candidates = candidates
        fixes.push({ code: 'CANDIDATE_GRAMMAR' })
      }
    }
    for (const id of ids) {
      if (designed(id)) {
        if (autoFixDesign !== false) {
          fixes.push(...healDesignCandidate(ir, id, hardGates, rendered?.[id]))
        }
        continue
      }
      const view = resolveCandidate(ir, id)
      const failures = themeContrast(resolveDesignTokens(view)).filter(({ ratio, minimum }) => ratio === null || ratio < minimum)
      if (failures.length) {
        const defaults = resolveDesignTokens({ ...view, brand: { ...view.brand, colors: {} } })
        const aliases = { fg: 'ink', bg: 'surface', 'card-fg': 'card-foreground',
          buttonFg: 'primary-foreground', buttonBg: 'primary', largeFg: 'ink', largeBg: 'surface' }
        const colors = { ...view.brand.colors }
        for (const { mode, fg, bg } of failures) {
          const ink = aliases[fg] ?? fg
          const surface = aliases[bg] ?? bg
          colors[mode] = { ...colors[mode], [ink]: defaults[mode][ink], [surface]: defaults[mode][surface] }
        }
        if (ir.candidates) {
          const patch = ir.candidates[id].brandOverrides ?? {}
          ir.candidates[id].brandOverrides = { ...patch, colors }
        } else ir.brand.colors = colors
        fixes.push({ code: 'CONTRAST', candidateId: id })
      }
      if (hardGates.antiSlop.issues.some((item) => item.code === 'KOREAN_KEEP_ALL' && item.candidateId === id)) {
        if (!/^ko\b/i.test(ir.locale ?? '')) ir.locale = 'ko'
        fixes.push({ code: 'KOREAN_KEEP_ALL', candidateId: id })
      }
      if (hardGates.a11y.issues.some((item) => item.code === 'H1_COUNT' && item.candidateId === id)) {
        fixes.push({ code: 'H1_GRAMMAR', candidateId: id })
      }
    }
    if (!fixes.length) break
    if (fixes.some(({ code, candidateId }) => code === 'H1_GRAMMAR' && !designed(candidateId))) normalizeHeadings(ir)
    passesRun++
    fixesApplied.push(...fixes)
    rendered = renderCandidates(ir)
    browser = undefined
    hardGates = evaluate()
  }
  return { ir, renderedByCandidate: rendered, ...scoreDraft({ hardGates }),
    passesRun, fixesApplied }
}

export function readQaLessons(projectRoot) {
  if (!projectRoot) return []
  try {
    const file = resolveSafeWritePath(projectRoot, QA_LESSONS_PATH)
    if (!lstatIfPresent(file)?.isFile()) return []
    const text = readLocalInputFile(file, { root: projectRoot, maxBytes: 256 * 1024 }).toString('utf8')
    const entries = []
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed)
        if (parsed && typeof parsed.code === 'string' && typeof parsed.gate === 'string' && Number.isFinite(parsed.count)) {
          entries.push({
            code: parsed.code,
            gate: parsed.gate,
            count: Math.max(1, Math.trunc(parsed.count)),
            lastCandidateId: typeof parsed.lastCandidateId === 'string' ? parsed.lastCandidateId : 'a',
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
          })
        }
      } catch {
        continue
      }
    }
    return entries
  } catch {
    return []
  }
}

export function recordQaLessons(projectRoot, blockingReasons = [], { env = process.env } = {}) {
  if (!projectRoot || !Array.isArray(blockingReasons) || !blockingReasons.length) return []
  const sbDirExists = Boolean(lstatIfPresent(resolveSafeWritePath(projectRoot, '.sitebrew'))?.isDirectory())
  if (!sbDirExists && (env?.CI === '1' || env?.CI === 'true')) return []
  const existing = readQaLessons(projectRoot)
  const byKey = new Map(existing.map((entry) => [entry.gate + ':' + entry.code, { ...entry }]))
  const now = new Date().toISOString()
  let touched = false
  for (const reason of blockingReasons) {
    const code = typeof reason?.code === 'string' ? reason.code : typeof reason?.gate === 'string' ? reason.gate : null
    const gate = typeof reason?.gate === 'string' ? reason.gate : 'qa'
    if (!code) continue
    const key = gate + ':' + code
    const prev = byKey.get(key)
    const candidateId = typeof reason?.candidateId === 'string' ? reason.candidateId
      : (typeof reason?.samples?.[0]?.scope === 'string' ? reason.samples[0].scope : prev?.lastCandidateId ?? 'a')
    byKey.set(key, {
      code,
      gate,
      count: (prev?.count ?? 0) + 1,
      lastCandidateId: candidateId,
      updatedAt: now,
    })
    touched = true
  }
  if (!touched) return existing
  const sorted = [...byKey.values()]
    .sort((a, b) => b.count - a.count || String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, QA_LESSONS_MAX)
  ensureSitebrewGitignore(projectRoot, { env })
  const body = sorted.map((entry) => JSON.stringify(entry)).join('\n') + '\n'
  atomicWriteFileSafe(projectRoot, QA_LESSONS_PATH, body, 'utf8')
  return sorted
}

export function formatQaLessonsWarning(projectRoot) {
  const lessons = readQaLessons(projectRoot)
    .sort((a, b) => b.count - a.count || String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, 3)
  if (!lessons.length) return undefined
  const top = lessons[0]
  const summary = lessons.map((item) => `${item.code} (${item.gate}, x${item.count})`).join(', ')
  return [
    `Recurring QA blockers in this workspace: ${summary}.`,
    ...craftRemediationFor(top.code).split('\n').slice(0, 2),
  ].join('\n')
}
