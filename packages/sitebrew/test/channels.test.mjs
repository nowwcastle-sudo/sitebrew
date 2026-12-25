import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveCandidate } from '../src/core/ir.mjs'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { normalizeBrief } from '../src/core/brief.mjs'
import { businessPlan, channelPlan, parseBusinessNumber, parseKakaoChannel, parseNaverBooking, parseNaverPlace, parseNaverTalk } from '../src/core/channels.mjs'
import { designBlockers } from '../src/design/index.mjs'
import { pieceAvailability } from '../src/design/pieces.mjs'
import { renderPreviewHtml } from '../src/studio/shell.mjs'
import { brief } from './design-fixtures.mjs'

const withFacts = (html, facts, locale = 'ko') => {
  const base = brief(html)
  base.contentCore.verifiedFacts = { phone: '02-3446-8821', ...facts }
  base.contentCore.locale = locale
  return composeSiteIRFromBrief(base)
}
const channelsHtml = '<main><h1>{{brand.name}}</h1><div class="ch" data-sb-piece="channels"></div><div class="map" data-sb-piece="map-links"></div><footer class="biz" data-sb-piece="business-info"></footer></main>'

test('Kakao Talk channel: home, chat and bare id are accepted; other hosts, ids and paths are not', () => {
  assert.deepEqual(parseKakaoChannel('https://pf.kakao.com/_ZeUTxl'), { ok: true, id: '_ZeUTxl', home: 'https://pf.kakao.com/_ZeUTxl' })
  assert.equal(parseKakaoChannel('http://pf.kakao.com/_ZeUTxl/chat?utm_source=x#top').chat, 'https://pf.kakao.com/_ZeUTxl/chat')
  assert.equal(parseKakaoChannel('_ZeUTxl').home, 'https://pf.kakao.com/_ZeUTxl')
  assert.equal(parseKakaoChannel('https://pf.kakao.com/_ZeUTxl/friend').chat, undefined)
  for (const wrong of ['https://open.kakao.com/o/gAbCdEf', 'https://pf.kakao.com/ZeUTxl', 'https://pf.kakao.com/_ZeUTxl/admin', 'https://evil.example/pf.kakao.com/_ab12',
    'https://user:pw@pf.kakao.com/_ZeUTxl', 'javascript:alert(1)', '@mychannel', '']) assert.equal(parseKakaoChannel(wrong).ok, false, wrong)
  assert.match(parseKakaoChannel('https://example.com').howTo, /홍보하기/)
})

test('Naver links: booking, Talk Talk, place and share links keep their shape and lose tracking', () => {
  assert.equal(parseNaverBooking('https://m.booking.naver.com/booking/6/bizes/1234?area=ple#x').url, 'https://booking.naver.com/booking/6/bizes/1234')
  assert.equal(parseNaverBooking('https://naver.me/FLEP2ctv').url, 'https://naver.me/FLEP2ctv')
  assert.equal(parseNaverBooking('https://booking.naver.com/booking/6/other/1234').ok, false)
  assert.equal(parseNaverBooking('https://booking.naver.com.evil.example/booking/6/bizes/1').ok, false)
  assert.equal(parseNaverTalk('https://talk.naver.com/ct/w4te72').url, 'https://talk.naver.com/ct/w4te72')
  assert.equal(parseNaverTalk('https://talk.naver.com/profile/shop-1').url, 'https://talk.naver.com/profile/shop-1')
  assert.equal(parseNaverTalk('https://talk.naver.com/x/abc').ok, false)
  assert.equal(parseNaverPlace('https://map.naver.com/p/entry/place/1234567?c=15,0,0,0,dh').url, 'https://map.naver.com/p/entry/place/1234567')
  assert.equal(parseNaverPlace('https://place.naver.com/restaurant/1234567/home').url, 'https://m.place.naver.com/restaurant/1234567/home')
  assert.equal(parseNaverPlace('https://map.naver.com/p/search/anything').ok, false)
})

test('business registration number: the check digit is verified, hyphens are optional', () => {
  assert.deepEqual(parseBusinessNumber('220-81-83676'), { ok: true, digits: '2208183676', formatted: '220-81-83676', ftc: 'https://ftc.go.kr/bizCommPop.do?wrkr_no=2208183676' })
  assert.equal(parseBusinessNumber('2208183676').ok, true)
  for (const wrong of ['2208183677', '220-81-8367', '22081836766', 'abcdefghij', '']) assert.equal(parseBusinessNumber(wrong).ok, false, wrong)
})

test('channel and map buttons come only from the owner\'s facts; with none the host is hidden and no placeholder appears', () => {
  const none = renderPreviewHtml(withFacts(channelsHtml, {}), { candidateId: 'a' })
  assert.match(none, /class="ch" data-sb-piece="channels" hidden/)
  assert.doesNotMatch(none, /pf\.kakao\.com|booking\.naver|map\.naver|준비 중/)
  const some = renderPreviewHtml(withFacts(channelsHtml, { 'social-kakao': 'https://pf.kakao.com/_ZeUTxl/chat', 'naver-booking': 'https://booking.naver.com/booking/6/bizes/1234', address: '서울 강남구 "테헤란로" 1' }), { candidateId: 'a' })
  assert.match(some, /<a href="https:\/\/pf\.kakao\.com\/_ZeUTxl\/chat" target="_blank" rel="noopener noreferrer" data-sb-channel="kakao-chat">카카오톡으로 문의<\/a>/)
  assert.match(some, /data-sb-channel="naver-booking">네이버 예약<\/a>/)
  assert.match(some, /href="https:\/\/map\.naver\.com\/p\/search\/%EC%84%9C%EC%9A%B8[^"]*%22%ED%85%8C%ED%97%A4%EB%9E%80%EB%A1%9C%22%201"/)
  assert.match(some, /href="https:\/\/map\.kakao\.com\/link\/search\//)
  assert.doesNotMatch(some, /naver-talk/)
  assert.match(some, /class="biz" data-sb-piece="business-info" hidden/, 'name, address and phone alone do not make a business-information block')
  const english = renderPreviewHtml(withFacts(channelsHtml, { 'naver-talk': 'https://talk.naver.com/ct/w4te72' }, 'en'), { candidateId: 'a' })
  assert.match(english, />Chat on Naver Talk Talk<\/a>/)
})

test('a given channel that has the wrong shape draws nothing and is reported with how to copy it again', () => {
  const plan = channelPlan({ 'naver-booking': 'https://example.com/book', 'naver-place': 'https://map.naver.com/p/search/x', address: '' })
  assert.deepEqual([plan.channels, plan.maps], [[], []])
  assert.deepEqual(plan.issues.map(({ fact }) => fact), ['naver-booking', 'naver-place'])
  assert.match(plan.issues[0].howTo, /예약 URL 복사/)
  const view = resolveCandidate(withFacts(channelsHtml, { 'naver-booking': 'https://example.com/book' }), 'a')
  const availability = pieceAvailability(view)
  assert.equal(availability.channels.available, false)
  assert.match(availability.channels.reason, /naver-booking/)
  assert.equal(availability['map-links'].available, false)
})

test('a Naver Map place link wins over the address search; Kakao Map search still follows', () => {
  const plan = channelPlan({ 'naver-place': 'https://naver.me/FLEP2ctv', address: '서울 강남구 테헤란로 1' })
  assert.deepEqual(plan.maps.map(({ id }) => id), ['naver-place', 'kakao-search'])
})

test('business information shows only what the owner gave; the FTC link needs a mail-order number', () => {
  const given = { representative: '김하루', 'business-number': '220-81-83676', address: '서울 강남구 테헤란로 1', hosting: 'Vercel Inc.' }
  const html = renderPreviewHtml(withFacts(channelsHtml, given), { candidateId: 'a' })
  assert.match(html, /<dt>상호<\/dt><dd>하루 제과점<\/dd>/)
  assert.match(html, /<dt>사업자등록번호<\/dt><dd>220-81-83676<\/dd>/)
  assert.doesNotMatch(html, /bizCommPop|통신판매업 신고번호|이메일/)
  const full = renderPreviewHtml(withFacts(channelsHtml, { ...given, 'mail-order-number': '제2026-서울강남-0123호' }), { candidateId: 'a' })
  assert.match(full, /제2026-서울강남-0123호 <a href="https:\/\/ftc\.go\.kr\/bizCommPop\.do\?wrkr_no=2208183676"[^>]*>사업자정보확인<\/a>/)
  const bad = businessPlan({ representative: '<script>x</script>', 'business-number': '2208183677' }, '가게')
  assert.deepEqual(bad.issues.map(({ fact }) => fact), ['representative', 'business-number'])
  assert.deepEqual(bad.rows.map(({ id }) => id), ['name'])
})

test('a shop that sells online is held until its business information is complete and shown; an information site is not', () => {
  const codes = (ir) => designBlockers(resolveCandidate(ir, 'a')).map(({ code }) => code).filter((code) => code.startsWith('DESIGN_BUSINESS'))
  assert.deepEqual(codes(withFacts(channelsHtml, { representative: '김하루' })), [])
  const incomplete = designBlockers(resolveCandidate(withFacts(channelsHtml, { 'sells-online': 'yes', representative: '김하루' }), 'a')).find(({ code }) => code === 'DESIGN_BUSINESS_INFO_INCOMPLETE')
  assert.deepEqual(incomplete.missing, ['address', 'email', 'business-number', 'mail-order-number', 'hosting'])
  const complete = { 'sells-online': 'yes', representative: '김하루', address: '서울', email: 'a@b.kr', 'business-number': '2208183676', 'mail-order-number': '제2026-서울강남-0123호', hosting: 'Vercel Inc.' }
  assert.deepEqual(codes(withFacts(channelsHtml, complete)), [])
  assert.deepEqual(codes(withFacts('<main><h1>{{brand.name}}</h1></main>', complete)), ['DESIGN_BUSINESS_INFO_NOT_SHOWN'])
})

test('brief intake keeps valid channel facts, drops wrong ones with a reason, and reads sellsOnline: true', () => {
  const good = normalizeBrief({ brief: { name: '하루', kakao: 'https://pf.kakao.com/_ZeUTxl', naverBooking: 'https://booking.naver.com/booking/6/bizes/1234', businessNumber: '220-81-83676', sellsOnline: true } })
  assert.deepEqual([good.brief.verifiedFacts['social-kakao'], good.brief.verifiedFacts['naver-booking'], good.brief.verifiedFacts['business-number'], good.brief.verifiedFacts['sells-online']],
    ['https://pf.kakao.com/_ZeUTxl', 'https://booking.naver.com/booking/6/bizes/1234', '220-81-83676', 'yes'])
  const wrong = normalizeBrief({ brief: { name: '하루', kakao: 'https://example.com/x', naverBooking: 'https://example.com/book', businessNumber: '2208183677', representative: 'https://x.example' } })
  assert.equal(wrong.brief.verifiedFacts['naver-booking'], undefined)
  assert.equal(wrong.brief.verifiedFacts['business-number'], undefined)
  assert.equal(wrong.brief.verifiedFacts.representative, undefined)
  const warnings = wrong.report.warnings.join('\n')
  assert.match(warnings, /naver-booking was not used/)
  assert.match(warnings, /business-number was not used: .*검산/)
  assert.match(warnings, /no KakaoTalk button is made/)
})

test('end to end: owner fields in a brief reach the compiled site as real links on every candidate', async () => {
  const { callTool } = await import('../src/cli/facade.mjs')
  const { compileSiteToNextjs } = await import('../src/compiler/nextjs.mjs')
  const { ProjectRegistry } = await import('../src/core/project.mjs')
  const { withTemp } = await import('./helpers.mjs')
  const { readdirSync, readFileSync, statSync } = await import('node:fs')
  const { join } = await import('node:path')
  const filesUnder = (dir) => readdirSync(dir).flatMap((name) => name === 'node_modules' || name.startsWith('.') ? [] : statSync(join(dir, name)).isDirectory() ? filesUnder(join(dir, name)) : [join(dir, name)])
  await withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId, projectRoot } = registry.registerProject({ projectDir: root })
    const design = { concept: 'channels', fonts: ['Pretendard'], css: 'h1{font-size:2rem}', pages: { '/': '<main><h1>{{brand.name}}</h1><div class="ch" data-sb-piece="channels"></div><div class="biz" data-sb-piece="business-info"></div><p>{{facts.phone}} {{facts.address}} {{facts.email}} {{facts.hours}}</p></main>' } }
    const result = await callTool('sitebrew_compose_candidates', { projectId, brief: { name: '솔빛 공방', language: 'ko', phone: '02-555-0142', email: 'hi@solbit.kr', address: '서울 마포구 1', hours: '매일 10:00-18:00',
      kakao: 'https://pf.kakao.com/_ZeUTxl/chat', naverBooking: 'https://booking.naver.com/booking/6/bizes/1234', representative: '김솔', businessNumber: '220-81-83676' },
    contentCore: { candidates: { a: { design }, b: { design }, c: { design } } } }, registry)
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 600))
    const ir = result.data.ir
    for (const id of ['a', 'b', 'c']) assert.match(renderPreviewHtml(ir, { candidateId: id }), /data-sb-channel="kakao-chat"/)
    assert.equal(compileSiteToNextjs({ registry, projectRoot, projectId, expectedRevision: 1, outputMode: 'static', ir }).ok, true)
    const compiled = filesUnder(projectRoot).map((file) => readFileSync(file, 'utf8')).join('\n')
    assert.match(compiled, /https:\/\/pf\.kakao\.com\/_ZeUTxl\/chat/)
    assert.match(compiled, /https:\/\/booking\.naver\.com\/booking\/6\/bizes\/1234/)
    assert.match(compiled, /220-81-83676/)
  })
})
