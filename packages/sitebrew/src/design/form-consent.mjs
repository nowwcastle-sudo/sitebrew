import { nodesOf, textsOf } from './tree.mjs'

// Trades where people hand over sensitive details and decide on trust: clinics and care, advisers (tax, law, finance).
export const TRUST_TRADES = new Set(['care', 'professional'])

// A form that collects a visitor's details at a clinic or an adviser's office needs a consent box, and a sentence that says
// sending it is not a booking or an engagement: what is typed there can be sensitive, and people wait for an answer that was never promised.
const NOT_A_BOOKING = /예약\s*(?:이|은|을)?\s*(?:확정|완료)?\s*(?:되지|이\s*아니|은\s*아니|아닙|아니에요)|확정\s*(?:이|은)\s*아니|not (?:a|an) (?:booking|appointment|engagement|retainer|confirmation)|(?:does|will|do) not (?:book|confirm|create|form|make)|doesn't (?:book|confirm)|no (?:attorney|lawyer)[- ]client|계약이\s*성립되지/i

export function formConsentIssues(tree, trade) {
  if (!TRUST_TRADES.has(trade)) return []
  const forms = nodesOf(tree, (node) => node.tag === 'form' && node.attributes?.['data-sb-form'] === 'contact')
  if (!forms.length) return []
  const issues = []
  if (forms.some((form) => !nodesOf(form.children, (node) => node.tag === 'input' && node.attributes?.type === 'checkbox').length)) {
    issues.push({ code: 'DESIGN_FORM_NO_CONSENT', trade,
      detail: 'The contact form collects personal details but has no consent checkbox. Add <input type="checkbox" name="consent" required> with a label that says what the details are used for. Make the box at least 24 px (width and height 1.5rem) so it passes the tap-target check.' })
  }
  if (!NOT_A_BOOKING.test(textsOf(tree).map(({ text }) => text).join(' '))) {
    issues.push({ code: 'DESIGN_FORM_NO_NOTE', trade,
      detail: 'Say beside the form what sending it does and does not do: it is a request, not a booking or an engagement, and an answer comes through the contact route the owner gave (no promised reply time unless the owner gave one).' })
  }
  return issues
}
