import { readFileSync } from 'node:fs'
import { CANDIDATE_IDS, resolveCandidate } from '../core/ir.mjs'
import { runTruthGate, splitOwnerPending } from '../core/truth.mjs'
import { resolveDesignTokens } from '../core/tokens.mjs'
import { inspectAiSlop } from './ai-slop.mjs'
import { attribute, hasClass, htmlBody, htmlCss, htmlText, openingTags, pageSections } from './markup.mjs'

import { contrastRatio } from '../core/contrast.mjs'
import { designDistance, designFormIssues } from './design-checks.mjs'

export { contrastRatio, htmlBody, htmlCss, htmlText }

const colorPairs = [
  ['fg', 'bg', 4.5], ['card-fg', 'card', 4.5], ['buttonFg', 'buttonBg', 4.5], ['largeFg', 'largeBg', 3],
  ...['secondary', 'accent', 'destructive', 'success', 'warning', 'info'].map((color) => [color + '-foreground', color, 4.5]),
]

export function themeContrast(tokens) {
  return ['light', 'dark'].flatMap((mode) => {
    const theme = tokens[mode]
    return colorPairs.map(([fg, bg, minimum]) => ({
      mode, fg, bg, minimum,
      ratio: contrastRatio(fg === 'largeFg' ? theme.largeFg ?? theme.fg : theme[fg],
        bg === 'largeBg' ? theme.largeBg ?? theme.bg : theme[bg]),
    }))
  })
}

export function renderedPages(rendered) {
  if (Array.isArray(rendered)) return rendered.flatMap(renderedPages)
  if (typeof rendered === 'string') return [{ html: rendered, css: htmlCss(rendered) }]
  if (!rendered?.html) return []
  return [{ ...rendered, css: rendered.css ?? htmlCss(rendered.html) }]
}

const status = (pass) => pass ? 'pass' : 'fail'
const hasStaticRoom = (css) => /\boverflow-x\s*:\s*clip\b/i.test(css) && /\bmax-width\s*:\s*100%\s*[;}]/i.test(css)
const issue = (code, details = {}) => ({ code, ...details })
const heroFamilies = new Map(Object.entries({
  'hero/banded-full-bleed': 'band', 'hero/layered-landscape-logotype': 'band',
  'hero/editorial-statement': 'editorial', 'hero/centered-proof-panel': 'centered',
  'hero/twin-panels': 'split', 'hero/narrow-title-wide-window': 'split',
  'hero/crop-marks-typed-title': 'architectural', 'hero/screenshot-window': 'architectural',
  'hero/illustration-scene': 'scene',
  band: 'band', editorial: 'editorial', framed: 'centered', centered: 'centered', split: 'split',
  bento: 'architectural', architectural: 'architectural', scene: 'scene',
}))
// Agent-written candidates are judged on their own page, not on recipe topologies, theme tokens or dark mode.
const isDesigned = (ir, id) => Boolean(ir.candidates?.[id]?.design)
const axisGroups = ['button', 'display', 'header', 'input', 'radius', 'shadow', 'surface', 'table', 'texture']
const recipeAxes = new Map()

function candidatePairs(candidates) {
  const axes = (id) => {
    const { recipeId, axes } = candidates[id] ?? {}
    if (typeof recipeId !== 'string' || !/^r\d+-[a-z0-9-]+$/.test(recipeId)) return null
    if (!recipeAxes.has(recipeId)) {
      const file = new URL('../../assets/recipes/' + recipeId + '/metadata.json', import.meta.url)
      try {
        recipeAxes.set(recipeId, JSON.parse(readFileSync(file, 'utf8')).axes)
      } catch (error) {
        if (error.code === 'ENOENT') return null
        throw error
      }
    }
    return { ...recipeAxes.get(recipeId), ...axes }
  }
  return Object.fromEntries([['a', 'b'], ['a', 'c'], ['b', 'c']].map(([a, b]) => {
    const left = axes(a)
    const right = axes(b)
    const diffAxes = left && right ? axisGroups.filter((key) => left[key]?.toLowerCase() !== right[key]?.toLowerCase()) : []
    return [a + b, { diffAxes, minAxesMet: diffAxes.length >= 2,
      materialBonus: diffAxes.includes('surface') || diffAxes.includes('texture') }]
  }))
}

function distinctHeroes(topologies) {
  const families = topologies.map((topology) => heroFamilies.get(topology))
  return families.every(Boolean) && new Set(topologies).size === 3 && new Set(families).size >= 2
}

export function evaluateHardGates({ ir, renderedByCandidate = {}, browserResult, env = process.env, candidateIds,
  requireBrowser = true, outputTarget, strictExport }) {
  const ids = candidateIds ?? (ir.candidates ? CANDIDATE_IDS : [ir.selectedCandidate ?? 'a'])
  const compare = Boolean(ir.candidates && CANDIDATE_IDS.every((id) => ids.includes(id)))
  const truth = {}, a11yIssues = [], staticIssues = []
  const slopIssues = [], themeIssues = [], sectionIssues = [], heroIssues = []
  const heroes = {}, sequences = {}
  let exposesDark = false
  let hasMarkup = true
  for (const id of ids) {
    const pages = renderedPages(renderedByCandidate[id])
    const view = resolveCandidate(ir, id)
    truth[id] = runTruthGate(ir, pages.map(({ html }) => htmlText(html)), { env, candidateId: id })
    if (!pages.length) hasMarkup = false
    const designed = isDesigned(ir, id)
    const contrast = designed ? [] : themeContrast(resolveDesignTokens(view))
    for (const check of contrast) {
      if (check.ratio === null || check.ratio < check.minimum) a11yIssues.push(issue('CONTRAST', { candidateId: id, ...check }))
    }
    const signatures = []
    let cardGrids = 0, sectionCount = 0
    for (const [index, { html, css, route }] of pages.entries()) {
      const info = { candidateId: id, route }
      const body = htmlBody(html)
      const sections = pageSections(html)
      const page = view.pages.find((page) => page.route === route) ?? view.pages[index]
      const hero = openingTags(body).find((tag) => hasClass(tag, 'sb-hero'))
      const content = sections.filter(({ tag }) => !hasClass(tag, 'sb-hero'))
      signatures.push([route ?? page?.route ?? index, content.map(({ tag }) =>
        attribute(tag, 'data-sb-topology') ?? attribute(tag, 'data-sb-layout') ?? attribute(tag, 'data-sb-component') ?? 'section')])
      if (hero && (!heroes[id] || page?.route === '/')) {
        const topology = attribute(hero, 'data-sb-topology')
        heroes[id] = { topology: topology ?? attribute(hero, 'data-sb-layout'), configured: view.heroTopology }
        if (compare && topology && view.heroTopology && topology !== view.heroTopology) {
          heroIssues.push(issue('HERO_TOPOLOGY_MISMATCH', { ...info, ...heroes[id] }))
        }
      }
      exposesDark ||= designed || attribute(/<html\b[^>]*>/i.exec(html)?.[0] ?? '', 'data-sb-theme') === 'dark' ||
        /<button\b[^>]*\sdata-sb-theme-toggle(?:\s|=|>)/i.test(body)
      const slop = inspectAiSlop({
        html, css, locale: ir.locale, outputTarget, strictExport, assets: view.assets,
        sections: (page?.sectionIds ?? []).map((key) => view.sections[key]).filter((section) => !section.hidden),
      })
      const { numberedCardGrids, contentSections } = designed ? { numberedCardGrids: 0, contentSections: 0 } : slop
      const violations = designed ? slop.violations.filter(({ code }) => !['DUAL_MODE_CSS', 'NUMBERED_CARD_GRIDS'].includes(code)) : slop.violations
      if (designed) a11yIssues.push(...designFormIssues(body).map((code) => issue(code, info)))
      // The grid limit applies to the candidate across all of its pages.
      slopIssues.push(...violations.filter(({ code }) => code !== 'NUMBERED_CARD_GRIDS').map((item) => ({ ...item, ...info })))
      themeIssues.push(...violations.filter(({ code }) => code === 'DUAL_MODE_CSS').map((item) => ({ ...item, ...info })))
      cardGrids += numberedCardGrids
      sectionCount += contentSections
      if ((body.match(/<h1(?=\s|>)/gi) ?? []).length !== 1) a11yIssues.push(issue('H1_COUNT', info))
      if (!/<html\b[^>]*\slang\s*=\s*(?:"[\w-]+"|'[\w-]+'|[\w-]+(?=\s|>))/i.test(html)) {
        a11yIssues.push(issue('HTML_LANG', info))
      }
      if (!/:focus-visible[^{}]*\{[^{}]*(?:outline|box-shadow)\s*:\s*(?!none\b)[^;}\s]/i.test(css)) {
        a11yIssues.push(issue('FOCUS_VISIBLE', info))
      }
      if ((body.match(/<img\b[^>]*>/gi) ?? []).some((tag) =>
        !/\salt\s*=\s*(?:"[^"]*[^"\s][^"]*"|'[^']*[^'\s][^']*'|[^\s"'=<>\x60]+)/i.test(tag))) {
        a11yIssues.push(issue('IMAGE_ALT', info))
      }
      if (/<form\b[^>]*\saction\s*=\s*["']?\s*mailto:/i.test(body)) a11yIssues.push(issue('MAILTO_FORM', info))
      if (!hasStaticRoom(css)) staticIssues.push(issue('MOBILE_STATIC', info))
    }
    if (sectionCount && cardGrids / sectionCount > 0.30) {
      const gridIssue = issue('NUMBERED_CARD_GRIDS', { candidateId: id, cardGrids, sectionCount, cardsShare: cardGrids / sectionCount })
      sectionIssues.push(gridIssue)
      slopIssues.push(gridIssue)
    }
    sequences[id] = signatures.sort(([a], [b]) => String(a).localeCompare(String(b)))
  }
  const plain = ids.filter((id) => !isDesigned(ir, id))
  if (compare && hasMarkup && plain.length === ids.length) {
    const rendered = ids.map((id) => heroes[id]?.topology)
    const configured = ids.map((id) => ir.candidates[id]?.heroTopology)
    if (rendered.some((topology) => !topology) || configured.some((topology) => !topology)) {
      heroIssues.push(issue('HERO_TOPOLOGY_MISSING', { rendered, configured }))
    }
    if (!distinctHeroes(rendered) || !distinctHeroes(configured)) {
      const observed = rendered.filter(Boolean)
      heroIssues.push(issue(new Set(observed).size < observed.length ? 'CLONED_HERO_TOPOLOGY' : 'HERO_DIVERSITY',
        { rendered, configured }))
    }
  }
  if (compare && plain.length === ids.length && Object.values(sequences).some((pages) => pages.some(([, topology]) => topology.length)) &&
      new Set(Object.values(sequences).map((pages) => JSON.stringify(pages))).size === 1) {
    sectionIssues.push(issue('CLONED_SECTION_TOPOLOGIES', { sequence: sequences[ids[0]] }))
  }
  if (compare && hasMarkup && !exposesDark) themeIssues.push(issue('DARK_MODE_NOT_EXPOSED'))
  const widths = [1440, 768, 375]
  const measuredStatus = (entry) => {
    if (entry === 'fail' || entry?.status === 'fail') return 'fail'
    if (![entry?.scrollWidth, entry?.clientWidth, entry?.minHitTarget].every(Number.isFinite) ||
        entry?.status === 'unmeasured') return 'unmeasured'
    return status(entry.scrollWidth <= entry.clientWidth && entry.minHitTarget >= (entry.design ? 0 : 44) &&
      entry.heroFold?.h1 !== false && entry.heroFold?.cta !== false && !(entry.h1Lines > 4) && !entry.reasons?.length)
  }
  const dom = widths.map((width) => measuredStatus(browserResult?.viewports?.[width]))
  const browserIssues = widths.flatMap((width, index) => {
    if (dom[index] !== 'fail') return []
    const reasons = browserResult.viewports[width]?.reasons
    const detail = browserResult.viewports[width]?.design
    return (reasons?.length ? reasons : ['MOBILE_DOM']).map((code) => issue(code, { width,
      ...(code === 'LOW_CONTRAST' && detail ? { samples: detail.contrastFails } : {}),
      ...(['H1_BELOW_FOLD', 'CTA_BELOW_FOLD', 'H1_TOO_MANY_LINES'].includes(code) && browserResult.viewports[width]?.firstScreen
        ? { samples: browserResult.viewports[width].firstScreen.filter((item) => item.code === code) } : {}),
      ...(['BRAND_NOT_IN_HEADER', 'NO_NAV', 'DESKTOP_EMPTY_SIDES', 'THIN_PAGE'].includes(code) && detail ? { samples: detail.shape.filter((item) => item.reasons.includes(code)) } : {}),
      ...(code === 'CONTROL_COVERED' && detail ? { samples: detail.covered } : {}),
      ...(code === 'TEXT_COVERED' && detail ? { samples: detail.textCovered } : {}),
      ...(code === 'TEXT_CRUSHED' && detail ? { samples: detail.crushed } : {}),
      ...(code === 'TEXT_AT_EDGE' && detail ? { samples: detail.edgeText } : {}),
      ...(code === 'PHONE_WRAPPED' && detail ? { samples: detail.phoneWrapped } : {}),
      ...(code === 'WORD_BROKEN' && detail ? { samples: detail.wordBroken } : {}),
      ...(code === 'NAV_STACKED' && detail ? { samples: detail.navStacked } : {}),
      ...(code === 'CONTROL_CLIPPED' && detail ? { samples: detail.clipped } : {}),
      ...(code === 'TEXT_OVERLAP' && detail ? { samples: detail.overlaps } : {}),
      ...(code === 'TAP_TARGET_TOO_SMALL' && detail ? { samples: detail.smallTargets } : {}),
      ...(code === 'BODY_TEXT_SMALL' && detail ? { samples: detail.smallText } : {}) }))
  })
  const browserMeasurement = dom.includes('fail') ? 'fail' : dom.every((item) => item === 'pass') ? 'pass' : 'unmeasured'
  const media = Object.values(ir.assets).filter((asset) => asset.slotType === 'real-required' && asset.source !== 'empty' &&
    (asset.previewOnly || asset.source !== 'user-file')).map(({ id }) => id)
  const pairs = ir.candidates ? candidatePairs(ir.candidates) : {}
  const allowPreview = Object.values(truth).every((value) => value.allowPreview)
  const allowExternalPublish = Object.values(truth).every((value) => value.allowExternalPublish)
  return {
    // Text waiting for the owner is not a failure of the draft: the gate passes and says what the owner has to settle.
    truthGate: { status: status(allowExternalPublish || Object.values(truth).every((value) => value.allowExternalPublish || (value.allowPreview && !splitOwnerPending(value.blockers).blocking.length))),
      allowPreview, allowExternalPublish, byCandidate: truth,
      awaitingOwner: Object.entries(truth).flatMap(([candidateId, value]) => splitOwnerPending(value.blockers).awaiting.map((item) => ({ candidateId, ...item }))) },
    a11y: { status: a11yIssues.length ? 'fail' : hasMarkup ? 'pass' : 'unmeasured', issues: a11yIssues },
    mobileOverflow: { status: staticIssues.length || browserMeasurement === 'fail' ? 'fail'
      : hasMarkup && (!requireBrowser || browserMeasurement === 'pass') ? 'pass' : 'unmeasured',
    staticCheck: staticIssues.length ? 'fail' : hasMarkup ? 'pass' : 'unmeasured', browserMeasurement,
    issues: [...staticIssues, ...browserIssues] },
    realRequiredMedia: { status: status(!media.length), assetIds: media },
    candidateDistance: ir.candidates && plain.length < ids.length
      ? { status: designDistance(ir, ids).issues.length ? 'fail' : 'pass', pairs, issues: designDistance(ir, ids).issues }
      : { status: ir.candidates ? status(Object.values(pairs).every((pair) => pair.minAxesMet)) : 'unmeasured', pairs },
    heroDiversity: { status: heroIssues.length ? 'fail' : hasMarkup && compare ? 'pass' : 'unmeasured',
      byCandidate: heroes, issues: heroIssues },
    sectionDiversity: { status: sectionIssues.length ? 'fail' : hasMarkup ? 'pass' : 'unmeasured', issues: sectionIssues },
    themeDiversity: { status: themeIssues.length ? 'fail' : hasMarkup ? 'pass' : 'unmeasured', issues: themeIssues },
    antiSlop: { status: slopIssues.length ? 'fail' : hasMarkup ? 'pass' : 'unmeasured', issues: slopIssues },
  }
}
