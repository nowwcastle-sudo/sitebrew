import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { callTool } from '../src/cli/facade.mjs'
import { compileSiteToNextjs } from '../src/compiler/nextjs.mjs'
import { BRIEF_REFERENCE, normalizeBrief } from '../src/core/brief.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { renderPreviewHtml } from '../src/studio/shell.mjs'
import { composeArgs, withTemp } from './helpers.mjs'

const owner = {
  businessName: '솔빛 공방', tagline: '손으로 만드는 하루', language: 'Korean', purpose: '원데이 클래스 예약',
  phone: '010-1234-5678', email: 'hello@solbit.kr', openingHours: { 화요일: '10:00-18:00', 토요일: '11:00-16:00' },
  services: [{ name: '도자기 원데이', price: '45,000원', foo: 1 }, '캔들 만들기'],
  staff: [{ name: '김솔', role: '대표' }],
  faq: [{ q: '주차가 되나요?', a: '건물 뒤편에 있어요.' }],
  weird: { x: 1 },
}

async function compose(root, args) {
  const registry = new ProjectRegistry()
  const { projectId, projectRoot } = registry.registerProject({ projectDir: root })
  const result = await callTool('sitebrew_compose_candidates', { projectId, ...args }, registry)
  return { registry, projectRoot, projectId, result }
}

test('common owner fields reach the site and the unused ones are reported', () => withTemp(async (root) => {
  const { result, registry, projectRoot, projectId } = await compose(root, { brief: owner, contentCore: {} })
  assert.equal(result.ok, true, JSON.stringify(result))
  const html = renderPreviewHtml(result.data.ir)
  for (const text of ['10:00-18:00', '도자기 원데이', '캔들 만들기', '김솔', '주차가 되나요?']) assert.ok(html.includes(text), text)
  const report = result.data.inputReport
  assert.deepEqual(report.ignored.map((entry) => entry.path).sort(), ['services[0].foo', 'weird'])
  assert.deepEqual(report.contextOnly, ['purpose'])
  assert.equal(result.data.ir.locale, 'ko')
  assert.equal(compileSiteToNextjs({ registry, projectRoot, projectId, expectedRevision: 1, outputMode: 'static', ir: result.data.ir }).ok, true)
}))

test('a brief with no usable content is refused with the accepted fields', () => withTemp(async (root) => {
  const { result } = await compose(root, { brief: { purpose: 'a site' }, contentCore: {} })
  assert.equal(result.ok, false)
  assert.equal(result.code ?? result.blockers?.[0]?.code, 'INVALID_INPUT')
  assert.match(JSON.stringify(result), /Accepted fields/)
}))

test('explicit pages win: the owner lists still become sections to bind, but no page shows them', () => {
  const { brief, report } = normalizeBrief({
    brief: { name: 'A', services: ['x'], pages: [{ id: 'home', route: '/', title: 'A', sectionIds: ['hero'] }], sections: { hero: { id: 'hero', kind: 'block', props: {} } } },
  })
  assert.equal(brief.pages.length, 1)
  assert.deepEqual(brief.pages[0].sectionIds, ['hero'])
  assert.deepEqual(Object.keys(brief.sections).sort(), ['hero', 'services'])
  assert.ok(report.mapped.some((entry) => entry.from === 'services' && /available to bind/.test(entry.note)))
  assert.ok(!report.ignored.some((entry) => entry.path === 'services'))
})

test('the existing minimal brief is unchanged and an invalid language keeps ko with a warning', () => {
  const { brief, report } = normalizeBrief({ brief: composeArgs('p').brief, contentCore: composeArgs('p').contentCore })
  assert.equal(brief.pages, undefined)
  assert.equal(report.empty, false)
  assert.equal(normalizeBrief({ brief: { name: 'A', language: '??' } }).report.warnings.length, 1)
})

test('the shape guide lists every accepted name', () => {
  const doc = new URL('../../../docs/guides/brief.md', import.meta.url)
  if (!existsSync(doc)) return
  const text = readFileSync(doc, 'utf8')
  for (const name of ['businessName', 'openingHours', 'staff', 'faq', 'socials', 'bio', 'purpose', 'inputReport']) assert.ok(text.includes(name), name)
  assert.ok(BRIEF_REFERENCE.includes('docs/guides/brief.md'))
})

test('a waitlist brief without a form service says so, and with one connects a real form', () => withTemp(async (root) => {
  const brief = { name: 'Tidepool', language: 'en', waitlist: true, email: 'hello@tidepool.app', headline: 'Plan around the tide' }
  const open = await compose(root, { brief, contentCore: {} })
  assert.equal(open.result.ok, true, JSON.stringify(open.result))
  assert.equal(open.result.data.inputReport.forms.status, 'not-connected')
  assert.match(open.result.data.inputReport.warnings.join(' '), /collects nothing/)
  assert.equal(open.result.data.ir.forms.submitForm, undefined)
  const compiled = await callTool('sitebrew_compile', { projectId: open.projectId, expectedRevision: 1, outputMode: 'static', acceptDefaultCandidate: true }, open.registry)
  assert.deepEqual([compiled.data.forms.mode, compiled.data.forms.connected], ['link', false])
  assert.match(compiled.data.forms.message, /formEndpoint|endpoint/)
}))

test('a connected form is reported as connected and publishing waits for the privacy policy page', () => withTemp(async (root) => {
  const brief = { name: 'Tidepool', language: 'en', waitlist: true, email: 'hello@tidepool.app', formProvider: 'formspree', formEndpoint: 'https://formspree.io/f/abcdwxyz' }
  const { result } = await compose(root, { brief, contentCore: {} })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.deepEqual(result.data.ir.forms.submitForm, { provider: 'formspree', enabled: true, endpoint: 'https://formspree.io/f/abcdwxyz' })
  assert.equal(result.data.inputReport.forms.status, 'connected')
  assert.ok(result.data.ir.sections.contact)
  assert.deepEqual(result.blockers.map(({ code }) => code), ['TRUTH_PRIVACY_POLICY_MISSING'])
}))

test('the owner\'s own words and a social handle given on its own become facts the page may repeat', () => {
  const { brief } = normalizeBrief({ brief: { businessName: '달빛 베이커리', mainAction: '예약 픽업 주문은 전화나 문의 양식으로 받아요', purpose: '동네 손님 모으기', instagram: '@dalbit', tone: 'warm' }, contentCore: {} })
  assert.equal(brief.verifiedFacts['context-mainAction'], '예약 픽업 주문은 전화나 문의 양식으로 받아요')
  assert.equal(brief.verifiedFacts['social-instagram'], '@dalbit')
  assert.equal(brief.verifiedFacts['context-tone'], undefined, 'mood words are not claims to repeat')
})

test('the owner\'s limits reach the record as their own words, in any of the usual fields', () => withTemp(async (root) => {
  const brief = { name: 'Harbor Tax', phone: '(503) 555-0188', services: ['Tax returns'],
    notes: ['No photos yet.', 'Do not promise refunds or specific savings.'], constraints: 'Never ask for Social Security numbers by form.' }
  const { result } = await compose(root, { brief, contentCore: {} })
  assert.equal(result.ok, true, JSON.stringify(result))
  const facts = JSON.stringify(result.data.ir.verifiedFacts ?? result.data.ir)
  assert.match(facts, /Do not promise refunds or specific savings/)
  assert.match(facts, /Never ask for Social Security numbers/)
  assert.ok(result.data.inputReport.contextOnly.includes('notes') && result.data.inputReport.contextOnly.includes('constraints'))
}))
