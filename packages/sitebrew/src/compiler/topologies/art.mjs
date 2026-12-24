// Trade illustrations for heroes that have no photo. Flat shapes coloured only by theme classes
// (see .sb-art in core/theme.css), so every recipe and brand colour re-tints them.
// The main subject sits in the vertical middle of an 800x600 box, so wide crops keep it.
const rot = (angle, x, y) => `rotate(${angle} ${x} ${y})`

const wheat = (x, y, lean) => [
  ['path', { className: 'a-line', d: `M${x} ${y} Q${x + lean / 2} ${y - 120} ${x + lean} ${y - 230}` }],
  ...[0, 1, 2, 3, 4].flatMap((i) => {
    const t = 0.35 + i * 0.16
    const px = x + lean * t, py = y - 230 * t
    return [['ellipse', { className: 'a-a', cx: px - 12, cy: py, rx: 9, ry: 20, transform: rot(-35, px - 12, py) }],
      ['ellipse', { className: 'a-a', cx: px + 12, cy: py - 8, rx: 9, ry: 20, transform: rot(35, px + 12, py - 8) }]]
  }),
]

const MOTIFS = {
  food: () => [
    ['circle', { className: 'a-tint', cx: 560, cy: 250, r: 170 }],
    ['rect', { className: 'a-s', x: 0, y: 440, width: 800, height: 160 }],
    ['ellipse', { className: 'a-p', cx: 320, cy: 385, rx: 200, ry: 92 }],
    ['ellipse', { className: 'a-hi', cx: 300, cy: 352, rx: 150, ry: 38 }],
    ['path', { className: 'a-line-light', d: 'M215 360 q30 -34 62 0 M295 345 q30 -34 62 0 M375 360 q30 -34 62 0' }],
    ['circle', { className: 'a-a', cx: 575, cy: 392, r: 72 }],
    ['circle', { className: 'a-hi', cx: 555, cy: 372, r: 28 }],
    ...wheat(690, 450, 40), ...wheat(120, 450, -30),
  ],
  care: () => [
    ['circle', { className: 'a-tint', cx: 400, cy: 300, r: 215 }],
    ['circle', { className: 'a-a', cx: 585, cy: 205, r: 22 }],
    ['circle', { className: 'a-p', cx: 215, cy: 395, r: 14 }],
    ['path', { className: 'a-card', d: 'M300 215 C300 150 372 140 400 172 C428 140 500 150 500 215 C500 275 468 302 463 388 C460 430 428 428 423 388 C418 346 382 346 377 388 C372 428 340 430 337 388 C332 302 300 275 300 215 Z' }],
    ['path', { className: 'a-line', d: 'M335 205 Q345 178 372 176' }],
    ['path', { className: 'a-p', d: 'M590 330 l10 26 l26 10 l-26 10 l-10 26 l-10 -26 l-26 -10 l26 -10 Z' }],
    ['path', { className: 'a-a', d: 'M205 215 l7 18 l18 7 l-18 7 l-7 18 l-7 -18 l-18 -7 l18 -7 Z' }],
  ],
  wellness: () => [
    ['circle', { className: 'a-tint', cx: 400, cy: 270, r: 200 }],
    ['circle', { className: 'a-a', cx: 400, cy: 250, r: 86 }],
    ...[-62, -31, 0, 31, 62].map((angle, i) => ['ellipse', { className: i % 2 ? 'a-p' : 'a-card', cx: 400, cy: 365, rx: 46, ry: 128,
      transform: rot(angle, 400, 450) }]),
    ['ellipse', { className: 'a-line', cx: 400, cy: 462, rx: 230, ry: 26 }],
    ['ellipse', { className: 'a-line', cx: 400, cy: 486, rx: 150, ry: 16 }],
  ],
  visual: () => [
    ['circle', { className: 'a-tint', cx: 560, cy: 230, r: 160 }],
    ['rect', { className: 'a-card', x: 580, y: 190, width: 130, height: 160, rx: 6, transform: rot(9, 645, 270) }],
    ['rect', { className: 'a-a', x: 596, y: 206, width: 98, height: 104, transform: rot(9, 645, 270) }],
    ['rect', { className: 'a-card', x: 86, y: 250, width: 120, height: 150, rx: 6, transform: rot(-8, 146, 325) }],
    ['rect', { className: 'a-p', x: 100, y: 264, width: 92, height: 96, transform: rot(-8, 146, 325) }],
    ['rect', { className: 'a-f', x: 250, y: 215, width: 300, height: 220, rx: 28 }],
    ['rect', { className: 'a-f', x: 335, y: 180, width: 96, height: 46, rx: 12 }],
    ['circle', { className: 'a-bg', cx: 400, cy: 325, r: 88 }],
    ['circle', { className: 'a-p', cx: 400, cy: 325, r: 66 }],
    ['circle', { className: 'a-f', cx: 400, cy: 325, r: 40 }],
    ['circle', { className: 'a-hi', cx: 384, cy: 308, r: 12 }],
    ['circle', { className: 'a-a', cx: 508, cy: 245, r: 10 }],
  ],
  professional: () => [
    ['circle', { className: 'a-tint', cx: 400, cy: 300, r: 210 }],
    ['rect', { className: 'a-card', x: 215, y: 150, width: 250, height: 310, rx: 10 }],
    ...[0, 1, 2, 3, 4].map((i) => ['rect', { className: i === 0 ? 'a-p' : 'a-tint', x: 245, y: 188 + i * 44, width: i === 0 ? 90 : 190 - (i % 2) * 40, height: 14, rx: 7 }]),
    ['rect', { className: 'a-p', x: 505, y: 330, width: 46, height: 130 }],
    ['rect', { className: 'a-a', x: 565, y: 270, width: 46, height: 190 }],
    ['rect', { className: 'a-f', x: 625, y: 205, width: 46, height: 255 }],
    ['rect', { className: 'a-line', x: 490, y: 462, width: 200, height: 0 }],
    ['circle', { className: 'a-p', cx: 440, cy: 410, r: 46 }],
    ['path', { className: 'a-line-light', d: 'M420 410 l14 14 l28 -30' }],
  ],
  general: () => [
    ['circle', { className: 'a-tint', cx: 400, cy: 300, r: 210 }],
    ['rect', { className: 'a-p', x: 230, y: 240, width: 190, height: 190, rx: 18, transform: rot(-8, 325, 335) }],
    ['circle', { className: 'a-a', cx: 520, cy: 250, r: 82 }],
    ['path', { className: 'a-f', d: 'M440 440 L540 300 L640 440 Z' }],
    ['circle', { className: 'a-card', cx: 330, cy: 335, r: 40 }],
  ],
}

export const TRADE_MOTIFS = Object.freeze(Object.keys(MOTIFS))

export function heroArt(n, motif) {
  const shapes = (MOTIFS[motif] ?? MOTIFS.general)()
  return n('figure', 'hero-art', { className: 'sb-art', 'data-sb-art': motif in MOTIFS ? motif : 'general' },
    n('svg', 'hero-art-svg', { viewBox: '0 90 800 420', preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true', focusable: 'false' },
      n('rect', 'hero-art-ground', { className: 'a-bg', x: 0, y: 0, width: 800, height: 600 }),
      shapes.map(([tag, attrs], i) => n(tag, 'hero-art-' + i, attrs))))
}
