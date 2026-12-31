import { hoursWeek } from './pieces/hours-week.mjs'
import { orderTotal } from './pieces/order-total.mjs'
import { tabs } from './pieces/tabs.mjs'
import { checklist } from './pieces/checklist.mjs'
import { menu } from './pieces/menu.mjs'
import { splitHoliday } from './pieces/holiday.mjs'
import { channels } from './pieces/channels.mjs'
import { mapLinks } from './pieces/map-links.mjs'
import { businessInfo } from './pieces/business-info.mjs'

// Small live behaviours the agent may place but not write: sitebrew owns the code and the data they read.
// A piece is only placed when the owner's facts are clear enough to be true; otherwise it stays out.
const EXTRA = [hoursWeek, tabs, orderTotal, checklist, menu]
// Pieces that read only the owner's facts (channel links, map links, business information): build(node, view, locale).
const FACT_PIECES = [channels, mapLinks, businessInfo]
export const PIECES = ['open-now', ...EXTRA.map(({ name }) => name), ...FACT_PIECES.map(({ name }) => name)]

const RANGE = /(\d{1,2})(?::(\d{2}))?\s*(am|pm|uhr|h)?\s*(?:[–—~-]|to|bis)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|uhr|h)?/gi
const WEEK = [1, 2, 3, 4, 5, 6, 0]
const KO = { 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6, 일: 0 }
const EN = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 0, di: 2, mi: 3, do: 4, sa: 6, so: 0, fr: 5, mo: 1 }
const DE_FULL = { montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6, sonntag: 0 }
const KO_DAY = '[월화수목금토일]'
const EN_DAYS = 'mon|tue|wed|thu|fri|sat|sun'
const DE_DAYS = 'montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|mo|di|mi|do|fr|sa|so'
const dayPattern = (german) => german ? `(?:${DE_DAYS}|${EN_DAYS})` : `(?:${EN_DAYS})`
const spanOf = (german) => `(?<![가-힣])(${KO_DAY})(?:요일)?\\s*(?:[~\\-–—]|부터|에서)\\s*(${KO_DAY})(?:요일(?:은|는|도|만)?)?(?:\\s*까지)?|\\b(${dayPattern(german)})[a-zä]*\\.?\\s*(?:[~\\-–—]|to|through|thru|bis)\\s*(${dayPattern(german)})[a-zä]*`
const oneOf = (german) => `(?<![가-힣])(${KO_DAY})(?:요일(?:은|는|도|만)?|(?![가-힣]))|\\b(${dayPattern(german)})[a-zä]*`
const CLOSED = /휴무|휴진|쉬어요|쉽니다|closed|geschlossen|ruhetag/i
// Holidays are not here on purpose: pieces/holiday.mjs takes them out first and keeps the owner's words beside the week.
const FILLER = /연중무휴|정기|매주|매일|연중|평일|주말|휴무|휴진|쉬어요|쉽니다|영업|진료|운영|시간|\bon\b|every ?week|\beach\b|every ?day|daily|7 days|weekdays?|weekends?|closed|open|hours?|from|and|am|pm|uhr|täglich|geschlossen|ruhetag|von|bis|through|thru|to/gi
const GERMAN = /uhr|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|\bbis\b|täglich|geschlossen|ruhetag|\b(?:mo|di|mi|do|fr|sa|so)\b\.?\s*[–-]/i

// "9–18 Uhr", "09:00 – 18:00", "9am – 5pm" to minutes from midnight.
const clock = (hour, minute, meridiem) => {
  let value = Number(hour)
  const mer = (meridiem ?? '').toLowerCase()
  if (mer === 'pm' && value < 12) value += 12
  if (mer === 'am' && value === 12) value = 0
  return value > 24 || Number(minute ?? 0) > 59 ? NaN : value * 60 + Number(minute ?? 0)
}
const dayNumber = (name) => {
  const lower = name.toLowerCase()
  return KO[name] ?? EN[lower.slice(0, 3)] ?? DE_FULL[lower.replace(/[^a-zä]/g, '')] ?? EN[lower.slice(0, 2)]
}

function daysOf(segment, german) {
  const days = new Set()
  let rest = segment.replace(RANGE, ' ')
  if (/매일|연중|every ?day|daily|7 days|täglich/i.test(rest)) WEEK.forEach((day) => days.add(day))
  if (/평일|weekdays?/i.test(rest)) [1, 2, 3, 4, 5].forEach((day) => days.add(day))
  if (/주말|weekends?/i.test(rest)) [0, 6].forEach((day) => days.add(day))
  const explicit = new Set()
  rest = rest.replace(new RegExp(spanOf(german), 'gi'), (all, a, b, c, d) => {
    const from = WEEK.indexOf(dayNumber(a ?? c))
    const to = WEEK.indexOf(dayNumber(b ?? d))
    for (let at = from; ; at = (at + 1) % 7) { days.add(WEEK[at]); explicit.add(WEEK[at]); if (at === to) break }
    return ' '
  })
  rest = rest.replace(new RegExp(oneOf(german), 'gi'), (all, ko, en) => { days.add(dayNumber(ko ?? en)); explicit.add(dayNumber(ko ?? en)); return ' ' })
  const leftover = rest.replace(FILLER, ' ').replace(/[\s,;·/&:()\-–—~.]/g, '')
  return { days, explicit, leftover }
}

// A weekly schedule from plain hours ("평일 09:00 – 18:00, 토 09:00 – 13:00", "Tue – Sat 10:00 – 18:00").
// Breaks, lunch, odd words or overlapping days are not guessed at: the piece stays out and says why.
// "매일 오전 7시부터 오후 7시까지" is read as "매일 07:00 – 19:00". Only a time with 오전/오후 (or 24-hour numbers over 12) is
// converted; a bare "7시" stays as written, because it does not say morning or evening.
export function koreanClockWords(source) {
  const at = (meridiem, hour, minute) => {
    let value = Number(hour)
    if (meridiem === '오후' && value < 12) value += 12
    if (meridiem === '오전' && value === 12) value = 0
    return String(value).padStart(2, '0') + ':' + String(minute ?? 0).padStart(2, '0')
  }
  return String(source)
    .replace(/(오전|오후)\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?/g, (all, meridiem, hour, minute) => at(meridiem, hour, minute))
    // "8시–18시" and "8시부터 18시까지": a closing hour above 12 says it is the 24-hour clock.
    .replace(/(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?\s*(?:부터|~|–|—|-)\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?(?:\s*까지)?/g, (all, h1, m1, h2, m2) =>
      Number(h2) > 12 && Number(h1) <= 24 ? at('', h1, m1) + ' – ' + at('', h2, m2) : all)
    .replace(/(\d{1,2}:\d{2})\s*부터\s*(\d{1,2}:\d{2})\s*까지/g, '$1 – $2')
}

const german0 = (text, locale) => /^de/i.test(locale ?? '') || GERMAN.test(text)

// "Monday to Friday, 9 am to 5 pm" is two comma-separated parts that say one thing: days, then times (or the other way round).
function joinDaysAndTimes(parts, german) {
  const kind = (part) => {
    const hasTime = new RegExp(RANGE.source, 'i').test(part)
    const { days, leftover } = daysOf(part, german)
    return { hasTime, hasDays: days.size > 0, clean: !leftover, closed: CLOSED.test(part) }
  }
  const out = []
  for (let at = 0; at < parts.length; at++) {
    const now = kind(parts[at]), next = parts[at + 1] === undefined ? null : kind(parts[at + 1])
    const pair = next && !now.closed && !next.closed && now.clean && next.clean &&
      ((now.hasDays && !now.hasTime && next.hasTime && !next.hasDays) || (now.hasTime && !now.hasDays && next.hasDays && !next.hasTime))
    if (pair) { out.push(parts[at] + ' ' + parts[at + 1]); at += 1 } else out.push(parts[at])
  }
  return out
}

export function openNowPlan(facts, locale) {
  // "9 a.m. to 5 p.m." is read as "9 am to 5 pm".
  const written = typeof facts?.hours === 'string' ? koreanClockWords(facts.hours).replace(/\b([apAP])\.\s?[mM]\b(\.)?/g, (all, letter, stop, at, whole) => letter + 'm' + (stop && /^(?:\s+[A-Z가-힣]|\s*$)/.test(whole.slice(at + all.length)) ? '.' : '')) : ''
  const split = splitHoliday(written)
  if (split.problem) return { reason: split.problem }
  // "월–금 9–18시 (일요일 휴무)": a bracket that only says which day is closed is a part of its own, like ", 일요일 휴무".
  const text = split.rest.replace(/[(（]([^()（）]*(?:휴무|휴진|쉬어요|쉽니다|closed|geschlossen|ruhetag)[^()（）]*)[)）]/gi, ', $1')
  const ko = /^ko/i.test(locale ?? '')
  const timeZone = typeof facts?.timezone === 'string' && /^[A-Za-z_]+(?:\/[A-Za-z_+-]+){1,2}$/.test(facts.timezone) ? facts.timezone : ko ? 'Asia/Seoul' : null
  if (!written) return { reason: 'no hours fact' }
  if (timeZone && !(() => { try { new Intl.DateTimeFormat('en', { timeZone }); return true } catch { return false } })()) return { reason: `"${timeZone}" is not a time zone name (use one like Europe/London)` }
  if (!timeZone) return { reason: 'the shop time zone is unknown; set the brief timezone (such as Europe/London) only when the owner said it or the owner\'s own address settles it (one zone for the whole country or state); otherwise leave the pieces out and ask the owner' }
  const week = Array(7).fill(null)
  // "/" and "·" and "|" separate parts the way a comma does: "화–일 07:00 – 19:00 / 월요일 휴무" is two statements.
  // A full stop between sentences ("Mon–Thu 9am–5pm. Closed Friday to Sunday.") separates parts; a point inside a number ("9.30") does not.
  // A closing note in brackets, "10:00–19:00 (월요일 휴무)", is its own part.
  const bracketed = text.replace(/\(([^()]*(?:휴무|휴진|closed|geschlossen|ruhetag)[^()]*)\)/gi, ', $1, ')
  const parts = bracketed.split(/(?<!\d)\.(?=\s)|[,;\n/·|•]+/).map((part) => part.trim()).filter(Boolean)
  const segments = joinDaysAndTimes(parts, german0(text, locale))
  let timed = 0
  const german = german0(text, locale)
  const closedDays = new Set(), explicitOpen = new Set(), mentioned = new Set()
  for (const segment of segments) {
    const ranges = [...segment.matchAll(RANGE)]
    const { days, explicit, leftover } = daysOf(segment, german)
    if (leftover) return { reason: `hours contain words sitebrew cannot read ("${leftover.slice(0, 20)}")` }
    if (CLOSED.test(segment)) {
      if (ranges.length) return { reason: 'one part has both opening times and a closing word' }
      if (!days.size) return { reason: 'a closing word has no day' }
      days.forEach((day) => { closedDays.add(day); mentioned.add(day) })
      continue
    }
    if (!ranges.length) return { reason: 'a part of the hours has no times' }
    if (ranges.length > 1) return { reason: 'a day has two time ranges (break or lunch)' }
    const [, openH, openM, openMer, closeH, closeM, closeMer] = ranges[0]
    const range = [clock(openH, openM, openMer), clock(closeH, closeM, closeMer ?? openMer)]
    if (!(range[1] > range[0]) || range[1] > 24 * 60) return { reason: 'a range crosses midnight or is not valid' }
    const target = days.size ? [...days] : segments.length === 1 ? WEEK : null
    if (!target) return { reason: 'a time range has no day' }
    for (const day of target) {
      if (week[day]) return { reason: 'two ranges cover the same day' }
      week[day] = range
      mentioned.add(day)
    }
    explicit.forEach((day) => explicitOpen.add(day))
    timed += 1
  }
  // "매일 09–18, 월 휴무": a closed day takes its day out of a group. A day written out as open and closed is a contradiction.
  for (const day of closedDays) {
    if (explicitOpen.has(day)) return { reason: 'a day is given both opening times and as closed' }
    week[day] = null
  }
  if (!timed) return { reason: 'no usable time range' }
  const de = /^de/i.test(locale ?? '')
  const days = ko ? ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일']
    : de ? ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag']
      : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  const labels = ko
    ? { open: '지금 영업 중 · {time}까지', before: '곧 열어요 · {time}부터', closed: '오늘 영업은 끝났어요 · {day} {time}에 열어요', dayoff: '오늘은 쉬어요 · {day} {time}에 열어요', tomorrow: '내일' }
    : de ? { open: 'Jetzt geöffnet · bis {time} Uhr', before: 'Öffnet gleich · ab {time} Uhr', closed: 'Heute geschlossen · öffnet {day} um {time} Uhr', dayoff: 'Heute geschlossen · öffnet {day} um {time} Uhr', tomorrow: 'morgen' }
      : { open: 'Open now · until {time}', before: 'Opening soon · from {time}', closed: 'Closed for today · opens {day} at {time}', dayoff: 'Closed today · opens {day} at {time}', tomorrow: 'tomorrow' }
  // A day the hours never mention is closed, as "Mon–Fri 9–5" says. But when another fact of the owner names that day (a Saturday booking,
  // a Sunday class), the hours do not settle it: the table shows a dash and "open now" says nothing on that day.
  const elsewhere = Object.entries(facts ?? {}).filter(([key, value]) => key !== 'hours' && typeof value === 'string').map(([, value]) => value).join(' ')
  const DAY_WORDS = [/일요일|\bsun(?:day)?s?\b|sonntag/i, /월요일|\bmon(?:day)?s?\b|montag/i, /화요일|\btue(?:s|sday)?s?\b|dienstag/i, /수요일|\bwed(?:nesday)?s?\b|mittwoch/i,
    /목요일|\bthu(?:r|rs|rsday)?s?\b|donnerstag/i, /금요일|\bfri(?:day)?s?\b|freitag/i, /토요일|\bsat(?:urday)?s?\b|samstag/i]
  const unlisted = WEEK.filter((day) => !mentioned.has(day) && DAY_WORDS[day].test(elsewhere))
  return { config: { week, timeZone, days, text: labels, ...(unlisted.length ? { unlisted } : {}), ...(/(?:\d\s*|\b)(?:a\.?m\.?|p\.?m\.?)(?![a-z])/i.test(written) ? { clock12: true } : {}), ...(split.notes.length ? { holiday: split.notes.join(' · ') } : {}) } }
}

// The open-now and week pieces count in one time zone. Say which, so the owner can check it is the shop's own.
export function timezoneAssumption(ir) {
  const zone = ir?.verifiedFacts?.timezone
  if (typeof zone !== 'string' || !zone) return null
  const placed = Object.values(ir.candidates ?? {}).some((candidate) => Object.values(candidate?.design?.pages ?? {}).some((html) => /data-sb-piece\s*=\s*["'](?:open-now|hours-week)/.test(html)))
  return placed ? { timezone: zone, note: `"Open now" and the week table count in ${zone}. Show this to the owner and ask whether it is the shop's own time zone; if the owner never said it, it was inferred.` } : null
}
// "Open now" cannot know a holiday, so hours that mention one are shown as the owner wrote them; the week table still works.
export const openNowConfig = (facts, locale) => {
  const { config } = openNowPlan(facts, locale)
  return config && !config.holiday ? config : null
}

// What the dry run tells the agent about each piece: usable for this owner or not, and why.
export function pieceAvailability(view) {
  const plan = openNowPlan(view.verifiedFacts, view.locale)
  return {
    'open-now': plan.config?.holiday ? { available: false, reason: 'the hours mention holidays and "open now" cannot know them; use hours-week, which shows the holiday note beside the week' }
      : plan.config ? { available: true } : { available: false, reason: plan.reason },
    'hours-week': hoursWeek.available(plan), tabs: tabs.available(), 'order-total': orderTotal.available(view), checklist: checklist.available(), menu: menu.available(),
    ...Object.fromEntries(FACT_PIECES.map((piece) => [piece.name, piece.available(view)])),
  }
}

// Fills the placed pieces. The page shows the owner's hours as plain text first, so it is true without script.
// `problems` collects pieces that were placed wrongly (a tabs box without headings, a priced list that is not priced).
export function applyPieces(tree, view, problems = [], { locale = view.locale } = {}) {
  const config = openNowConfig(view.verifiedFacts, locale)
  const plan = openNowPlan(view.verifiedFacts, locale)
  // Hours that cannot be read with certainty are shown as the owner wrote them, with no open or closed claim.
  const ownerHours = typeof view.verifiedFacts?.hours === 'string' ? view.verifiedFacts.hours.trim() : ''
  const state = {}
  const walk = (node) => {
    if (typeof node === 'string') return node
    const name = node.attributes?.['data-sb-piece']
    if (name === 'hours-week' && !plan.config) {
      return ownerHours ? { ...node, children: [{ tag: 'li', attributes: {}, children: [ownerHours] }] } : { ...node, attributes: { ...node.attributes, hidden: true }, children: [] }
    }
    const factPiece = FACT_PIECES.find((piece) => piece.name === name)
    if (factPiece) return factPiece.build(node, view, locale)
    const extra = EXTRA.find((piece) => piece.name === name)
    if (extra) {
      const built = extra.name === 'hours-week' ? extra.build(node, plan, locale)
        : extra.name === 'order-total' ? extra.build(node, view, locale) : extra.build({ ...node, children: node.children.map(walk) }, plan, locale, state)
      if (built.problem) {
        problems.push({ piece: name, detail: built.problem })
        const { 'data-sb-piece': _piece, ...rest } = node.attributes
        return { ...node, attributes: rest, children: node.children.map(walk) }
      }
      return built
    }
    const children = node.children.map(walk)
    if (name !== 'open-now') return { ...node, children }
    if (!config) return ownerHours ? { ...node, children: [ownerHours] } : { ...node, attributes: { ...node.attributes, hidden: true }, children: [] }
    return { ...node, attributes: { ...node.attributes, 'data-sb-open-config': JSON.stringify(config), role: 'status' }, children: [ownerHours] }
  }
  return tree.map(walk)
}

export function pieceProblems(tree, view, options) {
  const problems = []
  applyPieces(tree, view, problems, options)
  return problems
}
