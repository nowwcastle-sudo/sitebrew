
const copy = (h, children) => h('div', 'hero-copy', { className: 'sb-hero-copy' }, children)
const stage = (h, media) => media.length ? h('div', 'hero-aside', { className: 'sb-hero-aside' }, media) : null
const grid = (h, children, className = '') => h('div', 'hero-grid', { className: 'sb-hero-grid ' + className }, children)

function windowFrame(h, media) {
  if (!media.length) return null
  return h('div', 'window', { className: 'sb-window' },
    h('div', 'window-chrome', { className: 'sb-window-chrome', 'aria-hidden': 'true' },
      [1, 2, 3].map((dot) => h('span', 'window-dot-' + dot, {}))), stage(h, media))
}

export const HERO_TOPOLOGIES = Object.freeze({
  'hero/banded-full-bleed': (h, { lead, actions, facts, media }) => [
    h('div', 'hero-band', { className: 'sb-full-bleed sb-hero-band' },
      h('div', 'hero-grid', { className: 'sb-container sb-hero-grid' },
        copy(h, [...lead, actions]), h('div', 'hero-bar', { className: 'sb-hero-bar' }, facts))),
    stage(h, media),
  ],
  'hero/editorial-statement': (h, { lead, actions, facts, media }) => [
    h('hr', 'editorial-rule', { className: 'sb-editorial-rule' }),
    grid(h, [copy(h, [...lead, actions]), facts], 'sb-editorial-grid'),
    stage(h, media),
  ],
  'hero/centered-proof-panel': (h, { lead, actions, facts, media }) =>
    grid(h, [copy(h, [...lead, actions]), facts, stage(h, media)]),
  'hero/twin-panels': (h, { lead, actions, facts, media }) =>
    grid(h, [copy(h, [...lead, actions]), media.length || facts
      ? h('div', 'visual-panel', { className: 'sb-visual-panel' }, stage(h, media), facts) : null]),
  'hero/narrow-title-wide-window': (h, { lead, actions, facts, media }) =>
    grid(h, [copy(h, [...lead, actions, media.length ? facts : null]), windowFrame(h, media) ?? (facts
      ? h('div', 'visual-panel', { className: 'sb-window sb-visual-panel' }, facts) : null)]),
  'hero/crop-marks-typed-title': (h, { lead, actions, facts, media }) =>
    grid(h, [h('div', 'crop-frame', { className: 'sb-crop-frame' }, copy(h, [...lead, actions])),
      stage(h, media), facts]),
  'hero/layered-landscape-logotype': (h, { lead, actions, facts, media }) => [
    h('div', 'landscape-band', { className: 'sb-full-bleed sb-landscape-band' },
      h('div', 'landscape-copy', { className: 'sb-container' }, copy(h, [...lead, actions]))),
    grid(h, [stage(h, media), facts]),
  ],
  'hero/screenshot-window': (h, { lead, actions, facts, media }) =>
    grid(h, [copy(h, [...lead, actions]), windowFrame(h, media), facts]),
  'hero/illustration-scene': (h, { lead, actions, facts, media }) =>
    grid(h, [copy(h, [...lead, actions, media.length ? facts : null]), media.length || facts
      ? h('div', 'illustration-stage', { className: 'sb-illustration-stage' }, media.length ? stage(h, media) : facts) : null]),
})

export const TOPOLOGY_FAMILIES = Object.freeze({
  'hero/banded-full-bleed': 'band',
  'hero/editorial-statement': 'editorial',
  'hero/centered-proof-panel': 'centered',
  'hero/twin-panels': 'split',
  'hero/narrow-title-wide-window': 'split',
  'hero/crop-marks-typed-title': 'architectural',
  'hero/layered-landscape-logotype': 'band',
  'hero/screenshot-window': 'architectural',
  'hero/illustration-scene': 'scene',
})
