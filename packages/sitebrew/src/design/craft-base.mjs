// Craft layers under every agent-written stylesheet. Off by default; switch with SITEBREW_CRAFT=base,tokens,devices,check (comma list).
//   base    a floor of finish: line height, text wrapping, form fonts, focus ring, no motion for visitors who ask for none
//   tokens  a fluid type scale (--step-N) and spacing scale (--space-N) the agent can use instead of guessing sizes
//   devices small look devices the agent opts into with data-sb-craft="stamp|marker|..." (never a whole page layout)
//   check   advisory warnings from craft-check.mjs
// Everything sits in :where, so any rule the agent writes wins, and nothing here is a page template.
export const craftModes = (env = process.env) => new Set(String(env.SITEBREW_CRAFT ?? '').split(',').map((mode) => mode.trim()).filter(Boolean))

const rootOf = (scope) => '[data-sbd="' + scope + '"]'

export const craftBaseCss = (scope) => {
  const root = rootOf(scope)
  return [
    `${root}{line-height:1.6;overflow-wrap:break-word;text-rendering:optimizeLegibility;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}`,
    `${root} :where(h1,h2,h3,h4){line-height:1.15;text-wrap:balance}`,
    `${root} :where(p,li,dd,blockquote,figcaption){text-wrap:pretty}`,
    `${root} :where(img,video){max-inline-size:100%;height:auto}`,
    `${root} :where(table){border-collapse:collapse}`,
    // Controls inherit the page's own type; otherwise a form is set in the system font and looks bolted on.
    `${root} :where(button,input,select,textarea){font:inherit;color:inherit}`,
    `${root} :where(button,summary,[role=button],label[for]){cursor:pointer}`,
    `${root} :where(input:not([type=checkbox]):not([type=radio]),select,textarea){max-inline-size:100%;box-sizing:border-box}`,
    `${root} :where(a,button,summary,input,select,textarea,[tabindex]):focus-visible{outline:2px solid currentColor;outline-offset:3px}`,
    `${root} :where([id]){scroll-margin-top:5rem}`,
    // 16 px keeps a phone from zooming into a field.
    `@media (max-width:640px){${root} :where(input:not([type=checkbox]):not([type=radio]),select,textarea){font-size:max(16px,1em)}}`,
    `@media (prefers-reduced-motion:reduce){${root} *,${root} *::before,${root} *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}`,
  ].join('\n')
}

const STEPS = {
  '--step--1': 'clamp(.8125rem,.79rem + .1vw,.875rem)', '--step-0': 'clamp(1.0625rem,1rem + .3vw,1.1875rem)',
  '--step-1': 'clamp(1.25rem,1.12rem + .6vw,1.5rem)', '--step-2': 'clamp(1.5rem,1.25rem + 1.2vw,2rem)',
  '--step-3': 'clamp(1.875rem,1.4rem + 2.2vw,2.75rem)', '--step-4': 'clamp(2.25rem,1.5rem + 3.6vw,3.75rem)',
  '--step-5': 'clamp(2.75rem,1.4rem + 6vw,5.5rem)', '--step-6': 'clamp(3.25rem,1rem + 10vw,8rem)',
  '--space-1': '.25rem', '--space-2': '.5rem', '--space-3': '.75rem', '--space-4': 'clamp(1rem,.9rem + .5vw,1.25rem)',
  '--space-5': 'clamp(1.5rem,1.2rem + 1.2vw,2.25rem)', '--space-6': 'clamp(2.5rem,1.8rem + 3vw,4.5rem)', '--space-7': 'clamp(4rem,2.5rem + 6vw,8rem)',
}
export const craftTokensCss = (scope) => `${rootOf(scope)}{${Object.entries(STEPS).map(([name, value]) => name + ':' + value).join(';')}}`

// One line each, shown to the agent in the compose dry run so the devices need no skill text.
export const DEVICES = {
  stamp: 'inline label with a rotated rubber-stamp border (a short word: "Free first call", "Since 1998")',
  marker: 'highlighter band behind a few words of a heading or sentence; colour from --craft-accent',
  underline: 'wavy underline under a key word; colour from --craft-accent',
  numeral: 'one oversized figure (a count, a price, a year) set as display type',
  ruled: 'ledger rows: children of a ul/ol/div become label-left value-right lines with fine rules (hours, prices, steps)',
  arch: 'arched frame for a photo or picture block (4:5)',
  kicker: 'small spaced capitals above a heading',
  lead: 'fluid larger intro paragraph with a comfortable line length',
  measure: 'caps a text block at a readable 62 characters',
  tape: 'inline note on a translucent strip, slightly tilted',
  duotone: 'photo tinted into the page palette: tint colour from --craft-accent, picture inside as a normal img',
  outline: 'thin offset outline around an image or card',
}
export const DEVICE_NAMES = Object.keys(DEVICES)
export const craftDeviceRule = (env = process.env) => craftModes(env).has('devices') ? new RegExp('^(?:' + DEVICE_NAMES.join('|') + ')$') : null

export const craftDevicesCss = (scope) => {
  const root = rootOf(scope)
  const dev = (name) => `${root} :where([data-sb-craft="${name}"])`
  const accent = 'var(--craft-accent,currentColor)'
  return [
    `${dev('stamp')}{display:inline-block;border:.125em solid currentColor;border-radius:.3em;padding:.15em .6em;transform:rotate(-3deg);text-transform:uppercase;letter-spacing:.12em;font-weight:700;font-size:.875rem;line-height:1.2}`,
    `${dev('marker')}{background-image:linear-gradient(transparent 58%,color-mix(in srgb,${accent} 30%,transparent) 58% 92%,transparent 92%);padding-inline:.15em;-webkit-box-decoration-break:clone;box-decoration-break:clone}`,
    `${dev('underline')}{text-decoration:underline wavy;text-decoration-thickness:.07em;text-underline-offset:.2em;text-decoration-color:${accent}}`,
    `${dev('numeral')}{display:block;font-size:var(--step-6,5rem);line-height:.9;letter-spacing:-.03em;font-variant-numeric:lining-nums}`,
    `${dev('ruled')}{list-style:none;margin:0;padding:0;border-block-start:1px solid color-mix(in srgb,currentColor 35%,transparent)}`,
    `${root} :where([data-sb-craft="ruled"]>*){display:flex;justify-content:space-between;align-items:baseline;gap:1rem;padding-block:.75em;border-block-end:1px solid color-mix(in srgb,currentColor 25%,transparent)}`,
    `${dev('arch')}{border-radius:999px 999px 0 0;overflow:hidden;aspect-ratio:4/5}`,
    `${root} :where([data-sb-craft="arch"] img){display:block;inline-size:100%;block-size:100%;object-fit:cover}`,
    `${dev('kicker')}{text-transform:uppercase;letter-spacing:.14em;font-size:.8125rem;font-weight:600}`,
    `${dev('lead')}{font-size:var(--step-1,1.25rem);line-height:1.45;max-inline-size:40ch}`,
    `${dev('measure')}{max-inline-size:62ch}`,
    `${dev('tape')}{display:inline-block;padding:.25em .9em;background:color-mix(in srgb,${accent} 18%,transparent);transform:rotate(-1.5deg)}`,
    `${dev('duotone')}{background:${accent};isolation:isolate;overflow:hidden}`,
    `${root} :where([data-sb-craft="duotone"] img){display:block;inline-size:100%;block-size:100%;object-fit:cover;filter:grayscale(1) contrast(1.1);mix-blend-mode:multiply}`,
    `${dev('outline')}{outline:1px solid currentColor;outline-offset:.6rem}`,
  ].join('\n')
}

export const craftKit = (env = process.env) => {
  const modes = craftModes(env)
  const kit = {}
  if (modes.has('tokens')) kit.cssVariables = { type: '--step--1 (small) … --step-6 (display), fluid', space: '--space-1 … --space-7, fluid', use: 'font-size:var(--step-3); padding-block:var(--space-6)' }
  if (modes.has('devices')) kit.devices = { attribute: 'data-sb-craft="<name>" on any element; your own CSS still wins', ...DEVICES, accentVariable: '--craft-accent (set it on the element or the page)' }
  return Object.keys(kit).length ? kit : null
}
