import assert from 'node:assert/strict'
import test from 'node:test'
import { standInsOnly } from '../src/qa/stand-ins.mjs'

const ir = { verifiedFacts: { email: 'intro@harbortax.example', phone: '(503) 555-0188' } }
const truth = { gate: 'truthGate', code: 'TRUTH_PLACEHOLDER_TEXT', candidateId: 'a', found: [{ path: 'facts.email', text: '.example' }, { path: 'renderedText.0.0', text: '.example' }] }
const slop = { gate: 'antiSlop', code: 'PLACEHOLDER_TEXT', candidateId: 'a', route: '/' }

test('a sample address that is the only thing blocking is named as such, and anything else keeps the report ordinary', () => {
  const only = standInsOnly([truth, slop], ir)
  assert.equal(only.onlyThingLeft, true)
  assert.deepEqual(only.values, ['intro@harbortax.example'])
  assert.match(only.note, /no defect to fix/i)
  assert.match(only.publishing, /blocked/)
  assert.equal(standInsOnly([truth, { gate: 'mobileOverflow', code: 'THIN_PAGE' }], ir), undefined, 'a real defect beside it: no such claim')
  assert.equal(standInsOnly([], ir), undefined)
})
