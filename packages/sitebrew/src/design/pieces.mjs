// Small live behaviours the agent may place but not write: sitebrew owns the code and the data they read.
// A piece is only placed when the owner's facts are clear enough to be true; otherwise it stays out.
export const PIECES = ['open-now']

const RANGE = /(\d{1,2}):(\d{2})\s*[–—~-]\s*(\d{1,2}):(\d{2})/g
const NOT_DAILY = /평일|주말|월요일|화요일|수요일|목요일|금요일|토요일|일요일|휴무|정기|월~|화~|수~|목~|금~|토~|일~|mon|tue|wed|thu|fri|sat|sun|weekday|weekend|closed|except|break|브레이크/i
const DAILY = /매일|연중|every ?day|daily|7 days/i
const minutes = (hour, minute) => Number(hour) * 60 + Number(minute)

// One plain daily range ("매일 07:00 – 20:00"). Anything with days off, breaks or night shifts is not guessed at.
export function openNowConfig(facts, locale) {
  const text = typeof facts?.hours === 'string' ? facts.hours : ''
  const ranges = [...text.matchAll(RANGE)]
  if (ranges.length !== 1 || (NOT_DAILY.test(text) && !DAILY.test(text)) || /break|브레이크|휴게/i.test(text)) return null
  const [, openH, openM, closeH, closeM] = ranges[0]
  const open = minutes(openH, openM)
  const close = minutes(closeH, closeM)
  const ko = /^ko/i.test(locale ?? '')
  // The shop's clock, not the visitor's. Korean sites use Korea time; others must name a zone in their facts.
  const timeZone = typeof facts.timezone === 'string' && /^[A-Za-z_]+\/[A-Za-z_]+$/.test(facts.timezone) ? facts.timezone : ko ? 'Asia/Seoul' : null
  if (!timeZone || close <= open || open > 24 * 60 || close > 24 * 60) return null
  const clock = (value) => String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0')
  return { open, close, timeZone,
    text: ko ? { open: `지금 영업 중 · ${clock(close)}까지`, before: `곧 열어요 · ${clock(open)}부터`, closed: `오늘 영업은 끝났어요 · 내일 ${clock(open)}에 열어요` }
      : { open: `Open now · until ${clock(close)}`, before: `Opening soon · from ${clock(open)}`, closed: `Closed for today · opens ${clock(open)} tomorrow` } }
}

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
