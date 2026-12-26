import { ASSURANCE_WORDS, occurrences, onlyDenies, restatesOwnerLimit } from './limits.mjs'
import { openNowPlan } from './pieces.mjs'

// Finds promises and figures an agent wrote into a design that the owner never gave. Literal text only:
// text that comes from {{bindings}} is the owner's own value and is not audited here.
export const RISK = [
  '결제', '신용카드', '체크카드', '카드결제', '카드 가능', '카드가능', '카드 사용', '카드사용', '카드 받', '카드만', '카드 불가', '현금', '배송', '택배', '환불', '교환', '보증', '보장', '무료', '최저가', '인증', '수상', '1위', '무첨가', '유기농',
  '훈련받', '숙련된', '자격을 갖', '자격을 가진', '검증된', '알레르기', '할인', '쿠폰', '예약금', '픽업', '당일', '포장', '주차', '와이파이', '반려견 동반', '반려동물 동반', '반려동물 출입',
  'refund', 'guarantee', 'warranty', 'free delivery', 'free shipping', 'free trial', 'free consultation', 'free quote', 'free estimate', 'free parking', 'free wifi', 'free class', 'free of charge', 'for free', 'complimentary', 'certified', 'award', 'organic', 'delivery', 'shipping', 'discount', 'coupon', 'deposit',
  'insured', 'licensed', 'trained', 'qualified', 'vetted', 'background-checked', 'background checked', 'best price', 'cheapest', 'no hidden', 'same-day', 'parking', 'wifi', 'pet-friendly', 'allerg',
]
const FIGURES = /\d{1,2}:\d{2}|\d{1,2}시\d{0,2}|\d[\d,.]*\s*(?:원|%|명|개|분|시간|년|(?:km|m|kg|g|ml|am|pm|a\.m\.|p\.m\.|min|hours?|years?|usd|won)(?![a-z])|\$)|[$₩€]\s*\d[\d,.]*|\d{3,}/gi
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

export function corpusOf(value, out = []) {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) value.forEach((item) => corpusOf(item, out))
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => corpusOf(item, out))
  return out
}

// Every literal piece of text a visitor can meet, with where it sits: ordinary text, an attribute (alt, title, aria-label),
// text drawn inside a hidden decorative SVG, or a label that only names an SVG drawing.
function textEntries(tree) {
  const entries = []
  const literal = (value) => value.replace(/\{\{[^}]*\}\}/g, ' ').trim()
  const walk = (node, svg = false, decorative = false, option = false) => {
    if (typeof node === 'string') {
      const text = literal(node)
      if (text) entries.push({ text, raw: node, decorative, option })
      return
    }
    const inSvg = svg || node.tag === 'svg'
    const hidden = decorative || (inSvg && node.attributes?.['aria-hidden'] === 'true')
    for (const key of ['alt', 'title', 'aria-label', 'placeholder']) {
      const value = node.attributes?.[key]
      if (typeof value === 'string' && literal(value)) entries.push({ text: literal(value), raw: value, decorative: hidden, drawingLabel: inSvg })
    }
    node.children.forEach((child) => walk(child, inSvg, hidden, option || node.tag === 'option'))
  }
  tree.forEach((node) => walk(node))
  return entries
}
export const literalTexts = (tree) => textEntries(tree).map(({ text }) => text)

// A sentence is known by its words without the {{bindings}}; the owner reads it with the values filled in.
const SENTENCE_SPLIT = /(?<=[.!?。])\s+|\n/
export const sentenceKey = (text) => String(text).replace(/\{\{[^}]*\}\}/g, ' ').replace(/\s+/g, ' ').trim()
export function sentenceDisplays(tree, fill) {
  const shown = new Map()
  for (const { raw } of textEntries(tree)) {
    for (const part of String(raw).split(SENTENCE_SPLIT)) {
      const key = sentenceKey(part)
      if (key && !shown.has(key)) shown.set(key, fill(part).replace(/\s+/g, ' ').trim())
    }
  }
  return shown
}

// A bare number of three or four digits drawn in a hidden SVG (a scale, a gauge, a seat plan) is decoration, unless it
// reads as a year. Prices, times, percentages, counts with a unit and years are claims wherever they are drawn.
const decorativeNumber = (figure) => /^\d{3,4}$/.test(figure.trim()) && !(Number(figure) >= 1800 && Number(figure) <= 2099)

// The hours the owner gave as a window of the day, in 24-hour numbers: the earliest opening and the latest closing time named.
// "9 am to 5 pm", "9:00-17:00", "9시~18시". A time without am/pm that is small after a larger one ("9 to 5") is afternoon.
const CLOCK = /(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|시)?/gi
function clockTimes(text) {
  const times = [...String(text).matchAll(CLOCK)].map(([, hour, minute, mark]) => ({ hour: Number(hour), minute: Number(minute ?? 0), mark: mark?.toLowerCase().replace(/\./g, '') ?? '' }))
  let before = -1
  return times.map(({ hour, minute, mark }) => {
    let value = hour
    if (mark === 'pm' && hour < 12) value += 12
    else if (mark === 'am' && hour === 12) value = 0
    else if (!mark && hour < 7 && before >= 7) value += 12
    before = value
    return value + minute / 60
  }).filter((value) => value >= 0 && value <= 24)
}
export function openWindow(hours) {
  const times = clockTimes(hours)
  return times.length >= 2 ? [Math.min(...times), Math.max(...times)] : null
}
// A choice in a form that is only a time of day ("10 AM", "2:00-3:00 pm") inside the stated hours offers a slot, not a claim.
const CLOCK_ONLY = /^\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.|시)?(?:\s*(?:-|–|—|to|~|부터|에서)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.|시)?)?\s*$/i
const timeSlotInside = (text, window) => Boolean(window) && CLOCK_ONLY.test(text) && clockTimes(text).every((value) => value >= window[0] && value <= window[1])

// brief: everything the owner supplied (facts, section copy, brand, page titles, forms).
export function auditDesignClaims(tree, brief, { hours } = {}) {
  const window = openWindow(hours)
  const raw = corpusOf(brief).join(' ')
  const corpus = norm(raw)
  const numbers = numberSet(raw)
  const findings = []
  const seen = new Set()
  for (const { text, decorative, option } of textEntries(tree)) {
    if (option && timeSlotInside(text, window)) continue
    for (const [figure] of text.matchAll(FIGURES)) {
      const key = 'f:' + norm(figure)
      if (decorative && decorativeNumber(figure)) continue
      // Emergency numbers are public service numbers, not a claim by the business.
      if (/^(?:119|112|911|999|000)$/.test(figure.trim())) continue
      if (!seen.has(key) && !stated(figure, raw, numbers)) {
        seen.add(key)
        findings.push({ code: 'DESIGN_FIGURE_NOT_IN_BRIEF', text: figure.trim(), context: text.slice(0, 80) })
      }
    }
    const lower = text.toLowerCase()
    for (const phrase of RISK) {
      const key = 'p:' + phrase
      // A denial is not a promise: "we do not guarantee results" needs no guarantee in the owner's words.
      if (lower.includes(phrase) && !seen.has(key) && !corpus.includes(norm(phrase)) && !(ASSURANCE_WORDS.includes(phrase) && occurrences(text, phrase).every(Boolean))) {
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
export const tokensOf = (text) => {
  const lower = String(text).toLowerCase()
  const pairs = [...lower.matchAll(/[가-힣]+/g)].flatMap(([run]) => run.length === 1 ? [run] : [...run].slice(1).map((char, at) => run[at] + char))
  const words = (lower.match(/[a-z]{3,}/g) ?? []).map((word) => word.replace(/(?:ing|ed|es|s)$/, ''))
  return [...pairs, ...words]
}
// Words that turn a sentence into a rule for the visitor or a promise by the business. Reusing the owner's vocabulary in a
// new order ("call first" from "call to confirm") passes the overlap test, so these are checked on their own.
// "먼저" is a rule only when it tells the visitor to get in touch first; "꼭 필요한" (truly necessary) describes, it does not promise.
export const PROCEDURE = /먼저(?=\s*(?:전화|연락|문의|예약|문자))|꼭(?!\s*필요)|반드시|미리|항상|언제나|즉시|바로|무조건|당일|\b(?:first|always|never|must|immediately|same[- ]day|guarantee[sd]?|promise[sd]?|within|only)\b/i
const letters = (text) => String(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

// "월요일은 쉽니다" says only what the opening hours already say when the hours close that day: it restates them.
const KO_DAYS = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 }
function restatesClosedDays(sentence, hours) {
  if (!hours || !/쉽니다|쉬어요|쉬어|쉬는|휴무|휴진|닫습니다|닫아요/.test(sentence)) return false
  const named = [...sentence.matchAll(/([일월화수목금토])요일/g)].map(([, day]) => KO_DAYS[day])
  if (!named.length) return false
  const week = openNowPlan({ hours }, 'ko').config?.week
  return Boolean(week) && named.every((day) => week[day] === null)
}

export function addedSentences(tree, brief, { limit = 12, hours } = {}) {
  const ownerText = corpusOf(brief).join(' ')
  const corpusText = letters(ownerText)
  const known = new Set(tokensOf(ownerText))
  const found = []
  // What only names a drawing ("illustration of a wheel") is not a statement about the business.
  for (const { text } of textEntries(tree).filter((entry) => !entry.drawingLabel)) {
    for (const sentence of text.split(/(?<=[.!?。])\s+|\n/).map((part) => part.trim()).filter(Boolean)) {
      if (restatesOwnerLimit(sentence, RISK, ownerText, PROCEDURE) || restatesClosedDays(sentence, hours)) continue
      const tokens = tokensOf(sentence)
      if (tokens.length >= 3 && PROCEDURE.test(sentence) && !corpusText.includes(letters(sentence).replace(/[.!?。]+$/, '')) && !found.includes(sentence)) { found.push(sentence); continue }
      // Short labels and headings are not statements; a full sentence (or a long line) is.
      if (tokens.length < 4 || (tokens.length < 8 && !/[.!?。]$/.test(sentence))) continue
      const shared = tokens.filter((token) => known.has(token)).length / tokens.length
      if (shared < 0.55 && !found.includes(sentence)) found.push(sentence)
    }
  }
  // A choice offered in a form ("In your office", "Home visit") is a promise about how the business works; it must be the owner's.
  for (const label of optionLabels(tree)) {
    if (!found.includes(label) && !corpusText.includes(letters(label)) && !tokensOf(label).every((token) => known.has(token))) found.push(label)
  }
  return found.slice(0, limit)
}

function optionLabels(tree) {
  const labels = []
  const walk = (node) => {
    if (typeof node === 'string') return
    if (node.tag === 'option') {
      const text = node.children.filter((child) => typeof child === 'string').join('').replace(/\{\{[^}]*\}\}/g, ' ').replace(/\s+/g, ' ').trim()
      if (tokensOf(text).length >= 2) labels.push(text)
    }
    node.children.forEach(walk)
  }
  tree.forEach(walk)
  return labels
}

// What a wrong sentence could cost the owner. High: a rule, promise, risky word or any figure. Low: plain wording of the business.
// A sentence that explains the law, a medical matter or money is advice: a wrong one hurts the visitor, so the owner reads it on its own.
const ADVICE = /power of attorney|\bwills?\b|\btrusts?\b|probate|estate|executor|guardian|liabilit|\btax(?:es)?\b|deduct|statute|\blaw\b|legal(?:ly)?\b|lawsuit|court|insurance coverage|dosage|diagnos|vaccin|prescri|side effect|symptom|위임장|유언|상속|세법|공제|세금|법적|법률|소송|진단|처방|부작용|증상|접종|보험금/i
// Why a sentence waits for the owner, in one word: a figure, a rule for the visitor, advice about law, medicine or money, or a promise word.
export function riskReason(sentence) {
  const lower = String(sentence).toLowerCase()
  if (/\d/.test(sentence)) return 'figure'
  if (REQUIREMENT.test(sentence)) return 'rule'
  if (ASSURANCE.test(sentence)) return 'promise'
  if (PRACTICE.test(sentence)) return 'practice'
  if (ADVICE.test(sentence)) return 'advice'
  if (PROCEDURE.test(sentence)) return 'rule'
  if (RISK.some((word) => lower.includes(word))) return 'promise'
  return 'plain'
}
// What a visitor needs to do, or not to do, before coming: a statement the owner must confirm ("nothing to prepare", "no appointment needed").
// Claims about price, privacy and what a treatment feels like, said as a denial ("no hidden fees", "it doesn't hurt", "we never share your data").
const ASSURANCE = /\b(?:doesn't|does not|won't|will not|never|no) (?:hurt|pain|charge|cost|fees?|hidden|extra|share|sell|store|track|collect|side effects?)\b|\bno (?:hidden|extra|additional) (?:fees?|costs?|charges?)\b|\b(?:do not|don't|never) (?:charge|share|sell|store|track|collect)\b|아프지\s*않|통증[^.。!?]{0,6}없|비용[^.。!?]{0,8}(?:없|받지\s*않)|추가\s*(?:비용|요금)|숨은\s*(?:비용|요금)|(?:공유|판매|수집|저장)하지\s*않|안전(?:해요|합니다|하게)/i
// How the owner works, said as fact ("we look at it up close", "우리는 꼼꼼히 확인해요"): a claim about the business the owner has to confirm.
const PRACTICE = /\bwe (?:always |carefully |personally )?(?:look|check|inspect|test|review|examine|photograph|walk|measure|take|use|work|teach|treat|visit)\b|\bour (?:team|staff|doctors?|instructors?|teachers?) (?:always |carefully )?(?:look|check|inspect|test|review|examine|teach|treat)|(?:우리|저희)는?[^.。!?]{0,24}(?:살펴|확인|점검|검사|진행|가르|돌봐|치료)|함께\s*(?:배워|배우|어울려)/i
const REQUIREMENT = /(?:준비|필요|지참|예약|비용|가입)[^.。!?]{0,10}(?:없어요|없습니다|없이|안\s*해도|하지\s*않아도)|\bno (?:need|appointment|fee|charge|deposit|preparation|insurance|referral)\b|\bnothing (?:to (?:bring|prepare)|is (?:needed|required))\b|\b(?:don't|do not|doesn't) (?:need|have to)\b/i
export function sentenceRisk(sentence) {
  const lower = String(sentence).toLowerCase()
  if (REQUIREMENT.test(sentence) || ASSURANCE.test(sentence) || PRACTICE.test(sentence)) return 'high'
  if (onlyDenies(sentence, RISK, PROCEDURE)) return 'low'
  return PROCEDURE.test(sentence) || /\d/.test(sentence) || ADVICE.test(sentence) || RISK.some((word) => lower.includes(word)) ? 'high' : 'low'
}
