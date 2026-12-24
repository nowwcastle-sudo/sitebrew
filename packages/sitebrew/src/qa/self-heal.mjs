import { CANDIDATE_IDS, resolveCandidate } from '../core/ir.mjs'
import { generateCandidateDeltas } from '../core/grammar.mjs'
import { resolveDesignTokens } from '../core/tokens.mjs'
import { splitOwnerPending } from '../core/truth.mjs'
import { renderPreviewHtml } from '../studio/shell.mjs'
import { evaluateHardGates, themeContrast } from './gates.mjs'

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

export function runSelfHeal({ ir: original, renderedByCandidate, browserResult, env, outputTarget, strictExport }) {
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
    // Agent-written designs are not recipes: regenerating recipe axes cannot make them more different.
    const designed = (id) => Boolean(ir.candidates?.[id]?.design)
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
    for (const id of ids.filter((id) => !designed(id))) {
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
          // Keep the other mode and every passing pair. Replace the failed pair with proven recipe colors.
          colors[mode] = { ...colors[mode], [ink]: defaults[mode][ink], [surface]: defaults[mode][surface] }
        }
        if (ir.candidates) {
          const patch = ir.candidates[id].brandOverrides ?? {}
          ir.candidates[id].brandOverrides = { ...patch, colors }
        } else ir.brand.colors = colors
        fixes.push({ code: 'CONTRAST', candidateId: id })
      }
      if (hardGates.antiSlop.issues.some((item) => item.code === 'KOREAN_KEEP_ALL' && item.candidateId === id)) {
        fixes.push({ code: 'KOREAN_KEEP_ALL', candidateId: id })
      }
      if (hardGates.a11y.issues.some((item) => item.code === 'H1_COUNT' && item.candidateId === id)) {
        fixes.push({ code: 'H1_GRAMMAR', candidateId: id })
      }
    }
    if (!fixes.length) break
    if (fixes.some(({ code }) => code === 'H1_GRAMMAR')) normalizeHeadings(ir)
    passesRun++
    fixesApplied.push(...fixes)
    rendered = renderCandidates(ir)
    browser = undefined
    hardGates = evaluate()
  }
  return { ir, renderedByCandidate: rendered, ...scoreDraft({ hardGates }),
    passesRun, fixesApplied }
}
