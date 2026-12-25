// A dry run saves nothing, but the agent still needs the same verdict a real compose would give about a drawn page.
// This measures only the candidates that carry an agent-written design, in a real browser, and reports the blocking reasons.
import { CANDIDATE_IDS } from '../core/ir.mjs'
import { evaluateHardGates } from './gates.mjs'
import { renderCandidates, scoreDraft } from './self-heal.mjs'
import { runBrowserSmoke } from './smoke.mjs'

export async function previewDesignQa({ ir, env, chromePath }) {
  const ids = CANDIDATE_IDS.filter((id) => ir.candidates?.[id]?.design)
  if (!ids.length) return undefined
  const all = renderCandidates(ir)
  const renderedByCandidate = Object.fromEntries(ids.map((id) => [id, all[id]]))
  const pages = Object.values(renderedByCandidate).flat().map(({ html }) => html)
  const browserResult = await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: pages, 768: pages, 375: pages } })
  const scored = scoreDraft({ ir, renderedByCandidate, browserResult, env, candidateIds: ids })
  const { status, blockingReasons, hardGates } = scored
  return {
    status, measuredCandidates: ids, blockingReasons,
    browser: browserResult.status,
    ...(hardGates.truthGate.awaitingOwner.length ? { awaitingOwner: hardGates.truthGate.awaitingOwner } : {}),
    note: browserResult.status === 'unmeasured'
      ? 'The browser measurement did not run (no browser found or it timed out), so overflow, contrast and first-screen checks were not made. A real compose runs them.'
      : 'Same checks as a real compose, on the candidates you drew only. Fix these before composing; nothing was saved.',
  }
}
