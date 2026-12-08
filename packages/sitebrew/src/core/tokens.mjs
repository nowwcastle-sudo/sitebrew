import { readFileSync, readdirSync } from 'node:fs'
import { contrastRatio } from './contrast.mjs'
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

const semanticColors = ['background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground',
  'primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'muted', 'muted-foreground',
  'accent', 'accent-foreground', 'border', 'input', 'ring']
const optionalColors = ['field-1', 'field-1-foreground', 'block-1', 'block-2', 'block-3', 'block-4']
const defaultAxes = { button: 'B3', display: 'D1', header: 'H1', input: 'I1', radius: 'R2', shadow: 'S0',
  surface: 'C1', table: 'T2', texture: 'X0' }
const sans = ["'Pretendard Variable'", "'Pretendard'", "'SUIT Variable'", "'Apple SD Gothic Neo'", "'Noto Sans KR'", 'system-ui', 'sans-serif']
const serif = ["'Noto Serif KR'", "'Source Serif 4'", 'Georgia', 'Batang', 'serif']
const mono = ["'IBM Plex Mono'", "'JetBrains Mono'", "'Pretendard'", 'ui-monospace', 'monospace']
const fontRoles = ['display', 'displayKo', 'body', 'mono']
const themeRules = readFileSync(new URL('./theme.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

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
    const entry = /^    ([a-z\d-]+):\s+(.+?)\s*$/.exec(line)
    if (mode && entry) palette[mode][entry[1]] = entry[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  const fontBlock = /^fonts:\r?\n((?: +[^\n]*\n)+)/m.exec(front)?.[1] ?? ''
  const fonts = Object.fromEntries([...fontBlock.matchAll(/^  (display|displayKo|body|mono): \{ family: "([^"]+)"([^\r\n]*)/gm)]
    .map(([, role, family, fields]) => {
      const metadata = fields.split(/, tuned:/, 1)[0]
      const weight = /, weight:\s*(\d+)/.exec(metadata)?.[1]
      const weightKo = /, weightKo:\s*(\d+)/.exec(metadata)?.[1]
      return [role, { family, ...(weight ? { weight: Number(weight) } : {}),
        ...(weightKo ? { weightKo: Number(weightKo) } : {}) }]
    }))
  const recipe = { meta, palette, fonts }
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
  const axisCss = Object.keys(chosenAxes).sort().map((group) => loadAxis(group, chosenAxes[group])).join('\n')
  const { colors = {}, fonts = {}, radius, density = 'balanced', mode = 'light' } = brand
  if (!isRecord(colors) || !isRecord(fonts)) throw invalid('colors or fonts')
  if (radius !== undefined && !Object.hasOwn(radii, radius)) throw invalid('radius')
  if (!Object.hasOwn(spacing, density)) throw invalid('density')
  if (!modes.includes(mode)) throw invalid('mode')
  const theme = (p) => {
    const value = (key, fallback) => Object.hasOwn(colors, key) ? colors[key] : fallback
    const semantic = Object.fromEntries([...semanticColors, ...optionalColors.filter((key) => Object.hasOwn(p, key) || Object.hasOwn(colors, key))]
      .map((key) => [key, checked(value(key, p[key]), color, key)]))
    const ink = checked(value('ink', semantic.foreground), color, 'ink')
    const surface = checked(value('surface', semantic.background), color, 'surface')
    const card = Object.hasOwn(colors, 'card') ? semantic.card : checked(value('surface', semantic.card), color, 'card')
    const cardFg = Object.hasOwn(colors, 'card-foreground') ? semantic['card-foreground']
      : checked(value('ink', semantic['card-foreground']), color, 'card-foreground')
    const { primary } = semantic
    const primaryFg = Object.hasOwn(colors, 'primary') && !Object.hasOwn(colors, 'primary-foreground')
      ? onPrimary(primary) : semantic['primary-foreground']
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
    light: theme(palette.light), dark: theme(palette.dark), mode, radius: radii[radius], spaceY: spacing[density],
    recipeId, recipeName: meta.name, mood: meta.mood, hero: meta.hero, signature: meta.signature,
    motion: meta.motion, colorLogic: meta.colorLogic, recipeFonts: families,
    ...recipeTypography(meta, families, fonts),
    wordBreak: /^ko/i.test(locale ?? '') ? 'keep-all' : 'normal',
    axes: chosenAxes, axisCss,
  }
}

export function buildThemeCss(tokens) {
  const declarations = (theme) => Object.entries(theme).map(([key, value]) =>
    '  --sb-' + key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()) + ': ' + value + ';').join('\n')
  const system = tokens.mode === 'system'
    ? '\n@media (prefers-color-scheme: dark) {\n:root {\n  color-scheme: dark;\n' + declarations(tokens.dark) + '\n}\n}\n' : ''
  const fontVars = Object.entries(tokens.fonts).map(([role, family]) => {
    const key = role === 'displayKo' ? 'display-ko' : role
    return '  --sb-font-' + key + ': ' + family + ';\n  --sb-weight-' + key + ': ' + tokens.fontWeights[role] + ';'
  }).join('\n')
  return `:root {
  color-scheme: ${tokens.mode === 'dark' ? 'dark' : 'light'};
${declarations(tokens.mode === 'dark' ? tokens.dark : tokens.light)}
  --sb-space-y: ${tokens.spaceY};
  --sb-word-break: ${tokens.wordBreak};
${fontVars}
}
${system}
.sb-body { --sb-radius: ${tokens.radius ?? 'var(--sb-axis-radius, .5rem)'}; }
` + themeRules + tokens.axisCss.replace(/@apply\s+[^;]*;/g, '')
}
