// Finds promises and figures an agent wrote into a design that the owner never gave. Literal text only:
// text that comes from {{bindings}} is the owner's own value and is not audited here.
const RISK = [
  '결제', '카드', '현금', '배송', '택배', '환불', '교환', '보증', '보장', '무료', '최저가', '인증', '수상', '1위', '무첨가', '유기농',
  '알레르기', '할인', '쿠폰', '예약금', '픽업', '당일', '포장', '주차', '와이파이', '반려',
  'refund', 'guarantee', 'warranty', 'free delivery', 'free shipping', 'free trial', 'free consultation', 'free quote', 'free estimate', 'free parking', 'free wifi', 'free class', 'free of charge', 'for free', 'complimentary', 'certified', 'award', 'organic', 'delivery', 'shipping', 'discount', 'coupon', 'deposit',
  'insured', 'licensed', 'best price', 'cheapest', 'no hidden', 'same-day', 'parking', 'wifi', 'pet-friendly', 'allerg',
]
const FIGURES = /\d{1,2}[:시]\d{0,2}|\d[\d,.]*\s*(?:원|%|명|개|분|시간|년|(?:km|m|kg|g|ml|am|pm|a\.m\.|p\.m\.|min|hours?|years?|usd|won)(?![a-z])|\$)|[$₩€]\s*\d[\d,.]*|\d{3,}/gi
const norm = (text) => String(text).toLowerCase().replace(/[,\s]/g, '')

// Numbers as whole tokens, so "30" is not found inside "20:30", and 18:00 may be written "6시" (12-hour clock).
const numbersIn = (text) => [...String(text).replace(/(\d),(?=\d{3}\b)/g, '$1').matchAll(/\d+(?:\.\d+)?/g)].map(([value]) => String(Number(value)))
function numberSet(corpus) {
  const set = new Set(numbersIn(corpus))
  for (const [, hour] of corpus.matchAll(/(\d{1,2})\s*:\s*\d{2}/g)) set.add(String(Number(hour) % 12 || 12))
  return set
}

const TIME_UNIT = /^(?:시|분|시간|:|am|pm|a\.m\.|p\.m\.|min|hours?|년|years?)?$/
// A figure counts as stated when the owner gave the same number in the same unit ("20%" is not "20:30").
function stated(figure, raw, numbers) {
  const clean = raw.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1')
  const symbol = /^[$₩€]/.exec(figure.trim())?.[0]
  const unit = figure.toLowerCase().replace(/[\d\s,.$₩€]/g, '')
  const tokens = numbersIn(figure)
  if (!symbol && TIME_UNIT.test(unit)) return tokens.every((value) => numbers.has(value))
  const [value] = tokens
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(symbol ? escape(symbol) + '\\s*' + value + '(?!\\d)' : '(?<!\\d)' + value + '\\s*' + escape(unit)).test(clean)
}

function corpusOf(value, out = []) {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) value.forEach((item) => corpusOf(item, out))
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => corpusOf(item, out))
  return out
}

export function literalTexts(tree) {
  const texts = []
  const walk = (node) => {
    if (typeof node === 'string') { const literal = node.replace(/\{\{[^}]*\}\}/g, ' ').trim(); if (literal) texts.push(literal) }
    else {
      for (const key of ['alt', 'title', 'aria-label', 'placeholder']) {
        const value = node.attributes?.[key]
        if (typeof value === 'string') { const literal = value.replace(/\{\{[^}]*\}\}/g, ' ').trim(); if (literal) texts.push(literal) }
      }
      node.children.forEach(walk)
    }
  }
  tree.forEach(walk)
  return texts
}

// brief: everything the owner supplied (facts, section copy, brand, page titles, forms).
export function auditDesignClaims(tree, brief) {
  const raw = corpusOf(brief).join(' ')
  const corpus = norm(raw)
  const numbers = numberSet(raw)
  const findings = []
  const seen = new Set()
  for (const text of literalTexts(tree)) {
    for (const [figure] of text.matchAll(FIGURES)) {
      const key = 'f:' + norm(figure)
      if (!seen.has(key) && !stated(figure, raw, numbers)) {
        seen.add(key)
        findings.push({ code: 'DESIGN_FIGURE_NOT_IN_BRIEF', text: figure.trim(), context: text.slice(0, 80) })
      }
    }
    const lower = text.toLowerCase()
    for (const phrase of RISK) {
      const key = 'p:' + phrase
      if (lower.includes(phrase) && !seen.has(key) && !corpus.includes(norm(phrase))) {
        seen.add(key)
        findings.push({ code: 'DESIGN_PROMISE_NOT_IN_BRIEF', text: phrase.trim(), context: text.slice(0, 80) })
      }
    }
  }
  return findings
}

// Sentences the designer wrote that share little with anything the owner said. Not an error: description is allowed.
// But a policy or promise in ordinary words ("call first", "we reply the same day") looks exactly like this, so the
// owner gets the list to read. Compared by Korean letter pairs and Latin words, ignoring bound values.
const tokensOf = (text) => {
  const lower = String(text).toLowerCase()
  const pairs = [...lower.matchAll(/[가-힣]+/g)].flatMap(([run]) => run.length === 1 ? [run] : [...run].slice(1).map((char, at) => run[at] + char))
  const words = (lower.match(/[a-z]{3,}/g) ?? []).map((word) => word.replace(/(?:ing|ed|es|s)$/, ''))
  return [...pairs, ...words]
}
// Words that turn a sentence into a rule for the visitor or a promise by the business. Reusing the owner's vocabulary in a
// new order ("call first" from "call to confirm") passes the overlap test, so these are checked on their own.
const PROCEDURE = /먼저|꼭|반드시|미리|항상|언제나|즉시|바로|무조건|당일|\b(?:first|always|never|must|immediately|same[- ]day|guarantee[sd]?|promise[sd]?|within|only)\b/i
const letters = (text) => String(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

export function addedSentences(tree, brief, { limit = 12 } = {}) {
  const corpusText = letters(corpusOf(brief).join(' '))
  const known = new Set(tokensOf(corpusOf(brief).join(' ')))
  const found = []
  for (const text of literalTexts(tree)) {
    for (const sentence of text.split(/(?<=[.!?。])\s+|\n/).map((part) => part.trim()).filter(Boolean)) {
      const tokens = tokensOf(sentence)
      if (tokens.length >= 3 && PROCEDURE.test(sentence) && !corpusText.includes(letters(sentence).replace(/[.!?。]+$/, '')) && !found.includes(sentence)) { found.push(sentence); continue }
      // Short labels and headings are not statements; a full sentence (or a long line) is.
      if (tokens.length < 4 || (tokens.length < 8 && !/[.!?。]$/.test(sentence))) continue
      const shared = tokens.filter((token) => known.has(token)).length / tokens.length
      if (shared < 0.55 && !found.includes(sentence)) found.push(sentence)
    }
  }
  return found.slice(0, limit)
}

// What a wrong sentence could cost the owner. High: a rule, promise, risky word or any figure. Low: plain wording of the business.
export function sentenceRisk(sentence) {
  const lower = String(sentence).toLowerCase()
  return PROCEDURE.test(sentence) || /\d/.test(sentence) || RISK.some((word) => lower.includes(word)) ? 'high' : 'low'
}
