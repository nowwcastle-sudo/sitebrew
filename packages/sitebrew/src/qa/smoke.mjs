import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { designMeasure } from './design-measure.mjs'

const widths = [1440, 768, 375]
const viewportHeight = (width) => width === 375 ? 812 : 900
const escapeAttribute = (value) => value.replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const unmeasured = (reason) => ({
  status: 'unmeasured', reason, viewports: Object.fromEntries(widths.map((width) => [width, 'unmeasured'])),
})
// The page may load its own web fonts, from the three hosts Sitebrew's font links name and nothing else: width, wrapping and overlap
// are measured with the fonts a visitor gets, not with a fallback that is wider or narrower than the real face.
const policy = "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src https://fonts.gstatic.com https://cdn.jsdelivr.net; img-src data:; form-action 'none'; base-uri 'none'"

async function collectMeasurements() {
  const frames = [...document.querySelectorAll('iframe')]
  const report = {}
  // Web fonts come after the load event; measure once they are in (or after a short wait when they cannot be reached).
  await Promise.all(frames.map((frame) => { const fonts = frame.contentDocument?.fonts; return fonts ? Promise.race([fonts.ready, new Promise((done) => setTimeout(done, 2500))]) : null }))
  for (const frame of frames) {
    const doc = frame.contentDocument
    const root = doc?.documentElement
    if (!root || !doc.querySelector('meta[data-sb-smoke]')) continue
    const width = Number(frame.dataset.width)
    const clientWidth = root.clientWidth
    const visible = (node) => node?.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    const scrollsInside = (node) => {
      for (let parent = node.parentElement; parent && parent !== doc.body; parent = parent.parentElement) {
        if (['auto', 'scroll'].includes(doc.defaultView.getComputedStyle(parent).overflowX)) return true
      }
      return false
    }
    // An agent-written page is judged on what it really draws: real contrast, real text size, 24px WCAG 2.2 targets.
    const designed = Boolean(doc.querySelector('.sbd-root'))
    const extra = designed ? designMeasure(doc, document) : null
    let scrollWidth = Math.max(root.scrollWidth, doc.body.scrollWidth)
    for (const node of designed ? [] : doc.body.querySelectorAll('*')) {
      const { right } = node.getBoundingClientRect()
      if (right > clientWidth + 1 && visible(node) && !scrollsInside(node)) {
        scrollWidth = Math.max(scrollWidth, Math.ceil(right))
      }
    }
    const controls = [...doc.querySelectorAll('a[href], button, input:not([type=hidden]), textarea, select, summary, [role=button]')]
      .filter((element) => element.getClientRects().length && !element.disabled)
    const minHitTarget = Math.floor(Math.min(10000, ...controls.map((element) => {
      const { width, height } = element.getBoundingClientRect()
      return Math.min(width, height)
    })))
    const reasons = []
    if (extra) scrollWidth = Math.max(root.scrollWidth, doc.body.scrollWidth, extra.spill)
    if (scrollWidth > clientWidth) reasons.push('HORIZONTAL_OVERFLOW')
    if (extra ? extra.minTarget < 24 : minHitTarget < 44) reasons.push('TAP_TARGET_TOO_SMALL')
    if (extra?.fails.length) reasons.push('LOW_CONTRAST')
    if (extra?.covered.length) reasons.push('CONTROL_COVERED')
    if (extra?.textCovered.length) reasons.push('TEXT_COVERED')
    if (extra?.clipped.length) reasons.push('CONTROL_CLIPPED')
    if (extra?.overlaps.length) reasons.push('TEXT_OVERLAP')
    if (extra?.crushed.length) reasons.push('TEXT_CRUSHED')
    if (extra?.edgeText.length) reasons.push('TEXT_AT_EDGE')
    if (extra?.phoneWrapped.length) reasons.push('PHONE_WRAPPED')
    if (extra?.wordBroken.length) reasons.push('WORD_BROKEN')
    if (extra?.navStacked.length) reasons.push('NAV_STACKED')
    // A finished page names the business at the top, links to its other pages, uses the screen and draws something.
    const shape = []
    if (extra && !extra.layout.brandInHeader) shape.push('BRAND_NOT_IN_HEADER')
    if (extra && extra.layout.pageCount > 1 && extra.layout.navLinks < extra.layout.pageCount - 1) shape.push('NO_NAV')
    if (extra && width >= 1280 && extra.layout.spanRatio < 0.6) shape.push('DESKTOP_EMPTY_SIDES')
    const pageRoute = doc.querySelector('.sbd-root')?.getAttribute('data-sb-route') ?? '/'
    // The home page must say enough to be worth a visit; blind judges called a home under about a thousand characters a thin draft (plain sites run 900 to 4600); Korean packs more into a character, and only a page clearly under the line blocks, one just under it is left alone so the guard does not pad it with new sentences.
    if (extra && width >= 1280 && (doc.querySelector('.sbd-root')?.getAttribute('data-sb-route') ?? '/') === '/' && extra.layout.textChars < (extra.layout.hangulChars > extra.layout.textChars * 0.3 ? 350 : 700)) shape.push('THIN_PAGE')
    reasons.push(...shape)
    if (extra && extra.bodyMedianPx !== null && extra.bodyMedianPx < 16) reasons.push('BODY_TEXT_SMALL')
    const hero = doc.querySelector('.sb-hero')
    const h1 = (hero ?? doc).querySelector('h1')
    let heroFold, h1Lines
    if (width === 1440 || width === 375) {
      const foldHeight = frame.clientHeight
      const inFold = (node) => {
        if (!visible(node)) return false
        const rect = node.getBoundingClientRect()
        return rect.height > 0 && rect.width > 0 && rect.top >= 0 && rect.top < foldHeight &&
          rect.right > 0 && rect.left < clientWidth
      }
      const cta = hero?.querySelector('.sb-cta') ?? doc.querySelector('main .sb-cta') ??
        doc.querySelector('main a[href], main button')
      const requiresCta = Boolean(hero) || !doc.querySelector('main > .sb-section')
      // An agent-written page: the main action is any real link, button, phone or mail link on the first screen,
      // and only the home page has to offer it; a subpage needs its title in view and may start with reading.
      const designedAction = [...doc.querySelectorAll('main a[href], main button, form button, a[href^="tel:"], a[href^="mailto:"]')].some(inFold)
      const isHome = (doc.querySelector('.sbd-root')?.getAttribute('data-sb-route') ?? '/') === '/'
      heroFold = designed ? { h1: inFold(h1), cta: isHome ? designedAction : null } : { h1: inFold(h1), cta: requiresCta ? inFold(cta) : null }
      if (!heroFold.h1) reasons.push('H1_BELOW_FOLD')
      if (heroFold.cta === false) reasons.push('CTA_BELOW_FOLD')
    }
    if (width === 375 && h1 && (/^ko/i.test(root.lang) || /[\uac00-\ud7af]/.test(h1.textContent))) {
      const bands = []
      const range = doc.createRange()
      const walker = doc.createTreeWalker(h1, doc.defaultView.NodeFilter.SHOW_TEXT)
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        range.selectNodeContents(text)
        for (const rect of range.getClientRects()) {
          if (rect.width > 0 && !bands.some((top) => Math.abs(top - rect.top) < 2)) bands.push(rect.top)
        }
      }
      h1Lines = bands.length
      if (h1Lines > 4) reasons.push('H1_TOO_MANY_LINES')
    }
    const fonts = { status: doc.fonts?.status ?? 'unavailable', count: doc.fonts?.size ?? 0 }
    const row = report[width] ??= { scrollWidth, clientWidth, minHitTarget, fonts, reasons: [] }
    // Keep both widths from the same page so different scrollbar states cannot look like overflow.
    if (scrollWidth - clientWidth >= row.scrollWidth - row.clientWidth) {
      row.scrollWidth = scrollWidth
      row.clientWidth = clientWidth
    }
    row.minHitTarget = Math.min(row.minHitTarget, minHitTarget)
    // Say which candidate lost its title or main action on the first screen (the page's own design scope).
    const lost = reasons.filter((code) => ['H1_BELOW_FOLD', 'CTA_BELOW_FOLD', 'H1_TOO_MANY_LINES'].includes(code))
    if (lost.length && extra) row.firstScreen = [...(row.firstScreen ?? []), ...lost.map((code) => ({ scope: extra.scope, code }))].slice(0, 8)
    if (extra) {
      row.minTarget = Math.min(row.minTarget ?? 10000, 24)
      row.design = { contrastFails: [...(row.design?.contrastFails ?? []), ...extra.fails].slice(0, 8),
        unmeasuredText: (row.design?.unmeasuredText ?? 0) + extra.unknown,
        smallTargets: [...(row.design?.smallTargets ?? []), ...extra.smallTargets].slice(0, 8),
        smallText: [...(row.design?.smallText ?? []), ...(extra.bodyMedianPx !== null && extra.bodyMedianPx < 16 ? [{ scope: extra.scope, bodyMedianPx: extra.bodyMedianPx }] : [])].slice(0, 8),
        clipped: [...(row.design?.clipped ?? []), ...extra.clipped].slice(0, 8),
        overlaps: [...(row.design?.overlaps ?? []), ...extra.overlaps].slice(0, 8),
        shape: [...(row.design?.shape ?? []), ...(shape.length ? [{ scope: extra.scope, route: pageRoute, ...extra.layout, reasons: shape }] : [])].slice(0, 8),
        crushed: [...(row.design?.crushed ?? []), ...extra.crushed].slice(0, 8),
        edgeText: [...(row.design?.edgeText ?? []), ...extra.edgeText].slice(0, 8),
        phoneWrapped: [...(row.design?.phoneWrapped ?? []), ...extra.phoneWrapped].slice(0, 8),
        wordBroken: [...(row.design?.wordBroken ?? []), ...extra.wordBroken].slice(0, 8),
        navStacked: [...(row.design?.navStacked ?? []), ...extra.navStacked].slice(0, 8),
        covered: [...(row.design?.covered ?? []), ...extra.covered].slice(0, 8),
        textCovered: [...(row.design?.textCovered ?? []), ...extra.textCovered].slice(0, 8), bodyMedianPx: extra.bodyMedianPx }
    }
    row.reasons = [...new Set([...row.reasons, ...reasons])]
    if (heroFold) {
      row.heroFold ??= heroFold
      row.heroFold.h1 &&= heroFold.h1
      if (heroFold.cta !== null) row.heroFold.cta = (row.heroFold.cta ?? true) && heroFold.cta
    }
    if (h1Lines !== undefined) row.h1Lines = Math.max(row.h1Lines ?? 0, h1Lines)
    if (fonts.status === 'loading') row.fonts.status = 'loading'
    row.fonts.count = Math.max(row.fonts.count, fonts.count)
  }
  document.getElementById('sitebrew-smoke').textContent = JSON.stringify(report)
}

function documentFor(htmlByViewport) {
  const children = widths.flatMap((width) => {
    const pages = htmlByViewport?.[width]
    return (Array.isArray(pages) ? pages : [pages]).filter((html) => typeof html === 'string' && html.trim())
      .map((html) => {
        const csp = '<meta data-sb-smoke http-equiv="Content-Security-Policy" content="' + policy + '">'
        const src = /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, '$&' + csp) : csp + html
        return '<iframe sandbox="allow-same-origin" scrolling="no" style="border:0;width:' + width + 'px;height:' +
          viewportHeight(width) + 'px" data-width="' + width + '" srcdoc="' + escapeAttribute(src) + '"></iframe>'
      })
  })
  return '<!doctype html><meta charset="utf-8"><pre id="sitebrew-smoke"></pre>' +
    children.join('') + '<script>' + designMeasure.toString() + '\naddEventListener("load", ' + collectMeasurements.toString() + ')</script>'
}

export function stopTree(child, exited) {
  if (!child?.pid) return
  if (process.platform === 'win32') {
    if (!exited) {
      spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, timeout: 5000, stdio: 'ignore' })
    }
  } else {
    // The group may already be gone (ESRCH) or, on macOS, be a defunct process Chrome left behind (EPERM): both mean nothing is left to stop.
    try { process.kill(-child.pid, 'SIGKILL') } catch (error) { if (!['ESRCH', 'EPERM'].includes(error.code)) throw error }
  }
  if (!exited) child.kill('SIGKILL')
}

export async function runBrowserSmoke({ htmlByViewport, chromePath, timeoutMs = 25000 } = {}) {
  if (!chromePath) return unmeasured('NO_BROWSER')
  const temp = await mkdtemp(join(tmpdir(), 'sitebrew-chrome-'))
  let child, closed, timer, exited = false
  try {
    const file = join(temp, 'preview.html')
    await writeFile(file, documentFor(htmlByViewport), 'utf8')
    const env = Object.fromEntries(['SystemRoot', 'WINDIR', 'TMP', 'TEMP', 'TMPDIR', 'HOME', 'LANG', 'PATH']
      .filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]))
    child = spawn(chromePath, ['--headless=new', '--disable-gpu', '--disable-background-networking',
      '--disable-dev-shm-usage', '--mute-audio',
      '--disable-extensions', '--disable-sync', '--no-first-run', '--no-default-browser-check', '--disable-breakpad',
      '--disable-crash-reporter', '--window-size=1500,1000', '--user-data-dir=' + join(temp, 'profile'),
      '--virtual-time-budget=4000', '--dump-dom', pathToFileURL(file).href], {
      env, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    })
    closed = new Promise((resolve) => {
      child.once('error', () => resolve(-1))
      child.once('exit', () => { exited = true })
      child.once('close', resolve)
    })
    let measured, tail = ''
    const deadline = new Promise((resolve) => {
      timer = setTimeout(() => resolve('timeout'), timeoutMs)
      child.stdout.setEncoding('utf8').on('data', (chunk) => {
        if (measured) return
        tail += chunk
        const marker = /<pre id="sitebrew-smoke">(\{[^<]+\})<\/pre>/.exec(tail)?.[1]
        tail = tail.slice(-8192)
        if (!marker) return
        try { measured = JSON.parse(marker) } catch { return }
        // Chrome can keep running after dumping the complete report.
        clearTimeout(timer)
        timer = setTimeout(() => resolve('measured'), 500)
      })
    })
    const code = await Promise.race([closed, deadline])
    if (!measured || (code !== 0 && code !== 'measured')) {
      return unmeasured(code === 'timeout' ? 'BROWSER_TIMEOUT' : 'BROWSER_MEASUREMENT_FAILED')
    }
    const viewports = Object.fromEntries(widths.map((width) => {
      const row = measured[width]
      if (!row || ![row.scrollWidth, row.clientWidth, row.minHitTarget].every(Number.isFinite) ||
          row.clientWidth <= 0 || row.clientWidth > width) return [width, 'unmeasured']
      return [width, { ...row, status: row.reasons.length ? 'fail' : 'pass' }]
    }))
    const rows = Object.values(viewports)
    return { status: rows.some((row) => row.status === 'fail') ? 'fail'
      : rows.includes('unmeasured') ? 'unmeasured' : 'pass', viewports }
  } catch {
    return unmeasured('BROWSER_MEASUREMENT_FAILED')
  } finally {
    clearTimeout(timer)
    try {
      stopTree(child, exited)
      await closed
    } finally {
      await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
}
