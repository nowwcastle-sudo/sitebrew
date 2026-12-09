import { CANDIDATE_IDS, resolveCandidate } from '../core/ir.mjs'
import { generateCandidateDeltas } from '../core/grammar.mjs'
import { resolveDesignTokens } from '../core/tokens.mjs'
import { renderPreviewHtml } from '../studio/shell.mjs'
import { inspectAiSlop } from './ai-slop.mjs'
import { evaluateHardGates, htmlBody, htmlText, renderedPages, themeContrast } from './gates.mjs'

export function renderCandidates(ir) {
  const ids = ir.candidates ? CANDIDATE_IDS : [ir.selectedCandidate ?? 'a']
  return Object.fromEntries(ids.map((id) => {
    const { pages, sections } = resolveCandidate(ir, id)
    return [id, pages.map(({ route, sectionIds }) => ({
      route, sections: sectionIds.map((key) => sections[key]), html: renderPreviewHtml(ir, { candidateId: id, route }),
    }))]
  }))
}

function scoreCandidate(ir, id, rendered, hardGates) {
  const pages = renderedPages(rendered)
  const view = resolveCandidate(ir, id)
  const slop = pages.map((page, i) => inspectAiSlop({ ...page, locale: ir.locale,
    sections: page.sections ?? (view.pages[i]?.sectionIds ?? []).map((key) => view.sections[key]) }))
  const all = (predicate) => pages.length > 0 && pages.every(predicate)
  const clarity = all(({ html }) => {
    const title = /<h1\b[^>]*>([^]*?)<\/h1\s*>/i.exec(htmlBody(html))?.[1]
    return title && htmlText(title).length > 0 && htmlText(title).length <= 90
  })
  const rhythm = slop.every(({ consecutiveCardGrids }) => !consecutiveCardGrids) &&
    pages.every(({ sections }) => !sections || sections.length <= 2 ||
      new Set(sections.map(({ componentId }) => componentId)).size / sections.length >= 0.5)
  const contrast = themeContrast(resolveDesignTokens(view)).every(({ ratio, minimum }) => ratio !== null && ratio >= minimum)
  const axes = {
    clarity5s: clarity ? 15 : 0,
    visualRhythm: pages.length && rhythm ? 15 : 0,
    contrast: contrast ? 15 : 0,
    koreanTypography: pages.length && slop.every(({ keepAllMissing }) => !keepAllMissing) ? 15 : 0,
    mobileRoom: hardGates.mobileOverflow.status === 'pass' ? 15 : 0,
    brandConsistency: all(({ html }) => htmlText(html).includes(view.brand.name)) ? 15 : 0,
    aiSlopZero: pages.length && slop.every(({ clean }) => clean) ? 10 : 0,
  }
  return { axes, slop }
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

export function scoreDraft({ ir, renderedByCandidate, browserResult, env,
  hardGates = evaluateHardGates({ ir, renderedByCandidate, browserResult, env }) }) {
  const ids = ir.candidates ? CANDIDATE_IDS : [ir.selectedCandidate ?? 'a']
  const byCandidate = Object.fromEntries(ids.map((id) => [id, scoreCandidate(ir, id, renderedByCandidate[id], hardGates)]))
  const axes = Object.fromEntries(Object.keys(byCandidate[ids[0]].axes).map((key) => [key,
    Math.min(...ids.map((id) => byCandidate[id].axes[key]))]))
  const score = Object.values(axes).reduce((sum, value) => sum + value, 0)
  const gates = Object.values(hardGates)
  const status = gates.some((gate) => gate.status === 'fail') ? 'blocked'
    : gates.some((gate) => gate.status === 'unmeasured') ? 'unchecked' : score >= 90 ? 'pass' : 'blocked'
  return { status, score, axes, hardGates, byCandidate }
}

export function runSelfHeal({ ir: original, renderedByCandidate, browserResult, env }) {
  const ir = structuredClone(original)
  let rendered = renderedByCandidate ?? renderCandidates(ir)
  let browser = browserResult
  const fixesApplied = []
  let passesRun = 0
  const evaluate = () => evaluateHardGates({ ir, renderedByCandidate: rendered, browserResult: browser, env })
  let hardGates = evaluate()
  const ids = ir.candidates ? CANDIDATE_IDS : [ir.selectedCandidate ?? 'a']
  for (let pass = 0; pass < 2; pass++) {
    const fixes = []
    if (hardGates.candidateDistance.status === 'fail') {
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
      if (candidates) ir.candidates = candidates
      fixes.push({ code: 'CANDIDATE_GRAMMAR' })
    }
    for (const id of ids) {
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
      if (renderedPages(rendered[id]).some(({ css }) => inspectAiSlop({ css, locale: ir.locale }).keepAllMissing)) {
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
  return { ir, renderedByCandidate: rendered, ...scoreDraft({ ir, renderedByCandidate: rendered, hardGates }),
    passesRun, fixesApplied }
}
