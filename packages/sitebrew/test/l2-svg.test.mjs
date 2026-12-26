import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeL2Tree, parseL2Markup } from '../src/core/l2-markup.mjs'

const wrap = (body) => `export default function () { return (<section>${body}</section>) }`

test('L2 markup accepts static svg shapes coloured by class', () => {
  const tree = parseL2Markup(wrap('<svg viewBox="0 0 100 50" aria-hidden="true" focusable="false"><path className="a-p" d="M10 10 L90 10 L50 40 Z" transform="rotate(5 50 25)" /><circle className="a-a" cx="50" cy="25" r="8" /></svg>'))
  assert.equal(tree.children[0].tag, 'svg')
  assert.equal(tree.children[0].children.length, 2)
})

test('L2 markup rejects svg paths to script, links, styles and handlers', () => {
  for (const bad of ['<svg><script>x</script></svg>', '<svg><path d="M0 0" fill="url(#a)" /></svg>', '<svg><use href="#x" /></svg>',
    '<svg><path d="M0 0" onclick="x" /></svg>', '<svg><foreignObject /></svg>', '<svg><path style="fill:red" d="M0 0" /></svg>',
    '<svg><path d="M0 0 javascript" /></svg>', '<svg><image href="x" /></svg>', '<svg><a href="x" /></svg>']) {
    assert.throws(() => parseL2Markup(wrap(bad)), { code: 'L2_UNSAFE_CODE' }, bad)
  }
})

test('stored trees drop unsafe svg attributes on every read', () => {
  const node = normalizeL2Tree({ tag: 'path', attributes: { d: 'M0 0', fill: 'red', onclick: 'x', className: 'a-p' }, children: [] })
  assert.deepEqual(node.attributes, { d: 'M0 0', className: 'a-p' })
})
