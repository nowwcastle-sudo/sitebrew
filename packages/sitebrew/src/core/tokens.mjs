import { readFileSync, readdirSync } from 'node:fs'
import { CSS_COLOR, UNSAFE_CSS } from './color.mjs'
import { contrastRatio } from './contrast.mjs'
import { isFontCdnUrl } from './font-sources.mjs'
import { isRecord, nonempty } from './ir.mjs'

const assets = new URL('../../assets/', import.meta.url)
const recipes = new Map()
const axes = new Set()
const radii = { none: '0', sm: '0.25rem', md: '0.5rem', lg: '1rem', full: '9999px' }
const spacing = { compact: '2rem', balanced: '3.5rem', airy: '5rem' }
const modes = ['light', 'dark', 'system']
const invalid = (field) => Object.assign(new Error('Invalid design token: ' + field), { code: 'INVALID_INPUT' })
const unsafe = UNSAFE_CSS
const color = CSS_COLOR
const font = /^(?:"[\p{L}\p{N} ._-]+"|'[\p{L}\p{N} ._-]+'|[\p{L}\p{N} ._-]+)(?:\s*,\s*(?:"[\p{L}\p{N} ._-]+"|'[\p{L}\p{N} ._-]+'|[\p{L}\p{N} ._-]+))*$/u

const semanticColors = ['background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground',
  'primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'muted', 'muted-foreground',
  'accent', 'accent-foreground', 'border', 'input', 'ring']
const optionalColors = ['field-1', 'field-1-foreground', 'block-1', 'block-2', 'block-3', 'block-4']
const statusColors = {
  light: { destructive: '#9f1239', success: '#166534', warning: '#854d0e', info: '#1e40af' },
  dark: { destructive: '#fda4af', success: '#86efac', warning: '#fde68a', info: '#93c5fd' },
}
const surfaceColors = ['surface', 'background', 'ink', 'foreground', 'card', 'card-foreground']
const colorAliases = { surface: 'background', ink: 'foreground' }
const defaultAxes = { button: 'B3', display: 'D1', header: 'H1', input: 'I1', radius: 'R2', shadow: 'S0',
  surface: 'C1', table: 'T2', texture: 'X0' }
const sans = ["'Pretendard Variable'", "'Pretendard'", "'SUIT Variable'", "'Pretendard Fallback'", "'Apple SD Gothic Neo'", "'Noto Sans KR'", 'system-ui', 'sans-serif']
const serif = ["'Noto Serif KR'", "'Noto Serif KR Fallback'", "'Source Serif 4'", 'Georgia', 'Batang', 'serif']
const mono = ["'IBM Plex Mono'", "'JetBrains Mono'", "'Pretendard'", 'ui-monospace', 'monospace']
const fontRoles = ['display', 'displayKo', 'body', 'mono']
const themeRules = readFileSync(new URL('./theme.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const motionRules = readFileSync(new URL('styles/motion.css', assets), 'utf8').replace(/\r\n/g, '\n')
let fontsIndex
function catalogFonts() {
  return fontsIndex ??= JSON.parse(readFileSync(new URL('design-catalog.json', assets), 'utf8')).fontsIndex
}

// Catalog families an agent-written design may load: { family, korean }.
export const catalogFamilies = () => Object.values(catalogFonts()).map(({ family, korean }) => ({ family, korean }))

export function resolveFontLinks(tokens) {
  const index = catalogFonts()
  const families = Object.values(tokens.fonts).flatMap((stack) =>
    stack.split(',').map((name) => name.trim().replace(/^(['"])(.*)\1$/, '$2')))
  return [...new Set(families.map((family) => Object.hasOwn(index, family) ? index[family].cdnUrl : null)
    .filter(isFontCdnUrl))]
}

// Stylesheet links for catalog families named by an agent-written design; unknown names are ignored.
export function catalogFontLinks(families) {
  const index = catalogFonts()
  return [...new Set((families ?? []).map((family) => Object.hasOwn(index, family) ? index[family].cdnUrl : null).filter(isFontCdnUrl))]
}

function checked(value, pattern, field) {
  if (!nonempty(value) || unsafe.test(value) || !pattern.test(value.trim())) throw invalid(field)
  return value.trim()
}

function loadRecipe(id) {
  if (recipes.has(id)) return recipes.get(id)
  if (typeof id !== 'string' || !/^r\d+-[a-z0-9-]+$/.test(id)) throw invalid('recipeId')
  let meta
  try {
    meta = JSON.parse(readFileSync(new URL('recipes/' + id + '/metadata.json', assets), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') throw invalid('recipeId')
    throw error
  }
  const recipe = { meta, palette: meta.color, fonts: meta.fonts }
  recipes.set(id, recipe)
  return recipe
}

function validateAxis(group, value) {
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
    axes.add(key)
  }
}

function recipeTypography(meta, families, overrides) {
  const editorial = /Serif|Caslon|Bodoni|Newsreader|Alegreya|Besley/i.test(families.display?.family) ||
    meta.mood.some((mood) => /지면|인쇄/.test(mood))
  const technical = /Mono/i.test(families.display?.family)
  const heavy = meta.mood.some((mood) => /거침|대담/.test(mood))
  const fallback = technical ? mono : editorial ? serif : heavy ? ["'Arial Black'", ...sans] : sans
  const stack = (roles, entries) => [...new Set([
    ...roles.filter((role) => families[role]).map((role) => "'" + families[role].family + "'"), ...entries,
  ])].join(', ')
  const koreanRoles = families.display?.weightKo ? ['body', 'display'] : ['display', 'displayKo']
  const defaults = { display: stack(['display'], fallback), displayKo: stack(koreanRoles, fallback),
    body: stack(['body'], sans), mono: stack(['mono'], mono) }
  const fonts = Object.fromEntries(fontRoles.map((role) => [role, checked(
    Object.hasOwn(overrides, role) ? overrides[role] : role === 'displayKo' && Object.hasOwn(overrides, 'display')
      ? overrides.display : defaults[role], font, 'fonts.' + role)]))
  const display = families.display?.weight ?? (heavy ? 800 : 600)
  return { fonts, fontWeights: {
    display, displayKo: families.displayKo?.weight ?? families.display?.weightKo ?? display,
    body: families.body?.weight ?? 400, mono: families.mono?.weight ?? 400,
  } }
}

function onPrimary(background) {
  // The off-black leaves a narrow midtone gap. True black covers it at AA.
  return ['#ffffff', '#111827', '#000000'].find((ink) => contrastRatio(ink, background) >= 4.5) ?? '#ffffff'
}

function surfaceMode(colors, fallback) {
  const surface = colors.surface ?? colors.background ?? colors.card
  const ink = colors.ink ?? colors.foreground ?? colors['card-foreground']
  const sample = surface ?? ink
  if (sample === undefined) return fallback
  const white = contrastRatio('#fff', sample)
  const black = contrastRatio('#000', sample)
  if (white === null) return fallback
  return (surface === undefined ? white > black : black > white) ? 'light' : 'dark'
}

function canonicalColors(colors) {
  const canonical = { ...colors }
  for (const [alias, key] of Object.entries(colorAliases)) {
    if (Object.hasOwn(colors, alias)) canonical[key] = colors[alias]
  }
  return canonical
}

export function resolveLayoutSkeleton(view, tokens) {
  const { axes, hero, signature } = tokens
  const editorial = axes.header === 'H5' || axes.display === 'D3' || signature.includes('doc-page') ||
    /title|stills|illustration/.test(hero)
  const framed = ['C4', 'C5'].includes(axes.surface) || /frame|window|panel/.test(hero)
  // Give each comparison slot its own family so any recipe combination stays distinguishable.
  if (view.candidateId === 'a') return editorial ? 'editorial' : 'split'
  if (view.candidateId === 'b') return framed ? 'framed' : 'bento'
  if (view.candidateId === 'c' || /band|banner/.test(hero)) return 'band'
  if (framed) return 'framed'
  if (signature.includes('bento')) return 'bento'
  return editorial ? 'editorial' : 'split'
}

export function resolveDesignTokens({ recipeId = 'r1-measure', axes: overrides = {}, brand = {}, locale }) {
  if (!isRecord(overrides) || !isRecord(brand)) throw invalid('brand or axes')
  const { meta, palette, fonts: families } = loadRecipe(recipeId)
  const chosenAxes = Object.fromEntries(Object.entries({ ...defaultAxes, ...meta.axes, ...overrides }).map(([group, value]) => {
    if (typeof value !== 'string') throw invalid('axes.' + group)
    return [group, value.toUpperCase()]
  }))
  for (const [group, value] of Object.entries(chosenAxes)) validateAxis(group, value)
  const { colors = {}, fonts = {}, radius, density = 'balanced', mode = meta.defaultTheme } = brand
  if (!isRecord(colors) || !isRecord(fonts)) throw invalid('colors or fonts')
  if (radius !== undefined && !Object.hasOwn(radii, radius)) throw invalid('radius')
  if (!Object.hasOwn(spacing, density)) throw invalid('density')
  if (!modes.includes(mode)) throw invalid('mode')
  const { light, dark, ...flat } = colors
  for (const [name, scoped] of Object.entries({ light, dark })) {
    if (Object.hasOwn(colors, name) && !isRecord(scoped)) throw invalid('colors.' + name)
  }
  const flatTheme = surfaceMode(flat, mode === 'system' ? meta.defaultTheme : mode)
  const shared = Object.fromEntries(Object.entries(flat).filter(([key]) => !surfaceColors.includes(key)))
  const theme = (name, scoped) => {
    const p = palette[name]
    const override = { ...shared, ...(flatTheme === name ? canonicalColors(flat) : {}), ...canonicalColors(scoped ?? {}) }
    const value = (key, fallback) => Object.hasOwn(override, key) ? override[key] : fallback
    const semantic = Object.fromEntries([...semanticColors, ...optionalColors.filter((key) => Object.hasOwn(p, key) || Object.hasOwn(override, key))]
      .map((key) => [key, checked(value(key, p[key]), color, key)]))
    const { foreground: ink, background: surface } = semantic
    const card = checked(value('card', value('background', semantic.card)), color, 'card')
    const cardFg = checked(value('card-foreground', value('foreground', semantic['card-foreground'])), color, 'card-foreground')
    for (const key of ['primary', 'secondary', 'accent', ...Object.keys(statusColors[name])]) {
      const fg = key + '-foreground'
      const background = checked(value(key, p[key] ?? statusColors[name][key]), color, key)
      const preferred = value(fg, p[fg])
      semantic[key] = background
      semantic[fg] = Object.hasOwn(override, fg) ? checked(preferred, color, fg)
        : !Object.hasOwn(override, key) && contrastRatio(preferred, background) >= 4.5 ? preferred : onPrimary(background)
    }
    const { primary, 'primary-foreground': primaryFg } = semantic
    const focus = [semantic.ring, ink, '#000000', '#ffffff'].find((candidate) =>
      [surface, card].every((background) => contrastRatio(candidate, background) >= 3)) ?? ink
    return {
      ...semantic, background: surface, foreground: ink, card, 'card-foreground': cardFg,
      primary, 'primary-foreground': primaryFg, ink, surface, bg: surface, fg: ink, focus,
      'card-fg': cardFg, 'popover-fg': semantic['popover-foreground'], 'primary-fg': primaryFg,
      'secondary-fg': semantic['secondary-foreground'], 'muted-fg': semantic['muted-foreground'],
      'accent-fg': semantic['accent-foreground'], buttonBg: primary, buttonFg: primaryFg,
    }
  }
  return {
    light: theme('light', light), dark: theme('dark', dark), mode, radius: radii[radius], spaceY: spacing[density],
    recipeId, recipeName: meta.name, mood: meta.mood, hero: meta.hero, signature: meta.signature,
    motion: meta.motion, colorLogic: meta.colorLogic, recipeFonts: families,
    ...recipeTypography(meta, families, fonts),
    wordBreak: /^ko/i.test(locale ?? '') ? 'keep-all' : 'normal',
    axes: chosenAxes,
  }
}

function fallbackFaces() {
  const index = catalogFonts()
  return ['Pretendard', 'Noto Serif KR'].map((family) => {
    const m = index[family].fallbackMetrics
    return `@font-face {
  font-family: "${family} Fallback";
  src: ${m.local.map((name) => `local("${name}")`).join(', ')};
  size-adjust: ${m.sizeAdjust};
  ascent-override: ${m.ascentOverride};
  descent-override: ${m.descentOverride};
  line-gap-override: ${m.lineGapOverride};
  unicode-range: ${m.unicodeRange};
}`
  }).join('\n')
}

export function buildThemeCss(tokens) {
  const declarations = (theme) => Object.entries(theme).map(([key, value]) =>
    '  --sb-' + key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()) + ': ' + value + ';').join('\n')
  const dark = '  color-scheme: dark;\n' + declarations(tokens.dark) + '\n  --sb-grain: var(--sb-grain-dark);'
  const unqualifiedDark = ':root:not([data-sb-theme]) {\n' + dark + '\n}'
  const defaultDark = tokens.mode === 'dark' ? unqualifiedDark
    : tokens.mode === 'system' ? '@media (prefers-color-scheme: dark) {\n' + unqualifiedDark + '\n}' : ''
  const fontVars = Object.entries(tokens.fonts).map(([role, family]) => {
    const key = role === 'displayKo' ? 'display-ko' : role
    return '  --sb-font-' + key + ': ' + family + ';\n  --sb-weight-' + key + ': ' + tokens.fontWeights[role] + ';'
  }).join('\n')
  return `:root, :root[data-sb-theme="light"] {
  color-scheme: light;
${declarations(tokens.light)}
  --sb-space-y: ${tokens.spaceY};
  --sb-word-break: ${tokens.wordBreak};
  --sb-grain: var(--sb-grain-light);
${fontVars}
}
:root[data-sb-theme="dark"] {
${dark}
}
${defaultDark}
${fallbackFaces()}
.sb-body { --sb-radius: ${tokens.radius ?? 'var(--sb-axis-radius, .5rem)'}; }
` + themeRules + '\n' + motionRules
}
