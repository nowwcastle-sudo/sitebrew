// A limit the owner set ("Please do not promise refunds") may be said again by the designer in the business's own voice
// ("We do not promise refunds"). That sentence promises nothing: it repeats a refusal. It is told apart from a real claim by
// two checks that need no judgement: every risky word in it sits inside a negation, and the owner negated the same word.
const NEGATION = /\b(?:do(?:es)? not|don't|doesn't|cannot|can't|won't|will not|never|no|not(?!\s+only)|without|nor)\b|않|없|못|말아|금지|불가|아닙니다|아니에요|아니예요/i
// Korean puts the negation after the word ("환불은 약속하지 않아요"), English before it ("do not promise refunds").
const negatedAt = (text, at, length, word) => /[가-힣]/.test(word)
  ? NEGATION.test(text.slice(at + length, at + length + 30)) : NEGATION.test(text.slice(Math.max(0, at - 40), at))

// Every place `word` occurs in `text`, and whether each one is negated.
export function occurrences(text, word) {
  const lower = String(text).toLowerCase()
  const found = []
  for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + word.length)) {
    found.push(negatedAt(lower, at, word.length, word))
  }
  return found
}

// "never", "promise" and "guarantee" are the refusal itself here, not a rule: every risky word was already shown to sit inside a negation.
export const withoutNegationWords = (sentence) => String(sentence).replace(/\b(?:never|no|promise[sd]?|guarantee[sd]?)\b/gi, 'not')

export function restatesOwnerLimit(sentence, risky, ownerText, procedure) {
  const lower = String(sentence).toLowerCase()
  const words = risky.filter((word) => lower.includes(word))
  if (!words.length || /\d/.test(sentence) || procedure.test(withoutNegationWords(sentence))) return false
  return words.every((word) => occurrences(sentence, word).every(Boolean) && occurrences(ownerText, word).some(Boolean))
}

// Only the refusal to promise a result is harmless: "we do not guarantee results", "결과를 보장하지 않아요". A denial about a refund, a warranty,
// price, privacy, parking, delivery or treatment ("we do not give refunds", "no warranty", "we never share your data") states a policy the
// owner must confirm, so it stays an important sentence.
export const ASSURANCE_WORDS = ['guarantee', '보장']
const RESULT_DENIAL = new RegExp([
  "\\b(?:do not|don't|cannot|can't|won't|will not|never)\\b[^.!?]{0,20}\\b(?:guarantee|promise)\\w*[^.!?]{0,30}\\b(?:results?|outcomes?|savings?|success|cure|recovery)\\b",
  '(?:결과|효과|성공|절세|완치|회복)[^.。!?]{0,14}(?:보장|약속)(?:하지\\s*않|드리지\\s*않|할\\s*수\\s*없)',
].join('|'), 'i')
export function onlyDenies(sentence, risky, procedure) {
  const lower = String(sentence).toLowerCase()
  const words = risky.filter((word) => lower.includes(word))
  if (/\d/.test(sentence)) return false
  if (words.length === 0) return RESULT_DENIAL.test(sentence) && !/\b(?:refund|warranty|free|charge|fee)\b/i.test(sentence)
  return words.every((word) => ASSURANCE_WORDS.includes(word)) && !procedure.test(withoutNegationWords(sentence)) &&
    words.every((word) => occurrences(sentence, word).every(Boolean))
}
