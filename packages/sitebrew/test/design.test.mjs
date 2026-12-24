import assert from 'node:assert/strict'
import test from 'node:test'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { runTruthGate } from '../src/core/truth.mjs'
import { scopeDesignCss } from '../src/design/css.mjs'
import { parseDesignHtml } from '../src/design/html.mjs'
import { renderPreviewHtml } from '../src/studio/shell.mjs'

const brief = (html, css = 'h1{color:red}') => ({
  projectId: 'sb-design-test', brief: {}, contentCore: {
    locale: 'ko', archetypePreset: 'local', brand: { name: '하루 제과점' },
    pages: [{ id: 'home', route: '/', title: '하루 제과점', sectionIds: ['hero'] }],
    sections: { hero: { id: 'hero', kind: 'block', componentId: 'hero/band', props: { headline: '매일 굽는 빵', ctaLabel: '메뉴 보기' }, assetIds: [], factRefs: [] } },
    assets: {}, verifiedFacts: { hours: '매일 07:00 – 20:00', phone: '02-3446-8821' },
    candidates: { a: { design: { pages: { '/': html }, css } } },
  },
})
const gate = (ir) => runTruthGate(ir, [], { candidateId: 'a' })

test('design markup keeps only static, allowlisted elements and reports what it dropped', () => {
  const { tree, issues } = parseDesignHtml('<section onclick="x" style="color:red"><script>x</script><a href="javascript:x">a</a><img src="https://x.y/z.png"><svg viewBox="0 0 1 1"><path d="M0 0" fill="url(#g)" onload="x"/><foreignObject/></svg></section>')
  const text = JSON.stringify(tree)
  assert.doesNotMatch(text, /onclick|style|script|javascript|https:|onload|foreignObject/)
  assert.ok(issues.length >= 6)
})

test('design css is scoped to its page and refuses imports and remote urls', () => {
  const { css, issues } = scopeDesignCss('body{margin:0} .a{color:red;background:url(https://x.y/z.png)} @import "x"; @media (max-width:40rem){.a{display:none}}', 'a')
  assert.match(css, /^\[data-sbd="a"\]\{margin:0\}/)
  assert.match(css, /\[data-sbd="a"\] \.a\{color:red\}/)
  assert.doesNotMatch(css, /https|@import/)
  assert.ok(issues.length >= 2)
})

test('facts come from the one record, so an edit reaches the page; invented figures and promises block publishing', () => {
  const ok = composeSiteIRFromBrief(brief('<main><h1>{{sections.hero.props.headline}}</h1><p>{{facts.hours}}</p><a href="tel:{{facts.phone}}">call</a></main>'))
  assert.match(renderPreviewHtml(ok, { candidateId: 'a' }), /07:00 – 20:00/)
  const edited = structuredClone(ok)
  edited.verifiedFacts.hours = '매일 08:00 – 18:00'
  assert.match(renderPreviewHtml(edited, { candidateId: 'a' }), /08:00 – 18:00/)
  assert.deepEqual(gate(ok).blockers.filter(({ code }) => code.startsWith('DESIGN_')), [])
  const bad = gate(composeSiteIRFromBrief(brief('<main><p>결제는 매장에서 해요. 픽업은 오후 6시 30분까지.</p><p>{{facts.nothing}}</p></main>')))
  const codes = bad.blockers.map(({ code }) => code)
  assert.ok(codes.includes('DESIGN_PROMISE_NOT_IN_BRIEF') && codes.includes('DESIGN_FIGURE_NOT_IN_BRIEF') && codes.includes('DESIGN_BINDING_MISSING'))
  assert.equal(bad.allowExternalPublish, false)
  assert.equal(bad.allowPreview, true)
})

test('a design page never shows editor text and its form is ours, not the agent\'s script', () => {
  const html = renderPreviewHtml(composeSiteIRFromBrief(brief('<form data-sb-form="contact"><input name="email" type="email"><button type="submit">send</button></form>')), { candidateId: 'a' })
  assert.doesNotMatch(html, /사진 올리기|PREVIEW ONLY|data-sb-open-media-guide/)
  assert.equal((html.match(/<script/g) ?? []).length, 1)
})
