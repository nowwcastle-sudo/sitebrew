import { candidateDistances } from '../core/grammar.mjs'
import { CANDIDATE_IDS, resolveCandidate } from '../core/ir.mjs'
import { runTruthGate } from '../core/truth.mjs'
import { resolveDesignTokens } from '../core/tokens.mjs'

const linear = (x) => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
const clamp = (value) => Math.min(1, Math.max(0, value))
const weights = [0.2126, 0.7152, 0.0722]
const named = { black: '#000', white: '#fff', red: '#f00', blue: '#00f', green: '#008000',
  gray: '#808080', grey: '#808080', yellow: '#ff0', navy: '#000080', purple: '#800080', rebeccapurple: '#663399' }

function toLinearRgb(input) {
  if (typeof input !== 'string') return null
  const text = input.trim().toLowerCase()
  const value = Object.hasOwn(named, text) ? named[text] : text
  const hex = /^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/.exec(value)?.[1]
  if (hex) {
    const pieces = hex.length <= 4 ? [...hex].map((char) => char + char) : hex.match(/../g)
    if (pieces.length === 4 && pieces[3] !== 'ff') return null
    return pieces.slice(0, 3).map((part) => linear(parseInt(part, 16) / 255))
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value)
  if (rgb) {
    const channels = rgb[1].trim().split(/\s*[,/]\s*|\s+/)
    if (channels.length < 3 || channels.length > 4 || (channels[3] && !/^(?:1(?:\.0+)?|100%)$/.test(channels[3]))) return null
    const result = channels.slice(0, 3).map((part) => parseFloat(part) / (part.endsWith('%') ? 100 : 255))
    return result.every(Number.isFinite) ? result.map((channel) => linear(clamp(channel))) : null
  }
  const oklch = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)(%?)\s+([+-]?[\d.]+)(deg|rad|turn|grad)?\s*(?:\/\s*(1(?:\.0+)?|100%)\s*)?\)$/.exec(value)
  if (!oklch) return null
  const [, light, lightUnit, chroma, chromaUnit, angle, angleUnit = 'deg'] = oklch
  const L = Number(light) / (lightUnit ? 100 : 1)
  const C = Number(chroma) * (chromaUnit ? 0.004 : 1)
  const h = Number(angle) * { deg: Math.PI / 180, rad: 1, turn: 2 * Math.PI, grad: Math.PI / 200 }[angleUnit]
  if (![L, C, h].every(Number.isFinite)) return null
  const a = C * Math.cos(h)
  const b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(clamp)
}

export function contrastRatio(a, b) {
  const values = [a, b].map(toLinearRgb)
  if (values.some((value) => !value)) return null
  const [x, y] = values.map((rgb) => rgb.reduce((value, channel, i) => value + channel * weights[i], 0))
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

export function themeContrast(tokens) {
  const modes = tokens.mode === 'system' ? ['light', 'dark'] : [tokens.mode]
  return modes.flatMap((mode) => {
    const theme = tokens[mode]
    return [['fg', 'bg', 4.5], ['card-fg', 'card', 4.5],
      ['buttonFg', 'buttonBg', 3], ['largeFg', 'largeBg', 3]].map(([fg, bg, minimum]) => ({
      mode, fg, bg, minimum,
      ratio: contrastRatio(theme[fg] ?? theme[fg === 'buttonFg' ? 'card-fg' : 'fg'],
        theme[bg] ?? theme[bg === 'buttonBg' ? 'card' : 'bg']),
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
