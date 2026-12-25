// What an agent reads after compose or revise. The saved project model (data.ir), the candidate views and the full gate tables
// are the same facts the verdicts already summarise, and together they were 150 to 360 KB per answer. Even trimmed, an answer can be cut in the
// middle by the host (a terminal shows about 30 KB), so the verdict comes first and the long lists last: whatever is cut is the least needed part.
// SITEBREW_FULL_RESULT=1 returns the unabridged answer (tests, tooling).
const OMITTED = ['ir', 'candidates', 'truthByCandidate', 'tokenDeltaMetrics']
const FIRST = ['verdict', 'projectId', 'revision', 'qaReport', 'designBlockers', 'adoptionReport', 'inputReport', 'ownerDecisions', 'timezoneToConfirm', 'missingMediaSlots', 'designFolder', 'truthGate']
const LAST = ['awaitingOwner', 'screenshots']
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

// The same sentence list without its repeats: `sentences` is high plus low, and `shown` only matters where it differs from the sentence.
const compactAwaiting = (entries) => entries.map(({ sentences, shown, ...rest }) => {
  const known = (rest.high?.length ?? 0) + (rest.low?.length ?? 0)
  const differing = Object.fromEntries(Object.entries(shown ?? {}).filter(([sentence, text]) => sentence !== text))
  return { ...rest, ...(Array.isArray(sentences) && sentences.length !== known ? { sentences } : {}), ...(Object.keys(differing).length ? { shown: differing } : {}) }
})
// A picture is found by its path; the name already says candidate, page and size.
const compactShots = ({ files, ...rest }) => ({ ...rest, ...(Array.isArray(files) ? { files: files.map(({ candidate, route, view, path }) => ({ candidate, route, view, path })) } : {}) })

function verdictOf(data, qa) {
  const counts = {}
  for (const { gate, code } of qa.blockingReasons ?? []) counts[gate + ':' + code] = (counts[gate + ':' + code] ?? 0) + 1
  const waiting = Object.values(data.ownerDecisions ?? {}).reduce((sum, { total = 0 }) => sum + total, 0)
  return { revision: data.revision, ...(data.qaReport ? { qaStatus: qa.status, gates: qa.gatesPassed + '/' + qa.gatesTotal, blocking: counts } : {}),
    ...(data.awaitingOwner ? { ownerDecisions: waiting } : {}), ...(data.screenshots?.files ? { pictures: data.screenshots.files.length } : {}),
    ...(qa.standIns?.onlyThingLeft ? { onlyThingLeft: 'sample value(s) the owner gave; see qaReport.standIns' } : {}) }
}

export function agentView(result, env = process.env) {
  if (env.SITEBREW_FULL_RESULT === '1' || !isRecord(result?.data) || !isRecord(result.data.ir)) return result
  const { ir, candidates, truthByCandidate, ...data } = result.data
  delete data.tokenDeltaMetrics
  // The gate tables keep their verdicts (one word per gate) and the owner list keeps its place as a pointer, so what the skills name still resolves.
  const { hardGates, awaitingOwner, ...qa } = data.qaReport ?? {}
  if (hardGates) qa.hardGates = Object.fromEntries(Object.entries(hardGates).map(([gate, outcome]) => [gate, outcome?.status]))
  if (awaitingOwner) qa.awaitingOwner = { count: awaitingOwner.length, sameAs: 'data.awaitingOwner' }
  const designed = Object.fromEntries(Object.entries(ir.candidates ?? {}).filter(([, candidate]) => candidate?.design)
    .map(([id, candidate]) => [id, { concept: candidate.design.concept, pages: Object.keys(candidate.design.pages ?? {}) }]))
  const pool = {
    ...data,
    ...(data.qaReport ? { qaReport: qa } : {}),
    ...(Array.isArray(data.awaitingOwner) ? { awaitingOwner: compactAwaiting(data.awaitingOwner) } : {}),
    ...(isRecord(data.screenshots) ? { screenshots: compactShots(data.screenshots) } : {}),
    verdict: verdictOf(data, qa),
    project: {
      locale: ir.locale, brand: ir.brand?.name, selectedCandidate: ir.selectedCandidate, verifiedFacts: ir.verifiedFacts,
      pages: (ir.pages ?? []).map(({ id, route, title }) => ({ id, route, title })),
      ...(Object.keys(designed).length ? { designed } : {}),
    },
    ...(truthByCandidate ? { truthWarnings: Object.fromEntries(Object.entries(truthByCandidate)
      .filter(([, truth]) => truth?.warnings?.length).map(([id, truth]) => [id, truth.warnings])) } : {}),
    omitted: { fields: OMITTED, why: 'the saved model and the full gate tables repeat the verdicts above; set SITEBREW_FULL_RESULT=1 to get them' },
  }
  const order = [...FIRST, ...Object.keys(pool).filter((key) => !FIRST.includes(key) && !LAST.includes(key)), ...LAST].filter((key) => key in pool)
  const { ok, summary, nextAction, blockers, data: _data, ...others } = result
  return { ok, summary, nextAction, blockers, ...others, data: Object.fromEntries(order.map((key) => [key, pool[key]])) }
}
