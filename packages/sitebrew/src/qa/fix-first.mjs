const OWNER_GATED = new Set(['TRUTH_PLACEHOLDER_TEXT', 'PLACEHOLDER_TEXT'])
const where = (reason) => [reason.candidateId ?? reason.samples?.[0]?.scope, reason.route, reason.width ? reason.width + 'px' : null].filter(Boolean).join(' ')
const sample = (reason) => {
  const first = reason.samples?.[0]
  if (!first) return ''
  const text = first.text ?? first.label ?? first.a ?? ''
  return [text && `"${String(text).slice(0, 30)}"`, first.by && `under ${first.by}`, first.b && `over "${String(first.b).slice(0, 24)}"`, first.ratio && `contrast ${first.ratio}`].filter(Boolean).join(' ')
}

export function orderBlockers(reasons = []) {
  const list = Array.isArray(reasons) ? reasons : []
  const fixable = list.filter((reason) => !OWNER_GATED.has(reason.code))
  const ordered = [...fixable, ...list.filter((reason) => OWNER_GATED.has(reason.code))]
  const byCode = new Map()
  for (const reason of fixable) {
    const entry = byCode.get(reason.code) ?? { code: reason.code, where: [], sample: sample(reason) }
    const place = where(reason)
    if (place && !entry.where.includes(place)) entry.where.push(place)
    byCode.set(reason.code, entry)
  }
  const fixFirst = [...byCode.values()].map((entry) => ({ ...entry, where: entry.where.slice(0, 6) }))
  const line = fixFirst.length
    ? ' Fix first (the rest waits for the owner): ' + fixFirst.map(({ code, where: places, sample: text }) => `${code}${places.length ? ' (' + places.slice(0, 3).join('; ') + ')' : ''}${text ? ' ' + text : ''}`).join(', ') + '.'
    : ''
  return { ordered, fixFirst, line }
}

export function measuredByCandidate(blockingReasons = []) {
  const out = {}
  for (const reason of blockingReasons) {
    if (/^(?:DESIGN_|TRUTH_|PLACEHOLDER_)/.test(reason.code)) continue
    const scopes = [...new Set((reason.samples ?? []).map((item) => item?.scope).filter(Boolean))]
    for (const scope of scopes.length ? scopes : ['page']) {
      out[scope] ??= {}
      out[scope][reason.code] = (out[scope][reason.code] ?? 0) + 1
    }
  }
  return out
}
