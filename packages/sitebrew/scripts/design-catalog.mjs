import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { contrastRatio } from '../src/core/contrast.mjs'
import { isFontCdnUrl, koreanFontCdn } from '../src/core/font-sources.mjs'

const recipeLabels = {
  'r1-measure': 'Blueprint Instruments', 'r2-signal': 'Monochrome Signal', 'r3-woodblock': 'Four-Color Woodblock',
  'r4-evidence': 'Evidence and Dialogue', 'r5-celadon': 'Quiet Celadon', 'r6-civic': 'Civic Trust',
  'r7-docs': 'Document Workbench', 'r8-dusk': 'Pine Forest at Dusk', 'r9-clay': 'Soft Clay',
  'r10-console': 'Magenta Console', 'r11-nocturne': 'Nocturne Dashboard', 'r12-spectrum': 'Multidimensional Metrics',
  'r13-folio': 'Monochrome Folio', 'r14-concrete': 'Concrete in Two Modes', 'r15-atelier': 'Atelier Editorial',
  'r16-tonal': 'Tonal Shading',
}
const presetLabels = {
  '3d-lite': 'Lightweight 3D', 'anti-design-grunge': 'Anti-Design and Grunge', 'apple-style': 'Product Showcase',
  bauhaus: 'Bauhaus', 'bento-grid': 'Bento Grid', 'blueprint-technical': 'Technical Blueprint',
  'broken-grid-asymmetric': 'Asymmetric Broken Grid', 'brutalist-editorial-hybrid': 'Editorial Brutalism',
  'card-ui': 'Card UI', claymorphism: 'Claymorphism', 'collage-scrapbook': 'Scrapbook Collage',
  'color-block-duotone': 'Duotone Color Blocks', 'corporate-trust': 'Corporate Trust',
  'dark-mode-first': 'Dark-First Tech', 'data-dense-dashboard': 'Data-Dense Dashboard',
  'dopamine-colorful': 'Vivid Color', 'editorial-magazine': 'Editorial Magazine', 'flat-design': 'Flat Design',
  glitch: 'Glitch', 'grain-texture': 'Grain and Texture', 'hand-drawn-doodle': 'Hand-Drawn Doodles',
  'handmade-imperfect': 'Handmade Imperfection', 'horizontal-layout': 'Horizontal Scrolling',
  illustrative: 'Illustration-Led', isometric: 'Isometric', 'kinetic-typography': 'Kinetic Typography',
  kitsch: 'Retro Kitsch', 'krds-public': 'Korean Public Services', 'material-design': 'Material Design',
  maximalism: 'Maximalism', memphis: 'Memphis', 'micro-interaction': 'Micro-Interactions',
  minimalism: 'Minimalism', 'modular-line-grid': 'Modular Rule Grid', monochrome: 'Monochrome',
  'narrow-document': 'Narrow Document', 'neo-brutalism': 'Neo-Brutalism', 'organic-earthy': 'Organic Earth Tones',
  'oversized-typographic': 'Oversized Type', 'pastel-soft': 'Soft Pastels', 'pixel-8bit': '8-Bit Pixel Art',
  'quiet-luxury': 'Quiet Luxury', 'retro-futurism': 'Retro Futurism', 'retro-os-desktop': 'Retro Desktop OS',
  'retro-vintage': 'Vintage Revival', 'scroll-effects-parallax': 'Parallax Scrolling',
  scrollytelling: 'Scrollytelling', skeuomorphism: 'Skeuomorphism', 'split-screen': 'Split Screen',
  'sticker-playful': 'Playful Stickers', 'swiss-typographic': 'Swiss Typography', 'webtoon-panel': 'Korean Webtoon Panels',
  y2k: 'Y2K',
}

const hueLabels = {
  red: ['레드·로즈', 'Red and Rose'], orange: ['오렌지·브라운', 'Orange and Brown'],
  yellow: ['옐로·올리브', 'Yellow and Olive'], green: ['그린', 'Green'], teal: ['틸·시안', 'Teal and Cyan'],
  blue: ['블루', 'Blue'], indigo: ['인디고·바이올렛', 'Indigo and Violet'],
  magenta: ['마젠타', 'Magenta'], neutral: ['뉴트럴', 'Neutral'],
}
const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0
const onColor = (background) => contrastRatio('#ffffff', background) >= 4.5 ? '#ffffff' : '#000000'
const catalogRoles = ['background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground',
  'primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'muted', 'muted-foreground',
  'accent', 'accent-foreground', 'border', 'input', 'ring']
const ensureContrast = (palette, id, mode) => {
  if (!(contrastRatio(palette.foreground, palette.background) >= 4.5)) {
    throw new Error('Insufficient catalog text contrast: ' + id + ' ' + mode)
  }
  if (contrastRatio(palette['primary-foreground'], palette.primary) >= 4.5) return palette
  const adjusted = { ...palette, 'primary-foreground': onColor(palette.primary) }
  if (!(contrastRatio(adjusted['primary-foreground'], adjusted.primary) >= 4.5)) {
    throw new Error('Insufficient catalog primary contrast: ' + id + ' ' + mode)
  }
  return adjusted
}

function complement({ roles, colors }, mode) {
  const hue = colors.find(({ hex }) => hex === roles.primary)?.oklch[2] ?? 0
  const dark = mode === 'dark'
  const tone = (lightness, chroma) => `oklch(${lightness} ${chroma} ${hue})`
  const background = tone(dark ? 0.18 : 0.975, 0.012)
  const foreground = tone(dark ? 0.95 : 0.22, 0.02)
  const muted = tone(dark ? 0.25 : 0.93, 0.025)
  const accent = tone(dark ? 0.32 : 0.88, 0.045)
  const primary = tone(dark ? 0.75 : 0.43, 0.12)
  return { background, foreground, primary, 'primary-foreground': onColor(primary), muted,
    'muted-foreground': foreground, accent, 'accent-foreground': foreground, border: tone(dark ? 0.56 : 0.57, 0.03) }
}

const hangulRange = 'U+1100-11FF,U+3130-318F,U+A960-A97F,U+AC00-D7AF,U+D7B0-D7FF'
const pretendardFallback = {
  local: ['Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans CJK KR'],
  sizeAdjust: '86.43%', ascentOverride: '110.17%', descentOverride: '27.91%', lineGapOverride: '0%', unicodeRange: hangulRange,
}
const koreanFallbacks = {
  Pretendard: pretendardFallback,
  'Pretendard Variable': pretendardFallback,
  'Noto Serif KR': {
    local: ['Batang', 'AppleMyungjo', 'Noto Serif CJK KR'],
    sizeAdjust: '100%', ascentOverride: '115.1%', descentOverride: '28.6%', lineGapOverride: '0%', unicodeRange: hangulRange,
  },
}

function fontsIndex(fonts, used) {
  const range = (start, end) => Array.from({ length: (end - start) / 100 + 1 }, (_, index) => start + index * 100)
  // Recipe families missing from the reference index. Google axis ranges come from the factory font kits.
  const googleFamilies = [
    ['Archivo', false, range(100, 900)], ['IBM Plex Sans', false, range(100, 700)], ['Jost', false, range(100, 900)],
    ['Sora', false, range(100, 800)], ['Black Han Sans', true, [400]], ['Gasoek One', true, [400]],
    ['Gothic A1', true, range(100, 900)], ['Hahmlet', true, range(100, 900)], ['IBM Plex Sans KR', true, range(100, 700)],
    ['Nanum Gothic', true, [400, 700, 800]], ['Nanum Myeongjo', true, [400, 700, 800]],
    ['Noto Sans KR', true, range(100, 900)], ['Noto Serif KR', true, range(200, 900)],
  ]
  // Latin families an agent-written design may load beyond the recipe fonts: serif and display faces, grotesques,
  // typewriter and handwriting (paperwork and craft concepts). All OFL, delivered by the Google Fonts CSS API.
  const agentFamilies = [
    ['Fraunces', 'Fraunces:wght@100..900', range(100, 900)],
    ['Playfair Display', 'Playfair+Display:wght@400..900', range(400, 900)],
    ['DM Serif Display', 'DM+Serif+Display', [400]],
    ['Instrument Serif', 'Instrument+Serif', [400]],
    ['Cormorant Garamond', 'Cormorant+Garamond:wght@300..700', range(300, 700)],
    ['Lora', 'Lora:wght@400..700', range(400, 700)],
    ['Crimson Pro', 'Crimson+Pro:wght@200..900', range(200, 900)],
    ['Libre Baskerville', 'Libre+Baskerville:wght@400..700', range(400, 700)],
    ['Gloock', 'Gloock', [400]],
    ['Abril Fatface', 'Abril+Fatface', [400]],
    ['Marcellus', 'Marcellus', [400]],
    ['Literata', 'Literata:wght@200..900', range(200, 900)],
    ['Source Serif 4', 'Source+Serif+4:wght@200..900', range(200, 900)],
    ['Bitter', 'Bitter:wght@100..900', range(100, 900)],
    ['DM Sans', 'DM+Sans:wght@100..1000', range(100, 1000)],
    ['Manrope', 'Manrope:wght@200..800', range(200, 800)],
    ['Outfit', 'Outfit:wght@100..900', range(100, 900)],
    ['Plus Jakarta Sans', 'Plus+Jakarta+Sans:wght@200..800', range(200, 800)],
    ['Figtree', 'Figtree:wght@300..900', range(300, 900)],
    ['Instrument Sans', 'Instrument+Sans:wght@400..700', range(400, 700)],
    ['Space Grotesk', 'Space+Grotesk:wght@300..700', range(300, 700)],
    ['Syne', 'Syne:wght@400..800', range(400, 800)],
    ['Work Sans', 'Work+Sans:wght@100..900', range(100, 900)],
    ['Epilogue', 'Epilogue:wght@100..900', range(100, 900)],
    ['Bebas Neue', 'Bebas+Neue', [400]],
    ['Special Elite', 'Special+Elite', [400]],
    ['Courier Prime', 'Courier+Prime:wght@400;700', [400, 700]],
    ['Caveat', 'Caveat:wght@400..700', range(400, 700)],
    ['Kalam', 'Kalam:wght@300;400;700', [300, 400, 700]],
    ['Patrick Hand', 'Patrick+Hand', [400]],
    ['Permanent Marker', 'Permanent+Marker', [400]],
    ['Anybody', 'Anybody:wght@100..900', range(100, 900)],
    ['Albert Sans', 'Albert+Sans:wght@100..900', range(100, 900)],
    ['Hanken Grotesk', 'Hanken+Grotesk:wght@100..900', range(100, 900)],
    ['Atkinson Hyperlegible', 'Atkinson+Hyperlegible:wght@400;700', [400, 700]],
    ['Atkinson Hyperlegible Next', 'Atkinson+Hyperlegible+Next:wght@200..800', range(200, 800)],
    ['Inter', 'Inter:wght@100..900', range(100, 900)],
    ['Inter Tight', 'Inter+Tight:wght@100..900', range(100, 900)],
    ['Schibsted Grotesk', 'Schibsted+Grotesk:wght@400..900', range(400, 900)],
    ['Onest', 'Onest:wght@100..900', range(100, 900)],
    ['Red Hat Display', 'Red+Hat+Display:wght@300..900', range(300, 900)],
    ['Public Sans', 'Public+Sans:wght@100..900', range(100, 900)],
    ['Lexend', 'Lexend:wght@100..900', range(100, 900)],
    ['Urbanist', 'Urbanist:wght@100..900', range(100, 900)],
    ['Overpass', 'Overpass:wght@100..900', range(100, 900)],
    ['Zilla Slab', 'Zilla+Slab:wght@300;400;500;600;700', range(300, 700)],
    ['Ysabeau', 'Ysabeau:wght@100..900', range(100, 900)],
    ['Roboto Slab', 'Roboto+Slab:wght@100..900', range(100, 900)],
    ['Nunito', 'Nunito:wght@200..900', range(200, 900)],
    ['Nunito Sans', 'Nunito+Sans:wght@200..900', range(200, 900)],
    ['Source Sans 3', 'Source+Sans+3:wght@200..900', range(200, 900)],
    ['Alegreya Sans', 'Alegreya+Sans:wght@100;300;400;500;700;800;900', [100, 300, 400, 500, 700, 800, 900]],
    ['Libre Franklin', 'Libre+Franklin:wght@100..900', range(100, 900)],
    ['Caprasimo', 'Caprasimo', [400]],
    ['Gabarito', 'Gabarito:wght@400..900', range(400, 900)],
    ['Sofia Sans', 'Sofia+Sans:wght@100..900', range(100, 900)],
    ['Sofia Sans Extra Condensed', 'Sofia+Sans+Extra+Condensed:wght@100..900', range(100, 900)],
    ['Gowun Dodum', 'Gowun+Dodum', [400], true],
    ['Jua', 'Jua', [400], true],
  ]
  const ofl = { type: 'OFL-1.1', webEmbedding: true }
  const supplemental = [
    ...Object.keys(koreanFontCdn).concat('Pretendard GOV').map((family) => ({
      family, script: 'ko+latin', weights: range(100, 900), license: ofl,
    })),
    ...agentFamilies.map(([family, google, weights, korean]) => ({ family, script: korean ? 'ko+latin' : 'latin', weights, license: ofl, delivery: { google } })),
    ...googleFamilies.map(([family, korean, weights]) => ({
      family, script: korean ? 'ko+latin' : 'latin', weights, license: ofl,
      delivery: { google: family.replaceAll(' ', '+') + (weights.length > 1 ? ':wght@' + weights.join(';') : '') },
    })),
  ]
  const sources = new Map([...supplemental, ...fonts].map((entry) => [entry.family, entry]))
  for (const [family] of agentFamilies) if (!used.has(family)) used.set(family, new Set([400]))
  const knownKorean = new Set(['BM Euljiro', 'PyeojinGothic', 'Pretendard GOV', 'NaturalSans', 'SeochoBatang'])
  return Object.fromEntries([...used.keys()].sort(compareText).map((family) => {
    const entry = sources.get(family)
    const google = entry?.delivery?.google
    // Families with a width axis ask for it, so `font-variation-settings: "wdth" 82` works as the designer wrote it.
    const widthAxis = { 'Bricolage Grotesque': 'Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,200..800', Anybody: 'Anybody:wdth,wght@50..150,100..900', Archivo: 'Archivo:wdth,wght@62..125,100..900' }[family]
    const url = koreanFontCdn[family] ?? (entry?.license?.webEmbedding && (widthAxis ?? google)
      ? 'https://fonts.googleapis.com/css2?family=' + (widthAxis ?? google) + '&display=swap' : null)
    return [family, { family, weights: entry?.weights ?? [...used.get(family)].sort((a, b) => a - b),
      korean: entry?.script?.includes('ko') || knownKorean.has(family),
      cdnUrl: isFontCdnUrl(url) ? url : null, fallbackMetrics: koreanFallbacks[family] ?? entry?.fallbackMetrics ?? null,
      license: entry?.license?.type ?? null }]
  }))
}

const sectionRhythms = {
  general: { sequence: ['hero', 'overview', 'proof', 'cta'], spacing: ['airy', 'balanced', 'compact', 'balanced'] },
  saas: { sequence: ['hero', 'proof', 'features', 'pricing', 'faq', 'cta'], spacing: ['airy', 'compact', 'airy', 'balanced', 'compact', 'balanced'] },
  brand: { sequence: ['hero', 'story', 'showcase', 'contact'], spacing: ['airy', 'balanced', 'airy', 'compact'] },
  local: { sequence: ['hero', 'services', 'proof', 'location', 'contact'], spacing: ['balanced', 'balanced', 'compact', 'balanced', 'compact'] },
  portfolio: { sequence: ['hero', 'selected-work', 'case-study', 'contact'], spacing: ['airy', 'balanced', 'airy', 'compact'] },
  detail: { sequence: ['hero', 'benefits', 'specifications', 'proof', 'cta'], spacing: ['balanced', 'airy', 'compact', 'balanced', 'compact'] },
  dashboard: { sequence: ['overview', 'metrics', 'trends', 'table'], spacing: ['compact', 'compact', 'balanced', 'compact'] },
  public: { sequence: ['overview', 'services', 'notices', 'help'], spacing: ['balanced', 'compact', 'balanced', 'compact'] },
}

export function buildDesignCatalog(directory, recipes) {
  const read = (file) => JSON.parse(readFileSync(join(directory, file + '.json'), 'utf8'))
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]))
  const used = new Map(Object.keys(koreanFontCdn).map((family) => [family, new Set([400])]))
  const register = ({ family, weight = 400, weightKo }) => {
    const weights = used.get(family) ?? new Set([400])
    weights.add(weight ?? 400)
    if (weightKo) weights.add(weightKo)
    used.set(family, weights)
  }
  const sourceFonts = read('fonts/fonts').fonts
  const labelForRecipe = (id) => ({ ko: byId.get(id).name, en: recipeLabels[id] })
  const alternateLabel = (label) => ({ ko: label.ko + ' 대안', en: label.en + ' Alternate' })
  const fontPairs = read('fonts/pairs').pairs.map(({ id, source, fonts }) => {
    const label = labelForRecipe(source.slice('recipe:'.length))
    const { display, body, mono = null } = fonts
    const { displayKo = display.weightKo ? display : body } = fonts
    const roles = { display, displayKo, body, mono }
    const normalized = Object.fromEntries(Object.entries(roles).map(([role, entry]) => {
      if (!entry?.family) return [role, null]
      register(entry)
      const { family, item, weight, weightKo } = entry
      return [role, { family, item, weight, weightKo }]
    }))
    return { id, source, label: id.endsWith('-b') ? alternateLabel(label) : label, fonts: normalized }
  })
  for (const recipe of recipes) for (const font of Object.values(recipe.fonts).filter(Boolean)) register(font)
  for (const family of ['Noto Sans KR', 'Noto Serif KR', 'IBM Plex Sans KR', 'IBM Plex Mono', 'Martian Mono']) register({ family })

  const derived = read('palettes/recipe-derived').palettes
  const nocturne = byId.get('r11-nocturne')
  derived.push({ id: 'pal-recipe-' + nocturne.id, source: 'recipe:' + nocturne.id,
    mood: nocturne.mood, defaultTheme: nocturne.defaultTheme, theme: nocturne.color })
  const palettes = derived.map(({ id, source, mood, defaultTheme, theme }) => {
    const label = labelForRecipe(source.slice('recipe:'.length))
    return { id, source, label: id.endsWith('-b') ? alternateLabel(label) : label,
      mood, defaultTheme, light: theme.light, dark: theme.dark }
  })
  const ranked = read('palettes/palettes').filter(({ use, brand_derived, roles }) =>
    use === 'recipe' && !brand_derived && contrastRatio(roles?.foreground, roles?.background) >= 4.5 &&
    contrastRatio('#ffffff', roles?.primary) !== null)
    .sort((a, b) => (b.rank_score ?? 0) - (a.rank_score ?? 0) || compareText(a.id, b.id))
  const hues = new Set()
  for (const entry of ranked) {
    const hue = entry.hue_family?.split(/[/ ]/)[0]
    if (!Object.hasOwn(hueLabels, hue) || hues.has(hue)) continue
    hues.add(hue)
    const [ko, en] = hueLabels[hue]
    const { id, source, mood, roles, dark_first } = entry
    const defaultTheme = dark_first ? 'dark' : 'light'
    palettes.push({ id, source: source.platform ?? 'reference', label: { ko, en }, mood, defaultTheme,
      light: dark_first ? complement(entry, 'light') : roles,
      dark: dark_first ? roles : complement(entry, 'dark') })
  }
  for (const palette of palettes) {
    for (const mode of ['light', 'dark']) {
      const roles = ensureContrast(palette[mode], palette.id, mode)
      palette[mode] = Object.fromEntries(catalogRoles.filter((role) => Object.hasOwn(roles, role)).map((role) => [role, roles[role]]))
    }
  }

  const presets = read('styles/presets').presets.map(({ id, styleId, name, axes, recipeHints, archetypes, novelty, sample }) => {
    const en = styleId ? presetLabels[styleId] : recipeLabels[id.slice('preset-recipe-'.length)]
    if (!en) throw new Error('Missing English preset label: ' + id)
    return { id, styleId, label: { ko: name, en }, axes, recipeHints, archetypes, novelty, sample: sample ?? null }
  })
  const hintedFonts = new Set(presets.flatMap(({ recipeHints }) => recipeHints.fonts ?? []))
  for (const entry of sourceFonts) if (hintedFonts.has(entry.id)) register(entry)
  return { palettes, fontPairs, fontsIndex: fontsIndex(sourceFonts, used), presets, sectionRhythms }
}
