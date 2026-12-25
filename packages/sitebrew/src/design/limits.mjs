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

// A sentence that only denies: every risky word in it sits inside a negation ("We do not guarantee results"), it has no figure and
// no rule for the visitor. It promises nothing, so it is no promise to audit and no important sentence for the owner.
export function onlyDenies(sentence, risky, procedure) {
  const lower = String(sentence).toLowerCase()
  const words = risky.filter((word) => lower.includes(word))
  return words.length > 0 && !/\d/.test(sentence) && !procedure.test(withoutNegationWords(sentence)) &&
    words.every((word) => occurrences(sentence, word).every(Boolean))
}
