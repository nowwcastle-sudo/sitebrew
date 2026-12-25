import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { callTool } from '../src/cli/facade.mjs'
import { compileSiteToNextjs } from '../src/compiler/nextjs.mjs'
import { internationalPhone, jsonLdText, searchReadiness } from '../src/compiler/search-ready.mjs'
import { normalizeBrief } from '../src/core/brief.mjs'
import { parseVerificationCode } from '../src/core/channels.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { withTemp } from './helpers.mjs'

const view = (facts, extra = {}) => ({ locale: 'ko', brand: { name: '솔빛 공방' }, trade: undefined, verifiedFacts: facts, ...extra })
const FULL = { address: '서울 마포구 월드컵로 1', phone: '02-555-0142', email: 'hi@solbit.kr', hours: '평일 10:00-18:00, 토 11:00-16:00, 일 휴무',
  'social-instagram': 'https://instagram.com/solbit', 'social-kakao': 'https://pf.kakao.com/_ZeUTxl/chat', 'naver-place': 'https://naver.me/FLEP2ctv' }

test('LocalBusiness comes only from the owner\'s facts, with hours grouped and the Korean phone in +82 form', () => {
  const { jsonLd, report } = searchReadiness(view(FULL), { siteUrl: 'https://solbit.kr' })
  assert.deepEqual(jsonLd, {
    '@context': 'https://schema.org', '@type': 'LocalBusiness', name: '솔빛 공방',
    address: { '@type': 'PostalAddress', streetAddress: '서울 마포구 월드컵로 1', addressCountry: 'KR' },
    url: 'https://solbit.kr', telephone: '+82-2-555-0142', email: 'hi@solbit.kr',
    openingHoursSpecification: [
      { '@type': 'OpeningHoursSpecification', dayOfWeek: ['https://schema.org/Monday', 'https://schema.org/Tuesday', 'https://schema.org/Wednesday', 'https://schema.org/Thursday', 'https://schema.org/Friday'], opens: '10:00', closes: '18:00' },
      { '@type': 'OpeningHoursSpecification', dayOfWeek: 'https://schema.org/Saturday', opens: '11:00', closes: '16:00' },
    ],
    sameAs: ['https://instagram.com/solbit', 'https://pf.kakao.com/_ZeUTxl', 'https://naver.me/FLEP2ctv'],
  })
  assert.deepEqual(report.jsonLd.properties, ['name', 'address', 'url', 'telephone', 'email', 'openingHoursSpecification', 'sameAs'])
  assert.ok(report.notIncluded.some(({ item }) => /aggregateRating/.test(item)))
})

test('never a rating, review, price range, coordinates or picture, whatever the facts say', () => {
  const { jsonLd } = searchReadiness(view({ ...FULL, rating: '4.9', priceRange: '$$', reviews: '120', geo: '37,127', image: 'https://x/y.jpg', 'aggregate-rating': '5' }), { siteUrl: 'https://solbit.kr' })
  for (const key of ['aggregateRating', 'review', 'priceRange', 'geo', 'image']) assert.equal(Object.hasOwn(jsonLd, key), false, key)
})

test('without an address nothing is written and the reason is reported; without a site address the url is left out and said so', () => {
  const none = searchReadiness(view({ phone: FULL.phone }), { siteUrl: 'https://solbit.kr' })
  assert.equal(none.jsonLd, undefined)
  assert.match(none.report.notIncluded[0].why, /address is missing/)
  const noUrl = searchReadiness(view(FULL))
  assert.equal(noUrl.jsonLd.url, undefined)
  assert.ok(noUrl.report.notIncluded.some(({ item }) => item === 'url'))
  assert.match(noUrl.report.ownerTodo.join(' '), /siteUrl/)
})

test('hours that mention a holiday or cannot be read are left out of the markup and said so; the rest stays', () => {
  const holiday = searchReadiness(view({ ...FULL, hours: '평일 09:00-18:00 (공휴일 휴무)' }), { siteUrl: 'https://solbit.kr' })
  assert.equal(holiday.jsonLd.openingHoursSpecification, undefined)
  assert.equal(holiday.jsonLd.name, '솔빛 공방')
  assert.match(holiday.report.notIncluded.find(({ item }) => item === 'openingHoursSpecification').why, /holiday/)
  const lunch = searchReadiness(view({ ...FULL, hours: '평일 09:00-12:00, 14:00-18:00' }), { siteUrl: 'https://solbit.kr' })
  assert.equal(lunch.jsonLd.openingHoursSpecification, undefined)
})

test('the type is a parent class from a sure trade, else LocalBusiness; an English site gets no country and no +82', () => {
  assert.equal(searchReadiness(view(FULL, { trade: 'food' })).jsonLd['@type'], 'FoodEstablishment')
  assert.equal(searchReadiness(view(FULL, { trade: 'professional' })).jsonLd['@type'], 'ProfessionalService')
  assert.equal(searchReadiness(view(FULL, { trade: 'visual' })).jsonLd['@type'], 'LocalBusiness')
  const english = searchReadiness(view({ ...FULL, address: '12 High St, Leeds' }, { locale: 'en' })).jsonLd
  assert.equal(english.address.addressCountry, undefined)
  assert.equal(english.telephone, '02-555-0142')
})

test('phone numbers: Korean domestic forms convert, anything else stays as written', () => {
  const cases = [['02-555-0142', true, '+82-2-555-0142'], ['010-1234-5678', true, '+82-10-1234-5678'], ['031-123-4567', true, '+82-31-123-4567'],
    ['+82 10 1234 5678', true, '+82 10 1234 5678'], ['1588-1234', true, '1588-1234'], ['02-555-0142', false, '02-555-0142'], ['', true, undefined]]
  for (const [input, korean, expected] of cases) assert.equal(internationalPhone(input, korean), expected, input)
})

test('a name that tries to close the script tag stays data', () => {
  const { jsonLd } = searchReadiness(view({ address: 'a' }, { brand: { name: '</script><script>alert(1)</script>&' } }))
  const text = jsonLdText(jsonLd)
  assert.doesNotMatch(text, /[<>&]/)
  assert.equal(JSON.parse(text).name, '</script><script>alert(1)</script>&')
})

test('ownership codes: a pasted meta tag gives its content; a wrong shape is dropped with a reason', () => {
  assert.equal(parseVerificationCode('<meta name="naver-site-verification" content="abcDEF1234567890abcdef" />').code, 'abcDEF1234567890abcdef')
  assert.equal(parseVerificationCode('short').ok, false)
  assert.equal(parseVerificationCode('has space and <b>').ok, false)
  const given = normalizeBrief({ brief: { name: '솔빛', naverVerification: '<meta name="naver-site-verification" content="abcDEF1234567890abcdef" />', googleVerification: 'no good' } })
  assert.equal(given.brief.verifiedFacts['naver-verification'], 'abcDEF1234567890abcdef')
  assert.equal(given.brief.verifiedFacts['google-verification'], undefined)
  assert.match(given.report.warnings.join('\n'), /google-verification was not used/)
  const { verification } = searchReadiness(view({ ...FULL, 'google-verification': 'bad', 'naver-verification': 'abcDEF1234567890abcdef' }))
  assert.deepEqual(verification, { naver: 'abcDEF1234567890abcdef' })
})

test('compiled site: the data block is on the home page only, once, the codes are in the layout head metadata, and the report says what was left out', async () => {
  const filesUnder = (dir) => readdirSync(dir).flatMap((name) => name === 'node_modules' || name.startsWith('.') ? [] : statSync(join(dir, name)).isDirectory() ? filesUnder(join(dir, name)) : [join(dir, name)])
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId, projectRoot } = registry.registerProject({ projectDir: root })
    const page = (route) => ({ concept: 'x', fonts: ['Pretendard'], css: 'h1{font-size:2rem}', pages: { '/': '<main><h1>{{brand.name}}</h1><p>{{facts.phone}} {{facts.address}} {{facts.email}} {{facts.hours}}</p><a href="/visit">visit</a></main>', '/visit': '<main><h1>{{brand.name}}</h1><p>{{facts.phone}}</p><a href="/">home</a></main>' }, route })
    const result = await callTool('sitebrew_compose_candidates', { projectId, brief: { name: '솔빛 공방', language: 'ko', phone: '02-555-0142', email: 'hi@solbit.kr', address: '서울 마포구 월드컵로 1',
      hours: '평일 10:00-18:00, 토 11:00-16:00, 일 휴무', siteUrl: 'https://solbit.kr', naverVerification: 'abcDEF1234567890abcdef', googleVerification: 'zyxWVU9876543210zyxwvu' },
    contentCore: { pages: [{ id: 'home', route: '/', title: '솔빛 공방', sectionIds: [] }, { id: 'visit', route: '/visit', title: '오시는 길', sectionIds: [] }], candidates: { a: { design: page() }, b: { design: page() }, c: { design: page() } } } }, registry)
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 500))
    const compiled = compileSiteToNextjs({ registry, projectRoot, projectId, expectedRevision: 1, outputMode: 'static', ir: result.data.ir })
    assert.equal(compiled.ok, true)
    assert.deepEqual(compiled.data.searchReady.jsonLd.properties.slice(0, 2), ['name', 'address'])
    assert.deepEqual(compiled.data.searchReady.verification, ['google', 'naver'])
    const home = readFileSync(join(projectRoot, 'app/page.tsx'), 'utf8')
    const visit = readFileSync(join(projectRoot, 'app/visit/page.tsx'), 'utf8')
    assert.equal((home.match(/application\/ld\+json/g) ?? []).length, 1)
    assert.doesNotMatch(visit, /ld\+json/)
    assert.match(home, /\+82-2-555-0142/)
    const layout = readFileSync(join(projectRoot, 'app/layout.tsx'), 'utf8')
    assert.match(layout, /"verification":\{"google":"zyxWVU9876543210zyxwvu","other":\{"naver-site-verification":"abcDEF1234567890abcdef"\}\}/)
    assert.ok(filesUnder(projectRoot).length > 5)
  })
})
