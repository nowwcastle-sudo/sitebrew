import { readFileSync, readdirSync } from 'node:fs'
import { isRecord, nonempty } from './ir.mjs'

const assets = new URL('../../assets/', import.meta.url)
const recipes = new Map()
const axes = new Map()
const radii = { none: '0', sm: '0.25rem', md: '0.5rem', lg: '1rem', full: '9999px' }
const spacing = { compact: '2rem', balanced: '3.5rem', airy: '5rem' }
const modes = ['light', 'dark', 'system']
const invalid = (field) => Object.assign(new Error('Invalid design token: ' + field), { code: 'INVALID_INPUT' })
const unsafe = /[;{}<>\\\0\r\n]|javascript\s*:|@import/i
const color = /^(?:#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})|[a-z]+|(?:rgb|rgba|hsl|hsla|hwb|oklch|oklab|lab|lch|color)\([\da-z.,% /+-]+\))$/i
const font = /^(?:"[\p{L}\p{N} ._-]+"|'[\p{L}\p{N} ._-]+'|[\p{L}\p{N} ._-]+)(?:\s*,\s*(?:"[\p{L}\p{N} ._-]+"|'[\p{L}\p{N} ._-]+'|[\p{L}\p{N} ._-]+))*$/u

// Native CSS equivalents for the shared renderer's display and surface axis hooks.
const displayCss = {
  d1: 'font-size: clamp(2.25rem, 4.5vw, 4.5rem); line-height: 1.1;',
  d2: 'font-size: clamp(2.75rem, 14vw, 18rem); line-height: .88; letter-spacing: -.035em;',
  d3: 'font-size: clamp(2.75rem, 10vw, 12rem); line-height: .95; letter-spacing: -.02em;',
}
const surfaceCss = {
  c1: 'border: 1px solid var(--sb-border);',
  c2: 'border: 1px solid var(--sb-border); border-radius: 0;',
  c3: 'border-radius: 1rem; box-shadow: 0 .4rem 1rem color-mix(in srgb, var(--sb-fg) 15%, transparent);',
  c4: 'border: 3px double var(--sb-border);',
  c5: 'border: 1px solid var(--sb-border); border-radius: var(--sb-radius);',
  c6: 'border: 2px solid var(--sb-primary);',
  c8: 'border: 2px solid var(--sb-fg); box-shadow: .2rem .2rem var(--sb-fg);',
}

function checked(value, pattern, field) {
  if (!nonempty(value) || unsafe.test(value) || !pattern.test(value.trim())) throw invalid(field)
  return value.trim()
}

function loadRecipe(id) {
  if (recipes.has(id)) return recipes.get(id)
  if (typeof id !== 'string' || !/^r\d+-[a-z0-9-]+$/.test(id)) throw invalid('recipeId')
  const read = (name) => readFileSync(new URL('recipes/' + id + '/' + name, assets), 'utf8')
  let meta, front
  try {
    meta = JSON.parse(read('metadata.json'))
    front = read('DESIGN.md').split(/^---\s*$/m)[1]
  } catch (error) {
    if (error.code === 'ENOENT') throw invalid('recipeId')
    throw error
  }
  // Read the fixed, flat palette block in the bundled recipes.
  const block = /^color:\r?\n((?: +[^\n]*\n)+)/m.exec(front)?.[1] ?? ''
  const palette = { light: {}, dark: {} }
  let mode
  for (const line of block.split(/\r?\n/)) {
    const heading = /^  (light|dark):\s*$/.exec(line)
    if (heading) mode = heading[1]
    const entry = /^    ([a-z-]+):\s+(.+?)\s*$/.exec(line)
    if (mode && entry) palette[mode][entry[1]] = entry[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  const recipe = { meta, palette }
  recipes.set(id, recipe)
  return recipe
}

function loadAxis(group, value) {
  if (typeof value !== 'string') throw invalid('axes.' + group)
  const code = value.toLowerCase()
  if (!/^[a-z]+$/.test(group) || !/^[a-z]\d+$/.test(code)) throw invalid('axes.' + group)
  const key = group + '/' + code
  if (!axes.has(key)) {
    const dir = new URL('styles/axes/' + group + '/', assets)
    let files
    try {
      files = readdirSync(dir)
    } catch (error) {
      if (error.code === 'ENOENT') throw invalid('axes.' + group)
      throw error
    }
    const file = files.find((name) => name.startsWith(code + '-') && name.endsWith('.css'))
    if (!file) throw invalid('axes.' + group)
    axes.set(key, readFileSync(new URL(file, dir), 'utf8'))
  }
  return axes.get(key)
}

export function resolveDesignTokens({ recipeId = 'r1-measure', axes: overrides = {}, brand = {}, locale }) {
  if (!isRecord(overrides) || !isRecord(brand)) throw invalid('brand or axes')
  const { meta, palette } = loadRecipe(recipeId)
  const chosenAxes = { ...meta.axes, ...overrides }
  const axisCss = Object.keys(chosenAxes).sort().map((group) => loadAxis(group, chosenAxes[group])).join('\n')
  const { colors = {}, fonts = {}, radius = 'md', density = 'balanced', mode = 'light' } = brand
  if (!isRecord(colors) || !isRecord(fonts)) throw invalid('colors or fonts')
  if (!Object.hasOwn(radii, radius)) throw invalid('radius')
  if (!Object.hasOwn(spacing, density)) throw invalid('density')
  if (!modes.includes(mode)) throw invalid('mode')
  const theme = (p) => {
    const value = (key, fallback) => Object.hasOwn(colors, key) ? colors[key] : fallback
    const ink = checked(value('ink', p.foreground), color, 'ink')
    const surface = checked(value('surface', p.background), color, 'surface')
    return {
      primary: checked(value('primary', p.primary), color, 'primary'),
      secondary: checked(value('secondary', p.secondary), color, 'secondary'),
      ink, surface, bg: surface, fg: ink,
      card: checked(value('surface', p.card), color, 'card'),
      'card-fg': checked(value('ink', p['card-foreground']), color, 'card-fg'),
      border: checked(p.border, color, 'border'),
      ring: checked(p.ring, color, 'ring'),
    }
  }
  return {
    light: theme(palette.light), dark: theme(palette.dark), mode, radius: radii[radius], spaceY: spacing[density],
    fonts: {
      display: checked(Object.hasOwn(fonts, 'display') ? fonts.display : 'system-ui', font, 'fonts.display'),
      body: checked(Object.hasOwn(fonts, 'body') ? fonts.body : 'system-ui', font, 'fonts.body'),
    },
    wordBreak: /^ko/i.test(locale ?? '') ? 'keep-all' : 'normal',
    axes: chosenAxes, axisCss,
  }
}

export function buildThemeCss(tokens) {
  const declarations = (theme) => Object.entries(theme).map(([key, value]) => '  --sb-' + key + ': ' + value + ';').join('\n')
  const system = tokens.mode === 'system'
    ? '\n@media (prefers-color-scheme: dark) {\n:root {\n  color-scheme: dark;\n' + declarations(tokens.dark) + '\n}\n}\n' : ''
  const display = displayCss[tokens.axes.display?.toLowerCase()]
  const surface = surfaceCss[tokens.axes.surface?.toLowerCase()]
  return `:root {
  color-scheme: ${tokens.mode === 'dark' ? 'dark' : 'light'};
${declarations(tokens.mode === 'dark' ? tokens.dark : tokens.light)}
  --sb-radius: ${tokens.radius};
  --sb-space-y: ${tokens.spaceY};
  --sb-font-display: ${tokens.fonts.display};
  --sb-font-body: ${tokens.fonts.body};
}
${system}
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; overflow-x: clip; }
.sb-body { background: var(--sb-bg); color: var(--sb-fg); font: 1rem/1.65 var(--sb-font-body), sans-serif; word-break: ${tokens.wordBreak}; overflow-wrap: anywhere; }
.sb-container { width: min(calc(100% - 2rem), 72rem); margin-inline: auto; }
.sb-header { border-bottom: 1px solid var(--sb-border); }
.sb-header > div, .sb-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1.25rem; justify-content: space-between; }
.sb-header > div { padding-block: 0.5rem; }
.sb-hero, .sb-section { padding-block: var(--sb-space-y); }
.sb-section + .sb-section, .sb-footer { border-top: 1px solid var(--sb-border); }
.sb-footer { padding-block: 1.5rem; }
.sb-body :is(h1, h2) { font-family: var(--sb-font-display), sans-serif; line-height: 1.1; margin: 0 0 0.65em; }
.sb-body h1 { font-size: clamp(2rem, 6vw, 4.5rem); }
.sb-body h2 { font-size: clamp(1.5rem, 3vw, 2.5rem); }
.sb-body p { max-inline-size: 65ch; }
.sb-body :is(a, button) { display: inline-flex; align-items: center; min-width: 44px; min-height: 44px; color: inherit; }
.sb-body [aria-current="page"] { font-weight: 700; text-decoration-thickness: 2px; }
.sb-body :is(a, button, input, textarea):focus-visible { outline: 2px solid var(--sb-ring); outline-offset: 3px; }
.sb-body :is(.sb-cta, button) { border-radius: var(--sb-radius); padding-inline: 1rem; border: 1px solid var(--sb-primary); color: var(--sb-card-fg); background: var(--sb-card); }
.sb-body img { display: block; max-width: 100%; height: auto; border-radius: var(--sb-radius); }
.sb-body figure { margin: 1rem 0; }
.sb-preview-badge { display: inline-block; background: var(--sb-secondary); color: var(--sb-fg); border: 1px solid var(--sb-border); padding: 0.2em 0.6em; }
.sb-form { display: grid; gap: 0.75rem; max-width: 36rem; margin-block: 1rem; justify-items: start; }
.sb-form label { display: grid; gap: 0.25rem; width: 100%; }
.sb-form :is(input, textarea) { width: 100%; padding: 0.65rem; font: inherit; color: inherit; background: var(--sb-card); border: 1px solid var(--sb-border); border-radius: var(--sb-radius); }
.sb-body :is(input, textarea, select, summary) { min-height: 44px; min-width: 44px; max-width: 100%; }
.sb-body :is(select, summary):focus-visible { outline: 2px solid var(--sb-ring); outline-offset: 3px; }
[data-sb-widget] fieldset { min-inline-size: 0; max-width: 100%; }
[data-sb-widget] table { width: 100%; table-layout: fixed; text-align: start; }
[data-sb-widget] :is(th, td) { text-align: start; overflow-wrap: anywhere; padding: 0.4rem; }
[data-sb-widget] button[aria-pressed="true"] { font-weight: 700; outline: 2px solid var(--sb-ring); outline-offset: -3px; }
[data-sb-widget] [hidden] { display: none; }
${display ? '.sb-body .sb-hero h1 { ' + display + ' }' : ''}
${surface ? '.sb-body [data-sb-widget], .sb-body [data-sb-l2-module] { padding: 1rem; margin-block: 1rem; background: var(--sb-card); color: var(--sb-card-fg); ' + surface + ' }' : ''}
@media (max-width: 48rem) { .sb-hero, .sb-section { padding-block: min(2rem, var(--sb-space-y)); } }
` + tokens.axisCss.replace(/@apply\s+[^;]*;/g, '')
}
