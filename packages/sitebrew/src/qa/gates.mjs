import { candidateDistances } from '../core/grammar.mjs'
import { CANDIDATE_IDS, resolveCandidate } from '../core/ir.mjs'
import { runTruthGate } from '../core/truth.mjs'
import { resolveDesignTokens } from '../core/tokens.mjs'

import { contrastRatio } from '../core/contrast.mjs'

export { contrastRatio }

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

export const htmlBody = (html) => (/<body\b[^>]*>([^]*?)<\/body\s*>/i.exec(html)?.[1] ?? html)
  .replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1\s*>/gi, '')
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
function decodeEntity(match, named, number, hex) {
  if (named) {
    const key = named.toLowerCase()
    return Object.hasOwn(entities, key) ? entities[key] : match
  }
  const code = number ? Number(number) : parseInt(hex, 16)
  return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : match
}
export const htmlText = (html) => htmlBody(html).replace(/<[^>]*>/g, ' ')
  .replace(/&(?:([a-z]+)|#(\d{1,7})|#x([\da-f]{1,6}));/gi, decodeEntity).replace(/\s+/g, ' ').trim()
export const htmlCss = (html) => [...html.matchAll(/<style\b[^>]*>([^]*?)<\/style\s*>/gi)].map((match) => match[1]).join('\n')
export function renderedPages(rendered) {
  if (Array.isArray(rendered)) return rendered.flatMap(renderedPages)
  if (typeof rendered === 'string') return [{ html: rendered, css: htmlCss(rendered) }]
  if (!rendered?.html) return []
  return [{ ...rendered, css: rendered.css ?? htmlCss(rendered.html) }]
}

const status = (pass) => pass ? 'pass' : 'fail'
const hasStaticRoom = (css) => /\boverflow-x\s*:\s*clip\b/i.test(css) && /\bmax-width\s*:\s*100%\s*[;}]/i.test(css)
const issue = (code, details = {}) => ({ code, ...details })

export function evaluateHardGates({ ir, renderedByCandidate = {}, browserResult, env = process.env, candidateIds,
  requireBrowser = true }) {
  const ids = candidateIds ?? (ir.candidates ? CANDIDATE_IDS : [ir.selectedCandidate ?? 'a'])
  const truth = {}, a11yIssues = [], staticIssues = []
  let hasMarkup = true
  for (const id of ids) {
    const pages = renderedPages(renderedByCandidate[id])
    const view = resolveCandidate(ir, id)
    truth[id] = runTruthGate(ir, pages.map(({ html }) => htmlText(html)), { env, candidateId: id })
    if (!pages.length) hasMarkup = false
    const contrast = themeContrast(resolveDesignTokens(view))
    for (const check of contrast) {
      if (check.ratio === null || check.ratio < check.minimum) a11yIssues.push(issue('CONTRAST', { candidateId: id, ...check }))
    }
    for (const { html, css, route } of pages) {
      const info = { candidateId: id, route }
      const body = htmlBody(html)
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
  }
  const widths = [1440, 768, 375]
  const measuredStatus = (entry) => {
    if (entry === 'fail' || entry?.status === 'fail') return 'fail'
    if (![entry?.scrollWidth, entry?.clientWidth, entry?.minHitTarget].every(Number.isFinite) ||
        entry?.status === 'unmeasured') return 'unmeasured'
    return status(entry.scrollWidth <= entry.clientWidth && entry.minHitTarget >= 44)
  }
  const dom = widths.map((width) => measuredStatus(browserResult?.viewports?.[width]))
  const browserMeasurement = dom.includes('fail') ? 'fail' : dom.every((item) => item === 'pass') ? 'pass' : 'unmeasured'
  const media = Object.values(ir.assets).filter((asset) => asset.slotType === 'real-required' &&
    (asset.previewOnly || asset.source !== 'user-file')).map(({ id }) => id)
  const pairs = candidateDistances(ir.candidates, ir.brand.mode)
  const allowPreview = Object.values(truth).every((value) => value.allowPreview)
  const allowExternalPublish = Object.values(truth).every((value) => value.allowExternalPublish)
  return {
    truthGate: { status: status(allowExternalPublish), allowPreview, allowExternalPublish, byCandidate: truth },
    a11y: { status: a11yIssues.length ? 'fail' : hasMarkup ? 'pass' : 'unmeasured', issues: a11yIssues },
    mobileOverflow: { status: staticIssues.length || browserMeasurement === 'fail' ? 'fail'
      : hasMarkup && (!requireBrowser || browserMeasurement === 'pass') ? 'pass' : 'unmeasured',
    staticCheck: staticIssues.length ? 'fail' : hasMarkup ? 'pass' : 'unmeasured', browserMeasurement, issues: staticIssues },
    realRequiredMedia: { status: status(!media.length), assetIds: media },
    candidateDistance: { status: ir.candidates ? status(Object.values(pairs).every((pair) => pair.minAxesMet)) : 'unmeasured', pairs },
  }
}
