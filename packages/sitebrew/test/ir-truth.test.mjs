
import assert from 'node:assert/strict'
import test from 'node:test'
import { composeSiteIRFromBrief, resolveCandidate, validateSiteIR } from '../src/core/ir.mjs'
import { runTruthGate } from '../src/core/truth.mjs'

const draft = (brief = {}, contentCore = {}, deltas) => composeSiteIRFromBrief({ projectId: 'test-project', brief, contentCore, deltas })
const codes = (result) => result.blockers.map(({ code }) => code)

test('composition fills defaults and preserves supplied IR data without inferring verified contacts', () => {
  const ir = draft({
    name: 'Solbit Studio', locale: 'en', locales: ['en', 'ko'], email: 'studio@solbit.test',
    brand: { colors: { primary: '#214659', ink: '#101014' } },
    globals: { headerSectionId: 'custom-header' },
    forms: { contactLink: { type: 'mailto', value: 'studio@solbit.test' } },
  }, { verifiedFacts: { open: true, since: 2019 }, headline: 'Ceramics by hand' })
  assert.deepEqual(validateSiteIR(ir), { valid: true, errors: [] })
  assert.deepEqual(ir.verifiedFacts, { open: true, since: 2019 })
  assert.equal(ir.pages[0].route, '/')
  assert.equal(ir.sections.hero.props.headline, 'Ceramics by hand')
  assert.equal(ir.sections['custom-header'].id, 'custom-header')
  assert.deepEqual(Object.keys(ir.candidates), ['a', 'b', 'c'])
  assert.equal(ir.brand.colors.ink, '#101014')
  assert.deepEqual(ir.locales, ['en', 'ko'])
})

test('validation checks references, asset safety, forms and revision fields', () => {
  const ir = draft()
  ir.revision = 0
  ir.pages[0].sectionIds.push('missing')
  ir.globals.footerSectionId = 'missing'
  ir.globals.navRoutes.push('/missing')
  ir.sections.hero.assetIds.push('missing')
  ir.assets.visual = { id: 'visual', slotType: 'real-required', source: 'agent-gen', path: '../escape.svg', alt: '', previewOnly: false }
  ir.forms = {
    contactLink: { type: 'mailto', value: 'javascript:bad' },
    submitForm: { provider: 'formspree', enabled: true, endpoint: 'mailto:studio@solbit.test' },
  }
  ir.candidates.c.sectionOverrides = { hero: { assetIds: ['unregistered'] } }
  const { valid, errors } = validateSiteIR(ir)
  assert.equal(valid, false)
  for (const path of ['ir.revision', 'ir.pages.0.sectionIds', 'ir.globals.footerSectionId', 'ir.globals.navRoutes',
    'ir.sections.hero.assetIds', 'ir.assets.visual.path', 'ir.assets.visual.previewOnly', 'ir.forms.contactLink',
    'ir.forms.submitForm', 'ir.candidates.c.sectionOverrides.hero.assetIds']) assert.ok(errors.includes(path), path)
  assert.equal(validateSiteIR(null).valid, false)
})

test('A/B/C resolve isolated brand, copy, and section overlays', () => {
  const ir = draft({}, { headline: 'Base', subheadline: 'Shared' }, {
    a: { axes: { radius: 'R0' }, copyDelta: { headline: 'A title' } },
    b: { brandOverrides: { colors: { primary: '#008879' } }, copyDelta: { ctaLabel: 'View catalog' } },
    c: { sectionOverrides: { hero: { props: { annotation: 'C note' } } }, copyDelta: { subheadline: 'Distinct C' } },
  })
  ir.selectedCandidate = 'c'
  const original = structuredClone(ir)
  const a = resolveCandidate(ir, 'a')
  const b = resolveCandidate(ir, 'b')
  const c = resolveCandidate(ir)
  assert.equal(a.sections.hero.props.headline, 'A title')
  assert.equal(b.brand.colors.primary, '#008879')
  assert.equal(b.sections.hero.props.ctaLabel, 'View catalog')
  assert.deepEqual(c.sections.hero.props, { headline: 'Base', subheadline: 'Distinct C', annotation: 'C note' })
  assert.equal(c.candidateId, 'c')
  c.brand.fonts.body = 'Changed'
  b.pages.push({ id: 'different' })
  a.axes.radius = 'R2'
  assert.deepEqual(ir, original)
})

test('Truth Gate blocks sample facts, rendered placeholders and missing verified facts', () => {
  const ir = draft({ sampleFactPaths: ['phone'] }, { verifiedFacts: { phone: null, enabled: false } }, {
    a: { copyDelta: { headline: '[placeholder]' } },
  })
  ir.pages[0].description = 'FIXME'
  ir.sections.hero.factRefs = ['phone', 'enabled', 'address']
  const result = runTruthGate(ir, ['{{booking_contact}}'])
  assert.equal(result.ok, false)
  assert.equal(result.allowPreview, false)
  assert.equal(result.allowExternalPublish, false)
  assert.deepEqual(codes(result), ['TRUTH_SAMPLE_FACTS_PRESENT', 'TRUTH_PLACEHOLDER_TEXT', 'TRUTH_FACT_REF_MISSING', 'TRUTH_FACT_REF_MISSING'])
  for (const text of ['lorem ipsum', 'TBD', 'TODO', 'FIXME', 'example.com', 'EXAMPLE.ORG', 'your-domain',
    '010-0000-0000', '02-000-0000', '123-456-7890', '홍길동', '[placeholder]', '{{contact}}']) {
    assert.deepEqual(codes(runTruthGate(draft(), [text])), ['TRUTH_PLACEHOLDER_TEXT'], text)
  }
})

test('unverified real media permits preview and blocks external publication', () => {
  const ir = draft({ assets: {
    photo: { id: 'photo', slotType: 'real-required', source: 'pexels', path: 'stock.jpg', alt: 'Facade', previewOnly: true },
    shape: { id: 'shape', slotType: 'decorative', source: 'empty', path: null, alt: '', previewOnly: false },
  } })
  assert.equal(validateSiteIR(ir).valid, true)
  const result = runTruthGate(ir)
  assert.equal(result.allowPreview, true)
  assert.equal(result.allowExternalPublish, false)
  assert.deepEqual(codes(result), ['TRUTH_UNVERIFIED_REAL_MEDIA'])
})

test('an empty real-photo slot does not block publishing because the compiled site leaves it out', () => {
  const ir = draft({ assets: { photo: { id: 'photo', slotType: 'real-required', source: 'empty', path: null, alt: 'Facade', previewOnly: true } } })
  assert.equal(runTruthGate(ir).allowExternalPublish, true)
  assert.deepEqual(runTruthGate(ir).blockers, [])
})

test('missing LAW_API_OC contributes a warning only for regulated or commercial presets', () => {
  for (const archetypePreset of ['clinic', 'store', 'commerce', 'academy', 'salon', 'restaurant', 'medical']) {
    const result = runTruthGate(draft({ archetypePreset }), [], { env: {} })
    assert.equal(result.ok, true)
    assert.equal(result.allowExternalPublish, true)
    assert.deepEqual(result.blockers, [])
    const medical = ['clinic', 'medical'].includes(archetypePreset)
    assert.deepEqual(result.warnings.map(({ code }) => code), ['LAW_API_OC_UNSET', ...(medical ? ['MEDICAL_AD_LIMITS'] : [])])
  }
  assert.deepEqual(runTruthGate(draft(), [], { env: {} }).warnings, [])
  assert.deepEqual(runTruthGate(draft({ archetypePreset: 'clinic' }), [], { env: { LAW_API_OC: 'configured' } }).warnings.map(({ code }) => code), ['MEDICAL_AD_LIMITS'])
})

test('required real-image slots accept only supplied originals for external publication', () => {
  for (const source of ['pexels', 'ai-gen', 'custom-media', 'agent-gen']) {
    const asset = { id: 'photo', slotType: 'real-required', source, path: 'photo.jpg', alt: 'Facade' }
    const preview = draft({ assets: { photo: { ...asset, previewOnly: true } } })
    assert.equal(validateSiteIR(preview).valid, true, source)
    assert.equal(runTruthGate(preview).allowPreview, true, source)
    assert.equal(runTruthGate(preview).allowExternalPublish, false, source)
    preview.assets.photo.previewOnly = false
    assert.equal(validateSiteIR(preview).valid, false, source)
  }
  const original = draft({ assets: { photo: {
    id: 'photo', slotType: 'real-required', source: 'user-file', path: 'photo.jpg', alt: 'Facade', previewOnly: false,
  } } })
  assert.equal(runTruthGate(original).allowExternalPublish, true)
})

test('a collecting form needs a privacy policy page; a clinic site may not carry banned medical ad claims', () => {
  const form = { submitForm: { enabled: true, provider: 'formspree', endpoint: 'https://formspree.io/f/abcd' } }
  const withForm = runTruthGate(draft({ forms: form }), [], { env: {} })
  assert.deepEqual(codes(withForm), ['TRUTH_PRIVACY_POLICY_MISSING'])
  const page = { id: 'privacy', route: '/privacy', title: '개인정보처리방침', sectionIds: [], legal: true }
  assert.equal(runTruthGate(draft({ forms: form, pages: [...draft().pages, page] }), [], { env: {} }).ok, true)
  assert.equal(runTruthGate(draft(), [], { env: {} }).ok, true)
  const clinic = draft({ archetypePreset: 'clinic' })
  clinic.sections.hero.props.headline = '부산 최고의 임플란트'
  const risky = runTruthGate(clinic, [], { env: {} })
  assert.deepEqual(risky.blockers.map(({ code, law }) => [code, law]), [['TRUTH_MEDICAL_AD_RISK', '의료법 제56조 제2항 제3호·제8호']])
  clinic.sections.hero.props.headline = '해운대에서 임플란트를 진료합니다'
  assert.equal(runTruthGate(clinic, [], { env: {} }).ok, true)
  // Harmless uses must not block. Words that are only sometimes a claim warn with the law item instead.
  for (const harmless of ['100% 예약제로 운영합니다', '오늘 최고 기온 33도, 대기실이 시원해요', '1위 순번 대기표를 뽑아 주세요']) {
    clinic.sections.hero.props.headline = harmless
    const result = runTruthGate(clinic, [], { env: {} })
    assert.equal(result.ok, true, harmless)
    assert.equal(result.warnings.some(({ code }) => code === 'MEDICAL_AD_CHECK'), true, harmless)
  }
  clinic.sections.hero.props.headline = '부산 최고의 임플란트 병원'
  assert.equal(runTruthGate(clinic, [], { env: {} }).ok, false)
})
