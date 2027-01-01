import { nodesOf, textsOf } from './tree.mjs'

export const TRUST_TRADES = new Set(['care', 'professional'])

const NOT_A_BOOKING = new RegExp([
  '(?:예약|접수|수임|계약|확정|상담)[^.。!?]{0,16}(?:되지|아니|아닙|않)',
  '(?:정해|잡히|확정)지?[^.。!?]{0,4}지는?\\s*(?:않|아니)',
  "\\b(?:not|n't|never|no)\\b[^.!?]{0,40}\\b(?:book\\w*|appointment|engag\\w*|retain\\w*|confirm\\w*|reserv\\w*|attorney[- ]client|client relationship)\\b",
  '\\b(?:book\\w*|appointment|engag\\w*|retainer|confirmation|reservation)\\b[^.!?]{0,30}\\b(?:not|n\'t)\\b',
].join('|'), 'i')

const NOTE_EXAMPLE = { ko: '양식을 보내도 예약이 확정되지 않아요. 상담을 요청하는 문의일 뿐이에요.', en: 'Sending this form is a request, not a booking or an engagement.' }
export function formConsentIssues(tree, trade, locale) {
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
      detail: 'Say beside the form what sending it does and does not do, for example "' + (/^ko/i.test(locale ?? '') ? NOTE_EXAMPLE.ko : NOTE_EXAMPLE.en) + '" Meaning: it is a request, not a booking or an engagement, and an answer comes through the contact route the owner gave (no promised reply time unless the owner gave one).' })
  }
  return issues
}
