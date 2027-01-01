
const ko = (text) => text
const bad = (problem, howTo) => ({ ok: false, problem, howTo })

function asUrl(raw) {
  if (typeof raw !== 'string') return undefined
  const text = raw.trim()
  if (!text || /[\s\\<>"'`]/.test(text) || text.length > 300) return undefined
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'https://' + text)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return undefined
    return url
  } catch { return undefined }
}
const segments = (url) => url.pathname.split('/').filter(Boolean)

const NAVER_SHORT = /^[A-Za-z0-9]{5,16}$/
function naverShort(url) {
  if (url.hostname.toLowerCase() !== 'naver.me') return undefined
  const [code, ...rest] = segments(url)
  return code && !rest.length && NAVER_SHORT.test(code) ? 'https://naver.me/' + code : undefined
}

const KAKAO_ID = /^_[A-Za-z0-9]{3,24}$/
const KAKAO_HOW = ko('카카오톡 채널 관리자센터 > 홍보하기 에서 "채널 홈 URL" 또는 "채팅 URL"을 복사해 주세요. 주소는 https://pf.kakao.com/_로 시작해요.')
export function parseKakaoChannel(raw) {
  if (typeof raw === 'string' && KAKAO_ID.test(raw.trim())) return { ok: true, id: raw.trim(), home: 'https://pf.kakao.com/' + raw.trim() }
  const url = asUrl(raw)
  if (!url || url.hostname.toLowerCase() !== 'pf.kakao.com') return bad('이 값은 카카오톡 채널 주소가 아니에요.', KAKAO_HOW)
  const [id, tail, ...rest] = segments(url)
  if (!id || !KAKAO_ID.test(id) || rest.length || (tail !== undefined && !['chat', 'friend'].includes(tail))) {
    return bad('카카오톡 채널 주소의 모양이 맞지 않아요.', KAKAO_HOW)
  }
  return { ok: true, id, home: 'https://pf.kakao.com/' + id, ...(tail === 'chat' ? { chat: 'https://pf.kakao.com/' + id + '/chat' } : {}) }
}

const BOOKING_HOW = ko('스마트플레이스 > 예약/주문 > 서비스 오른쪽 점 세 개(⋮) > "예약 URL 복사"로 복사해 주세요. 주소는 https://booking.naver.com/booking/…로 시작해요.')
export function parseNaverBooking(raw) {
  const url = asUrl(raw)
  if (!url) return bad('이 값은 주소가 아니에요.', BOOKING_HOW)
  const short = naverShort(url)
  if (short) return { ok: true, url: short }
  const host = url.hostname.toLowerCase()
  const [first, type, bizes, id] = segments(url)
  if (!['booking.naver.com', 'm.booking.naver.com'].includes(host) || first !== 'booking' || !/^\d{1,3}$/.test(type ?? '') || bizes !== 'bizes' || !/^\d{1,12}$/.test(id ?? '')) {
    return bad('네이버 예약 주소의 모양이 맞지 않아요.', BOOKING_HOW)
  }
  return { ok: true, url: `https://booking.naver.com/booking/${type}/bizes/${id}` }
}

const TALK_HOW = ko('네이버 톡톡 파트너센터에서 톡톡 문의 주소(https://talk.naver.com/ct/… 또는 프로필 홈 https://talk.naver.com/profile/…)를 복사해 주세요.')
export function parseNaverTalk(raw) {
  const url = asUrl(raw)
  if (!url) return bad('이 값은 주소가 아니에요.', TALK_HOW)
  const short = naverShort(url)
  if (short) return { ok: true, url: short }
  const [kind, code, ...rest] = segments(url)
  if (url.hostname.toLowerCase() !== 'talk.naver.com' || !['ct', 'profile'].includes(kind) || !/^[A-Za-z0-9_-]{3,40}$/.test(code ?? '') || rest.length) {
    return bad('네이버 톡톡 주소의 모양이 맞지 않아요.', TALK_HOW)
  }
  return { ok: true, url: `https://talk.naver.com/${kind}/${code}` }
}

const PLACE_HOW = ko('네이버 지도에서 우리 가게를 열고 "공유"를 눌러 주소(https://naver.me/… 등)를 복사해 주세요.')
export function parseNaverPlace(raw) {
  const url = asUrl(raw)
  if (!url) return bad('이 값은 주소가 아니에요.', PLACE_HOW)
  const short = naverShort(url)
  if (short) return { ok: true, url: short }
  const host = url.hostname.toLowerCase()
  const parts = segments(url)
  if (host === 'map.naver.com' && parts[0] === 'p' && parts[1] === 'entry' && parts[2] === 'place' && /^\d{4,14}$/.test(parts[3] ?? '') && parts.length === 4) {
    return { ok: true, url: 'https://map.naver.com/p/entry/place/' + parts[3] }
  }
  if (['m.place.naver.com', 'place.naver.com'].includes(host) && /^[a-z]{3,24}$/.test(parts[0] ?? '') && /^\d{4,14}$/.test(parts[1] ?? '')) {
    return { ok: true, url: `https://m.place.naver.com/${parts[0]}/${parts[1]}/home` }
  }
  return bad('네이버 지도 장소 주소의 모양이 맞지 않아요.', PLACE_HOW)
}

const BIZ_HOW = ko('사업자등록증에 적힌 10자리 번호예요. 하이픈(-)은 있어도 없어도 돼요.')
export function parseBusinessNumber(raw) {
  const digits = typeof raw === 'string' || typeof raw === 'number' ? String(raw).replace(/[\s-]/g, '') : ''
  if (!/^\d{10}$/.test(digits)) return bad('사업자등록번호는 숫자 10자리여야 해요.', BIZ_HOW)
  const d = [...digits].map(Number)
  const sum = [1, 3, 7, 1, 3, 7, 1, 3, 5].reduce((total, weight, at) => total + d[at] * weight, 0) + Math.floor(d[8] * 5 / 10)
  if ((10 - (sum % 10)) % 10 !== d[9]) return bad('사업자등록번호의 검산 숫자가 맞지 않아요. 한 자리를 잘못 적었을 수 있어요.', BIZ_HOW)
  return { ok: true, digits, formatted: `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`,
    ftc: 'https://ftc.go.kr/bizCommPop.do?wrkr_no=' + digits }
}

export function parsePlainFact(raw, { max = 60, needsDigit = false } = {}) {
  const text = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : ''
  if (!text) return bad('비어 있어요.', '')
  if (text.length > max || /[<>{}]|https?:|www\./i.test(text) || (needsDigit && !/\d/.test(text))) return bad('이 값은 쓸 수 없어요.', '')
  return { ok: true, text }
}

const CODE_HOW = ko('구글 서치콘솔 또는 네이버 서치어드바이저의 "HTML 태그" 소유확인에서 content="…" 안의 값만 복사해 주세요.')
export function parseVerificationCode(raw) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  const code = (/\bcontent\s*=\s*["']([^"']+)["']/i.exec(text)?.[1] ?? text).trim()
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(code)) return bad('소유확인 코드의 모양이 맞지 않아요.', CODE_HOW)
  return { ok: true, code }
}

export function mapSearchLinks(address) {
  const text = typeof address === 'string' ? address.trim().replace(/\s+/g, ' ') : ''
  if (!text || text.length > 120) return undefined
  return {
    naver: 'https://map.naver.com/p/search/' + encodeURIComponent(text),
    kakao: 'https://map.kakao.com/link/search/' + encodeURIComponent(text),
  }
}

export const CHANNEL_FACTS = {
  kakao: ['kakao-channel', 'social-kakao'],
  booking: ['naver-booking'], talk: ['naver-talk'], place: ['naver-place'],
}
export const BUSINESS_FACTS = ['representative', 'business-number', 'mail-order-number', 'hosting', 'sells-online']

const firstFact = (facts, names) => names.map((name) => [name, facts?.[name]]).find(([, value]) => typeof value === 'string' && value.trim())

export function channelPlan(facts = {}) {
  const found = []
  const issues = []
  const read = (key, parse, make) => {
    const hit = firstFact(facts, CHANNEL_FACTS[key])
    if (!hit) return
    const parsed = parse(hit[1])
    if (!parsed.ok) { issues.push({ fact: hit[0], value: hit[1].slice(0, 80), problem: parsed.problem, howTo: parsed.howTo }); return }
    found.push(...make(parsed))
  }
  read('kakao', parseKakaoChannel, (k) => k.chat ? [{ id: 'kakao-chat', url: k.chat }] : [{ id: 'kakao-home', url: k.home }])
  read('booking', parseNaverBooking, (b) => [{ id: 'naver-booking', url: b.url }])
  read('talk', parseNaverTalk, (t) => [{ id: 'naver-talk', url: t.url }])
  let place
  const hit = firstFact(facts, CHANNEL_FACTS.place)
  if (hit) {
    const parsed = parseNaverPlace(hit[1])
    if (parsed.ok) place = { id: 'naver-place', url: parsed.url }
    else issues.push({ fact: hit[0], value: hit[1].slice(0, 80), problem: parsed.problem, howTo: parsed.howTo })
  }
  const search = mapSearchLinks(facts.address)
  const maps = [
    ...(place ? [place] : search ? [{ id: 'naver-search', url: search.naver }] : []),
    ...(search ? [{ id: 'kakao-search', url: search.kakao }] : []),
  ]
  return { channels: found, maps, issues }
}

export function businessPlan(facts = {}, brandName = '') {
  const issues = []
  const rows = []
  const add = (id, value) => rows.push({ id, value })
  const text = (key, options) => {
    if (typeof facts[key] !== 'string' || !facts[key].trim()) return undefined
    const parsed = parsePlainFact(facts[key], options)
    if (!parsed.ok) { issues.push({ fact: key, value: String(facts[key]).slice(0, 80), problem: parsed.problem, howTo: '' }); return undefined }
    return parsed.text
  }
  if (brandName) add('name', brandName)
  const representative = text('representative')
  if (representative) add('representative', representative)
  for (const key of ['address', 'phone', 'email']) if (typeof facts[key] === 'string' && facts[key].trim()) add(key, facts[key].trim())
  let ftc
  if (typeof facts['business-number'] === 'string' && facts['business-number'].trim()) {
    const parsed = parseBusinessNumber(facts['business-number'])
    if (parsed.ok) { add('business-number', parsed.formatted); ftc = parsed.ftc }
    else issues.push({ fact: 'business-number', value: String(facts['business-number']).slice(0, 80), problem: parsed.problem, howTo: parsed.howTo })
  }
  const mailOrder = text('mail-order-number', { max: 40, needsDigit: true })
  if (mailOrder) add('mail-order-number', mailOrder)
  const hosting = text('hosting')
  if (hosting) add('hosting', hosting)
  const sellsOnline = /^(?:yes|true|y|예|네)$/i.test(String(facts['sells-online'] ?? '').trim())
  const required = ['name', 'representative', 'address', 'phone', 'email', 'business-number', 'mail-order-number', 'hosting']
  const have = new Set(rows.map(({ id }) => id))
  return { rows, issues, sellsOnline, missing: required.filter((id) => !have.has(id)), ...(ftc && have.has('mail-order-number') ? { ftc } : {}) }
}
