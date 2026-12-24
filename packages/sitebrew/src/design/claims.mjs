// Finds promises and figures an agent wrote into a design that the owner never gave. Literal text only:
// text that comes from {{bindings}} is the owner's own value and is not audited here.
const RISK = [
  '결제', '카드', '현금', '배송', '택배', '환불', '교환', '보증', '보장', '무료', '최저가', '인증', '수상', '1위', '무첨가', '유기농',
  '알레르기', '할인', '쿠폰', '예약금', '픽업', '마감', '당일', '포장', '주차', '와이파이', '반려',
  'refund', 'guarantee', 'warranty', 'free ', 'certified', 'award', 'organic', 'delivery', 'shipping', 'discount', 'coupon', 'deposit',
  'insured', 'licensed', 'best price', 'cheapest', 'no hidden', 'same-day', 'parking', 'wifi', 'pet-friendly', 'allerg',
]
const FIGURES = /\d{1,2}[:시]\d{0,2}|\d[\d,.]*\s*(?:원|%|명|개|분|시간|km|m|kg|g|ml|년|am|pm|a\.m\.|p\.m\.|min|hours?|years?|\$|usd|won)|[$₩€]\s*\d[\d,.]*|\d{3,}/gi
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
