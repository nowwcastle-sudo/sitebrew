// Small live behaviours the agent may place but not write: sitebrew owns the code and the data they read.
// A piece is only placed when the owner's facts are clear enough to be true; otherwise it stays out.
export const PIECES = ['open-now']

const RANGE = /(\d{1,2}):(\d{2})\s*[–—~-]\s*(\d{1,2}):(\d{2})/g
const WEEK = [1, 2, 3, 4, 5, 6, 0]
const KO = { 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6, 일: 0 }
const EN = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 0 }
const KO_DAY = '[월화수목금토일]'
const EN_DAY = '(?:mon|tue|wed|thu|fri|sat|sun)'
const SPAN = `(?<![가-힣])(${KO_DAY})(?:요일)?\\s*[~\\-–—]\\s*(${KO_DAY})(?:요일)?|\\b(${EN_DAY})[a-z]*\\.?\\s*(?:[~\\-–—]|to|through|thru)\\s*(${EN_DAY})[a-z]*`
const ONE = `(?<![가-힣])(${KO_DAY})(?:요일|(?![가-힣]))|\\b(${EN_DAY})[a-z]*`
const FILLER = /매일|연중|평일|주말|공휴일|휴무|휴진|영업|진료|운영|시간|every ?day|daily|7 days|weekdays?|weekends?|closed|open|hours?|from|and|am|pm/gi

const minutes = (hour, minute) => Number(hour) * 60 + Number(minute)
const dayNumber = (name) => KO[name] ?? EN[name.toLowerCase().slice(0, 3)]

function daysOf(segment) {
  const days = new Set()
  let rest = segment.replace(RANGE, ' ')
  if (/매일|연중|every ?day|daily|7 days/i.test(rest)) WEEK.forEach((day) => days.add(day))
  if (/평일|weekdays?/i.test(rest)) [1, 2, 3, 4, 5].forEach((day) => days.add(day))
  if (/주말|weekends?/i.test(rest)) [0, 6].forEach((day) => days.add(day))
  rest = rest.replace(new RegExp(SPAN, 'gi'), (all, a, b, c, d) => {
    const from = WEEK.indexOf(dayNumber(a ?? c))
    const to = WEEK.indexOf(dayNumber(b ?? d))
    for (let at = from; ; at = (at + 1) % 7) { days.add(WEEK[at]); if (at === to) break }
    return ' '
  })
  rest = rest.replace(new RegExp(ONE, 'gi'), (all, ko, en) => { days.add(dayNumber(ko ?? en)); return ' ' })
  const leftover = rest.replace(FILLER, ' ').replace(/[\s,;·/&:()\-–—~.]/g, '')
  return { days, leftover }
}

// A weekly schedule from plain hours ("평일 09:00 – 18:00, 토 09:00 – 13:00", "Tue – Sat 10:00 – 18:00").
// Breaks, lunch, odd words or overlapping days are not guessed at: the piece stays out and says why.
export function openNowPlan(facts, locale) {
  const text = typeof facts?.hours === 'string' ? facts.hours : ''
  const ko = /^ko/i.test(locale ?? '')
  const timeZone = typeof facts?.timezone === 'string' && /^[A-Za-z_]+\/[A-Za-z_]+$/.test(facts.timezone) ? facts.timezone : ko ? 'Asia/Seoul' : null
  if (!text) return { reason: 'no hours fact' }
  if (!timeZone) return { reason: 'the shop time zone is unknown; add a timezone fact such as Europe/London' }
  const week = Array(7).fill(null)
  const segments = text.split(/[,;\n]+/).map((part) => part.trim()).filter(Boolean)
  let timed = 0
  for (const segment of segments) {
    const ranges = [...segment.matchAll(RANGE)]
    const { days, leftover } = daysOf(segment)
    if (leftover) return { reason: `hours contain words sitebrew cannot read ("${leftover.slice(0, 20)}")` }
    if (!ranges.length) { if (/휴무|휴진|closed/i.test(segment) || !days.size) { if (!/휴무|휴진|closed/i.test(segment)) return { reason: 'a part of the hours has no times' } } continue }
    if (ranges.length > 1) return { reason: 'a day has two time ranges (break or lunch)' }
    const [, openH, openM, closeH, closeM] = ranges[0]
    const range = [minutes(openH, openM), minutes(closeH, closeM)]
    if (range[1] <= range[0] || range[1] > 24 * 60) return { reason: 'a range crosses midnight or is not valid' }
    const target = days.size ? [...days] : segments.length === 1 ? WEEK : null
    if (!target) return { reason: 'a time range has no day' }
    for (const day of target) {
      if (week[day]) return { reason: 'two ranges cover the same day' }
      week[day] = range
    }
    timed += 1
  }
  if (!timed) return { reason: 'no usable time range' }
  const days = ko ? ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'] : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  return { config: { week, timeZone, days, text: ko
    ? { open: '지금 영업 중 · {time}까지', before: '곧 열어요 · {time}부터', closed: '오늘 영업은 끝났어요 · {day} {time}에 열어요', dayoff: '오늘은 쉬어요 · {day} {time}에 열어요', tomorrow: '내일' }
    : { open: 'Open now · until {time}', before: 'Opening soon · from {time}', closed: 'Closed for today · opens {day} at {time}', dayoff: 'Closed today · opens {day} at {time}', tomorrow: 'tomorrow' } } }
}

export const openNowConfig = (facts, locale) => openNowPlan(facts, locale).config ?? null

// What the dry run tells the agent about each piece: usable for this owner or not, and why.
export const pieceAvailability = (facts, locale) => ({
  'open-now': (({ config, reason }) => config ? { available: true } : { available: false, reason })(openNowPlan(facts, locale)),
})

// Fills the placed pieces. The page shows the owner's hours as plain text first, so it is true without script.
export function applyPieces(tree, view) {
  const config = openNowConfig(view.verifiedFacts, view.locale)
  const walk = (node) => {
    if (typeof node === 'string') return node
    const children = node.children.map(walk)
    if (node.attributes?.['data-sb-piece'] !== 'open-now') return { ...node, children }
    if (!config) return { ...node, attributes: { ...node.attributes, hidden: true }, children: [] }
    return { ...node, attributes: { ...node.attributes, 'data-sb-open-config': JSON.stringify(config), role: 'status' },
      children: [String(view.verifiedFacts.hours)] }
  }
  return tree.map(walk)
}
