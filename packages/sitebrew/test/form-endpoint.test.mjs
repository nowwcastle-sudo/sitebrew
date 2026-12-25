import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeBrief } from '../src/core/brief.mjs'
import { formEndpointProblem } from '../src/core/form-status.mjs'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { l1Patch } from '../src/core/l1.mjs'
import { composeArgs } from './helpers.mjs'

const formspree = (endpoint) => ({ provider: 'formspree', enabled: true, endpoint })

test('a form endpoint of the wrong kind is refused where it is set, with what the right one looks like', () => {
  assert.equal(formEndpointProblem(formspree('https://formspree.io/f/abcdwxyz')), undefined)
  assert.match(formEndpointProblem(formspree('https://formspree.io/forms/abcdwxyz/integration')), /page address, not the endpoint/)
  assert.match(formEndpointProblem(formspree('https://example.com/f/abcdwxyz')), /not a formspree\.io address/)
  assert.equal(formEndpointProblem({ provider: 'web3forms', enabled: true, endpoint: 'https://api.web3forms.com/submit', accessKey: 'abc-123' }), undefined)
  assert.match(formEndpointProblem({ provider: 'web3forms', enabled: true, endpoint: 'https://web3forms.com/' }), /api\.web3forms\.com\/submit/)
  assert.equal(formEndpointProblem({ provider: 'cf-worker', enabled: true, endpoint: 'https://forms.example.workers.dev/send' }), undefined, 'a Worker can be any https route')
  assert.equal(formEndpointProblem({ provider: 'formspree', enabled: false, endpoint: 'https://example.com/x' }), undefined, 'a form that is switched off is not judged')
  const ir = composeSiteIRFromBrief({ ...composeArgs('sb-form-endpoint'), contentCore: { headline: 'Kiln workshop' } })
  assert.throws(() => l1Patch(ir, { forms: { submitForm: formspree('https://formspree.io/forms/abcdwxyz/integration') } }), { code: 'INVALID_INPUT' })
  const brief = normalizeBrief({ brief: { name: 'Kiln', formProvider: 'formspree', formEndpoint: 'https://example.com/f/abc' }, contentCore: {} })
  assert.equal(brief.brief.forms?.submitForm, undefined)
  assert.ok(brief.report.warnings.some((warning) => /not a formspree\.io address.*not connected/.test(warning)))
})
