// What an agent reads after compose or revise. The saved project model (data.ir), the candidate views and the full gate tables
// are the same facts the verdicts already summarise, and together they were 150 to 360 KB per answer: tens of thousands of
// tokens the agent had to take in again after every revise. The verdicts, blockers, owner decisions and pictures stay whole.
// SITEBREW_FULL_RESULT=1 returns the unabridged answer (tests, tooling).
const OMITTED = ['ir', 'candidates', 'truthByCandidate', 'tokenDeltaMetrics']
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

export function agentView(result, env = process.env) {
  if (env.SITEBREW_FULL_RESULT === '1' || !isRecord(result?.data) || !isRecord(result.data.ir)) return result
  const { ir, candidates, truthByCandidate, ...data } = result.data
  delete data.tokenDeltaMetrics
  // The gate tables keep their verdicts (one word per gate) and the owner list keeps its place as a pointer, so what the skills name still resolves.
  const { hardGates, awaitingOwner, ...qa } = data.qaReport ?? {}
  if (hardGates) qa.hardGates = Object.fromEntries(Object.entries(hardGates).map(([gate, result]) => [gate, result?.status]))
  if (awaitingOwner) qa.awaitingOwner = { count: awaitingOwner.length, sameAs: 'data.awaitingOwner' }
  const designed = Object.fromEntries(Object.entries(ir.candidates ?? {}).filter(([, candidate]) => candidate?.design)
    .map(([id, candidate]) => [id, { concept: candidate.design.concept, pages: Object.keys(candidate.design.pages ?? {}) }]))
  return {
    ...result,
    data: {
      ...data,
      ...(data.qaReport ? { qaReport: qa } : {}),
      project: {
        locale: ir.locale, brand: ir.brand?.name, selectedCandidate: ir.selectedCandidate, verifiedFacts: ir.verifiedFacts,
        pages: (ir.pages ?? []).map(({ id, route, title }) => ({ id, route, title })),
        ...(Object.keys(designed).length ? { designed } : {}),
      },
      ...(truthByCandidate ? { truthWarnings: Object.fromEntries(Object.entries(truthByCandidate)
        .filter(([, truth]) => truth?.warnings?.length).map(([id, truth]) => [id, truth.warnings])) } : {}),
      omitted: { fields: OMITTED, why: 'the saved model and the full gate tables repeat the verdicts above; set SITEBREW_FULL_RESULT=1 to get them' },
    },
  }
}
