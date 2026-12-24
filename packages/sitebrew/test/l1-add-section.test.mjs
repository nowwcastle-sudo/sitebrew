import assert from 'node:assert/strict'
import test from 'node:test'
import { composeSiteIRFromBrief, validateSiteIR } from '../src/core/ir.mjs'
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
