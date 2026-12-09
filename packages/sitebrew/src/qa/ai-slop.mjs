import { containsPlaceholder } from '../core/truth.mjs'
import { attribute, hasClass, htmlBody, htmlCss, htmlText, pageSections } from './markup.mjs'

const phrases = [
  '혁신적인 솔루션', '최고의 파트너', '게임 체인저', 'revolutionize', 'unleash the power', 'elevate your',
]
const dummy = /\b(?:dummy (?:text|content)|sample text|your (?:company|brand) name|insert (?:text|copy) here|coming soon placeholder)\b|(?:회사명|문구|텍스트)\s*(?:입력|삽입)|더미\s*(?:텍스트|문구)/i
const repeatThree = /grid-template-columns\s*:\s*repeat\(\s*3\s*,/i
const numericLabel = /^\s*\d{1,3}[.)]?\s*$/
const legacyGrid = (topology) => !topology || topology === 'features/cards-grid'
const mediaPath = /(?:^|[\\/])(?:assets[\\/])?cc0-pack(?:[\\/]|$)/i
const heroId = /(?:^|[/:_-])hero(?:$|[/:_-])/i
const productOrHeroId = /(?:^|[/:_-])(?:hero|product)(?:$|[/:_-])/i
const slopCode = (code, details = {}) => ({ code, ...details })

function hasNumberedGrid({ tag, html }, css) {
  const indexes = [...html.matchAll(/<(span|small|p|h[2-6])\b[^>]*>([^<]*)<\/\1\s*>/gi)]
    .filter((match) => numericLabel.test(match[2]) &&
      (hasClass(match[0], 'sb-card-index') || /\b(?:card-number|card-index|items-\d+-index)\b/i.test(match[0])))
  if (indexes.length < 3) return false
  const gridRules = [...css.matchAll(/([^{}]+)\{([^{}]+)\}/g)].filter(([, , rules]) => repeatThree.test(rules))
  const tags = [...html.matchAll(/<(?:div|ul|ol|section)\b[^>]*>/gi)].map(([value]) => value)
  return tags.some((container) => {
    const classes = attribute(container, 'class')?.split(/\s+/) ?? []
    return attribute(container, 'data-sb-columns') === '3' || classes.includes('grid-cols-3') ||
      repeatThree.test(attribute(container, 'style') ?? '') ||
      (legacyGrid(attribute(tag, 'data-sb-topology')) && classes.includes('sb-grid') && indexes.length === 3) ||
      gridRules.some(([, selector]) => selector.split(',').some((part) => {
        const name = /^\.([\w-]+)$/.exec(part.trim())?.[1]
        return name && classes.includes(name) && !(name === 'sb-bento-grid' &&
          attribute(tag, 'data-sb-topology') === 'features/bento-asymmetric')
      }))
  })
}

function hasNumberedCardProps({ componentId, topologyId, topologyOverride, props = {}, html = '' }, css) {
  if (html) return hasNumberedGrid({ tag: '', html }, css)
  if (!legacyGrid(topologyOverride ?? topologyId ?? props.topology)) return false
  const cards = props.cards ?? props.items
  return Array.isArray(cards) && cards.length >= 3 &&
    (Number(props.columns) === 3 || /\bgrid-cols-3\b/.test(props.className ?? '') ||
      (cards.length === 3 && /grid|cards/i.test(componentId))) &&
    cards.every((card, index) => numericLabel.test(String(card?.index ?? card?.number ?? card?.tag ?? card?.eyebrow ?? index + 1)))
}

export function inspectAiSlop({ sections = [], renderedTexts = [], html = '', css = htmlCss(html), locale = '',
  outputTarget, strictExport, assets = {} } = {}) {
  const body = htmlBody(html)
  const content = [htmlText(html), ...renderedTexts].join(' ').normalize('NFKC').replace(/\s+/g, ' ').toLowerCase()
  const matchedPhrases = phrases.filter((phrase) => content.includes(phrase))
  const placeholderText = containsPlaceholder(content) || dummy.test(content)
  const cleanCss = css.replace(/\/\*[^]*?\*\//g, '')
  const blocks = pageSections(html)
  const grids = html ? blocks.map((section) => hasClass(section.tag, 'sb-hero') ? null : hasNumberedGrid(section, cleanCss))
    : sections.map((section) => heroId.test(section.componentId) ? null : hasNumberedCardProps(section, cleanCss))
  const numberedCardGrids = grids.filter(Boolean).length
  const contentSections = grids.filter((grid) => grid !== null).length
  const cardsShare = contentSections ? numberedCardGrids / contentSections : 0
  const consecutiveCardGrids = grids.filter((grid, index) => grid && grids[index - 1]).length
  const language = attribute(/<html\b[^>]*>/i.exec(html)?.[0] ?? '', 'lang') ?? locale
  const keepAllMissing = /^ko/i.test(language) && !/\bword-break\s*:\s*keep-all\b/i.test(cleanCss)
  const missingModes = ['light', 'dark'].filter((mode) =>
    !new RegExp(':root\\s*\\[\\s*data-sb-theme\\s*=\\s*(?:"' + mode + '"|\'' + mode +
      '\'|' + mode + ')\\s*\\][^;{}]*\\{', 'i').test(cleanCss))
  const exportCheck = outputTarget === 'static' || strictExport === true
  const leakedHints = exportCheck
    ? ['PREVIEW ONLY', '대화창에 사진 올리기', '이미지 채우는 방법'].filter((hint) => content.includes(hint.toLowerCase())) : []
  if (exportCheck &&
      [...body.matchAll(/<dialog\b[^>]*>/gi)].some(([tag]) => attribute(tag, 'id') === 'media-key-guide')) {
    leakedHints.push('media-key-guide')
  }
  const media = new Map()
  const checkAsset = (id, asset) => {
    if (asset && (['cc0', 'brand-svg'].includes(asset.source) || mediaPath.test(asset.path ?? ''))) {
      media.set(id, { assetId: id, source: asset.source, path: asset.path })
    }
  }
  const checkedSlots = new Set()
  for (const { tag, html } of blocks) {
    const product = hasClass(tag, 'sb-hero') ||
      ['data-sb-component', 'data-sb-topology', 'data-sb-section'].some((name) => productOrHeroId.test(attribute(tag, name)))
    if (!product) continue
    const sectionId = attribute(tag, 'data-sb-section')
    if (sectionId) checkedSlots.add(sectionId)
    for (const [tag] of html.matchAll(/<(?:img|figure)\b[^>]*>/gi)) {
      const id = attribute(tag, 'data-sb-asset')
      const path = attribute(tag, 'src')
      const source = attribute(tag, 'data-sb-source')
      if (id) checkAsset(id, assets[id])
      if (source || path) checkAsset(id || path, { source: source ?? assets[id]?.source, path: path ?? assets[id]?.path })
    }
  }
  for (const { id, componentId, assetIds = [] } of sections) {
    if (checkedSlots.has(id) || productOrHeroId.test(componentId) || productOrHeroId.test(id)) {
      for (const assetId of assetIds) checkAsset(assetId, assets[assetId])
    }
  }
  const placeholderMedia = [...media.values()]
  const violations = [
    ...(matchedPhrases.length ? [slopCode('SLOP_PHRASES', { phrases: matchedPhrases })] : []),
    ...(placeholderText ? [slopCode('PLACEHOLDER_TEXT')] : []),
    ...(cardsShare > 0.30 ? [slopCode('NUMBERED_CARD_GRIDS', { cardsShare })] : []),
    ...(keepAllMissing ? [slopCode('KOREAN_KEEP_ALL')] : []),
    ...(missingModes.length ? [slopCode('DUAL_MODE_CSS', { missingModes })] : []),
    ...(leakedHints.length ? [slopCode('STUDIO_HINT_LEAK', { hints: leakedHints })] : []),
    ...placeholderMedia.map((item) => slopCode('PROCEDURAL_MEDIA', item)),
  ]
  return { matchedPhrases, cardsShare, numberedCardGrids, contentSections, consecutiveCardGrids,
    keepAllMissing, missingModes, leakedHints, placeholderMedia, violations, clean: !violations.length }
}
