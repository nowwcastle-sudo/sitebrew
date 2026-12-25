import assert from 'node:assert/strict'
import test from 'node:test'
import { designPlan } from '../src/core/design-plan.mjs'
import { runPreflight } from '../src/core/preflight.mjs'

test('design plan: three concepts for every model but Sonnet, six kept to three for Sonnet, one number can be forced, preflight carries it', () => {
  const plan = designPlan({})
  assert.deepEqual([plan.concepts, plan.keep, plan.models.sonnet], [3, 3, { concepts: 6, keep: 3 }])
  assert.match(plan.instruction, /Sonnet model makes 6 and keeps 3.*candidates\.md/)
  const forced = designPlan({ SITEBREW_DESIGN_CONCEPTS: '6' })
  assert.deepEqual([forced.concepts, forced.keep, forced.models], [6, 3, {}])
  const off = designPlan({ SITEBREW_DESIGN_CONCEPTS: '3' })
  assert.deepEqual([off.concepts, Object.keys(off.models).length], [3, 0])
  assert.doesNotMatch(off.instruction, /candidates\.md/)
  assert.equal(designPlan({ SITEBREW_DESIGN_CONCEPTS: '99' }).concepts, 3, 'a number out of range is ignored')
  assert.equal(runPreflight({ checkBrowser: false }).data.designPlan.concepts, 3)
})
