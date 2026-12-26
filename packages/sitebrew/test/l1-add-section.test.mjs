import assert from 'node:assert/strict'
import test from 'node:test'
import { composeSiteIRFromBrief, describeIrErrors, validateSiteIR } from '../src/core/ir.mjs'
import { l1Patch } from '../src/core/l1.mjs'
import { composeArgs } from './helpers.mjs'

const base = () => composeSiteIRFromBrief(composeArgs('p1'))
const faq = { id: 'faq', componentId: 'faq/split-accordion', props: { title: '자주 묻는 질문', faqs: [{ question: '주차?', answer: '가능해요' }] } }

test('an L1 patch can add a section after a given one and the result stays a valid site', () => {
  const ir = base()
  const next = l1Patch(ir, { patch: { addSections: [{ section: faq, afterSectionId: ir.pages[0].sectionIds[0] }] } })
  assert.deepEqual(next.pages[0].sectionIds, [ir.pages[0].sectionIds[0], 'faq', ...ir.pages[0].sectionIds.slice(1)])
  assert.deepEqual(validateSiteIR(next).errors, [])
  assert.equal(ir.sections.faq, undefined)
})

test('adding a section that exists, or after one that is not on the page, is refused with a pointer to the fix', () => {
  const ir = base()
  assert.throws(() => l1Patch(ir, { patch: { addSections: [{ section: { ...faq, id: ir.pages[0].sectionIds[0] } }] } }), /already exists/)
  assert.throws(() => l1Patch(ir, { patch: { addSections: [{ section: faq, afterSectionId: 'nope' }] } }), /not on page/)
})

test('a legal page can be added and filled in one patch, and the privacy rule then passes', () => {
  const ir = base()
  const next = l1Patch(ir, { patch: {
    addPages: [{ id: 'privacy', route: '/privacy', title: '개인정보처리방침', legal: true }],
    addSections: [{ pageId: 'privacy', section: { id: 'privacy-body', componentId: 'content/editorial', props: { title: '개인정보처리방침', body: '처리 목적과 보유 기간을 안내합니다.' } } }],
  } })
  const page = next.pages.find(({ id }) => id === 'privacy')
  assert.deepEqual([page.legal, page.sectionIds], [true, ['privacy-body']])
  assert.deepEqual(validateSiteIR(next).errors, [])
  assert.throws(() => l1Patch(ir, { patch: { addPages: [{ id: 'privacy', route: ir.pages[0].route, title: 'x' }] } }), /already exists/)
})

test('an L1 patch with a color phrase is refused with the field and a fix instead of failing later in compile', () => {
  const ir = base()
  const bad = l1Patch(ir, { patch: { brand: { colors: { primary: 'warm orange' } } } })
  const { valid, errors } = validateSiteIR(bad)
  assert.equal(valid, false)
  assert.deepEqual(errors, ['ir.brand.colors.primary'])
  assert.match(describeIrErrors(errors), /ir\.brand\.colors\.primary.*not a phrase like "warm orange"/)
  assert.equal(validateSiteIR(l1Patch(ir, { patch: { brand: { colors: { primary: '#d9731a', dark: { primary: 'oklch(0.7 0.15 60)' } } } } })).valid, true)
})
