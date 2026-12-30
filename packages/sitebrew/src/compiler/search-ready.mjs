// Search and AI readiness from the owner's own record: one LocalBusiness JSON-LD block for the home page and the search-console
// ownership tags. Everything comes from verified facts; nothing the owner did not give is written (no rating, no price range, no
// coordinates, no picture). Pure: facts in, plain data out. The compiler decides where it goes.
//
// Sources (checked 2026-12-25): Google "LocalBusiness structured data" (required: name, address; recommended: telephone, url, openingHoursSpecification;
// use the most specific subtype), Google "General structured data guidelines" (do not mark up what a visitor cannot see; fewer but accurate),
// Naver Search Advisor (ownership meta tag must be in <head>; the home page may list related channels with sameAs).
// llms.txt is deliberately not produced: Google says search does not use it and no AI vendor documents reading it.
import { channelPlan, parseVerificationCode } from '../core/channels.mjs'
import { openNowPlan } from '../design/pieces.mjs'

// A parent class only, never a guess at a specific kind of shop. Unknown trade stays LocalBusiness.
const TYPE_BY_TRADE = { food: 'FoodEstablishment', care: 'MedicalBusiness', wellness: 'HealthAndBeautyBusiness', professional: 'ProfessionalService' }
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const HANGUL = /[가-힣]/
const SOCIAL = /^social-(?!kakao$)[a-z0-9-]+$/

const hhmm = (minutes) => String(Math.floor(minutes / 60) % 24).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0')

// Korean domestic numbers become +82 form (Google wants the country code). Anything else stays as the owner wrote it.
export function internationalPhone(phone, korean) {
  const text = typeof phone === 'string' ? phone.trim() : ''
  if (!text) return undefined
  const digits = text.replace(/[^\d]/g, '')
  const domestic = /^0(?:2|[3-6]\d|10|70|80)\d{7,8}$/.test(digits)
  if (!korean || !domestic || /^\+/.test(text)) return text
  const national = digits.slice(1)
  const area = national.startsWith('2') ? 1 : 2
  return '+82-' + national.slice(0, area) + '-' + national.slice(area, national.length - 4) + '-' + national.slice(-4)
}

const hoursSpec = (week) => {
  const groups = new Map()
  for (const day of [1, 2, 3, 4, 5, 6, 0]) {
    const range = week[day]
    if (!range) continue
    const key = range.join('-')
    groups.set(key, [...(groups.get(key) ?? []), 'https://schema.org/' + DAYS[day]])
  }
  return [...groups].map(([key, dayOfWeek]) => {
    const [opens, closes] = key.split('-').map(Number)
    return { '@type': 'OpeningHoursSpecification', dayOfWeek: dayOfWeek.length === 1 ? dayOfWeek[0] : dayOfWeek, opens: hhmm(opens), closes: hhmm(closes) }
  })
}

// What goes in, what stays out and why. `jsonLd` is undefined when the required facts (name and address) are missing.
export function searchReadiness(view, { siteUrl } = {}) {
  const facts = view.verifiedFacts ?? {}
  const korean = /^ko/i.test(view.locale ?? '')
  const name = view.brand?.name
  const address = typeof facts.address === 'string' ? facts.address.trim().replace(/\s+/g, ' ') : ''
  const included = []
  const left = []
  const verification = {}
  for (const [key, label] of [['google-verification', 'google'], ['naver-verification', 'naver']]) {
    if (facts[key] === undefined) continue
    const parsed = parseVerificationCode(String(facts[key]))
    if (parsed.ok) verification[label] = parsed.code
    else left.push({ item: key, why: 'the value is not a verification code (letters, digits, - and _, 8 to 128 characters)' })
  }
  const report = (jsonLd) => ({ jsonLd: jsonLd ? { type: jsonLd['@type'], properties: included } : null, verification: Object.keys(verification), notIncluded: left,
    ownerTodo: [
      ...[['google', 'Google Search Console', 'google-verification'], ['naver', 'Naver Search Advisor', 'naver-verification']].filter(([label]) => !verification[label])
        .map(([, console, fact]) => `Register the site in ${console}, then give its ownership code as the fact ${fact}.`),
      ...(siteUrl ? ['Submit ' + siteUrl.replace(/\/$/, '') + '/sitemap.xml in both consoles.'] : ['Give the final site address (siteUrl); sitemap and canonical links need it.']),
    ] })
  if (!name || !address) {
    left.push({ item: 'LocalBusiness', why: !name ? 'the business name is missing' : 'the address is missing (Google requires name and address)' })
    return { verification, report: report(null) }
  }
  const jsonLd = { '@context': 'https://schema.org', '@type': TYPE_BY_TRADE[view.trade] ?? 'LocalBusiness', name }
  included.push('name')
  jsonLd.address = { '@type': 'PostalAddress', streetAddress: address, ...(HANGUL.test(address) ? { addressCountry: 'KR' } : {}) }
  included.push('address')
  if (siteUrl) { jsonLd.url = siteUrl; included.push('url') } else left.push({ item: 'url', why: 'no site address (siteUrl) is set yet' })
  const phone = internationalPhone(facts.phone, korean)
  if (phone) { jsonLd.telephone = phone; included.push('telephone') }
  if (typeof facts.email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(facts.email.trim())) { jsonLd.email = facts.email.trim(); included.push('email') }
  if (typeof facts.hours === 'string' && facts.hours.trim()) {
    const plan = openNowPlan(facts, view.locale)
    if (plan.config && !plan.config.holiday) { jsonLd.openingHoursSpecification = hoursSpec(plan.config.week); included.push('openingHoursSpecification') }
    else left.push({ item: 'openingHoursSpecification', why: plan.config?.holiday ? 'the hours mention holidays, which this format cannot say' : plan.reason })
  }
  const channel = channelPlan(facts)
  const sameAs = [...new Set([
    ...Object.entries(facts).filter(([key, value]) => SOCIAL.test(key) && typeof value === 'string' && /^https:\/\/[^\s\\]+$/.test(value.trim())).map(([, value]) => value.trim()),
    ...channel.channels.filter(({ id }) => id.startsWith('kakao') || id === 'naver-talk' || id === 'naver-booking')
      .map(({ id, url }) => id.startsWith('kakao') ? url.replace(/\/chat$/, '') : url),
    ...(facts['naver-place'] && channel.maps.find(({ id }) => id === 'naver-place') ? [channel.maps.find(({ id }) => id === 'naver-place').url] : []),
  ])]
  if (sameAs.length) { jsonLd.sameAs = sameAs; included.push('sameAs') }
  // Never from facts: ratings, reviews, price range, coordinates, images. The owner has not given them, and Google asks for none of them to be invented.
  left.push({ item: 'aggregateRating, review, priceRange, geo, image', why: 'not given by the owner; never invented' })
  return { jsonLd, verification, report: report(jsonLd) }
}

// JSON-LD as a script body that cannot close its own tag.
export const jsonLdText = (jsonLd) => JSON.stringify(jsonLd).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
