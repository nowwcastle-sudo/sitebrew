// A sample address or phone number the owner gave ("hello@bakery.example") blocks publishing on purpose. When that is the only
// thing blocking, say so in plain words, so nobody hunts for a defect that is not there.
const STAND_IN_CODES = new Set(['TRUTH_PLACEHOLDER_TEXT', 'PLACEHOLDER_TEXT'])
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

const valueAt = (ir, path) => {
  const [root, ...rest] = String(path).split('.')
  if (root === 'facts') return typeof ir?.verifiedFacts?.[rest.join('.')] === 'string' ? ir.verifiedFacts[rest.join('.')] : undefined
  return undefined
}

export function standInsOnly(blockingReasons, ir) {
  if (!blockingReasons?.length || !blockingReasons.every(({ code }) => STAND_IN_CODES.has(code))) return undefined
  const values = new Set()
  for (const reason of blockingReasons) {
    for (const found of Array.isArray(reason.found) ? reason.found : []) {
      const value = isRecord(found) ? valueAt(ir, found.path) : undefined
      if (value) values.add(value)
    }
  }
  return {
    onlyThingLeft: true,
    values: [...values],
    publishing: 'blocked until the owner replaces these with real values; preview and Studio work meanwhile',
    note: 'Nothing else is blocking. ' + (values.size ? `The only things left are the sample value${values.size > 1 ? 's' : ''} the owner gave (${[...values].join(', ')}). ` : 'The only things left are sample values the owner gave. ') +
      `Keep ${values.size > 1 ? 'them' : 'it'} as given, tell the owner to replace ${values.size > 1 ? 'them' : 'it'} before publishing (one verifiedFacts revise reaches every candidate), and do not invent a real value. There is no defect to fix.`,
  }
}
