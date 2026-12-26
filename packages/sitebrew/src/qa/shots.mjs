// Pictures of what a visitor sees, so the agent can look at its own drafts once and fix the weakest things.
// One headless Chrome run measures a page's height, a second takes the full-page picture. Nothing here judges the page.
import { spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { stopTree } from './smoke.mjs'

// A picture is one real screen of the page, moved up by the offset (a scroll does not paint in a headless screenshot): heights stay as a visitor sees them (100vh is one screen)
// and each file stays small enough to read without being shrunk.
export const SHOT_SIZES = [{ name: 'desktop', width: 1280, height: 900, slices: 3 }, { name: 'phone', width: 375, height: 1000, slices: 5 }]
const MAX_ROUTES = 5
const probe = '<script>addEventListener("load",function(){var y=Number(new URLSearchParams(location.search).get("y"))||0;if(y)document.documentElement.style.marginTop=(-y)+"px";setTimeout(function(){document.title="H"+Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0)},50)})</script>'

function runChrome(chromePath, args, { timeoutMs = 20000, collect = false } = {}) {
  return new Promise((resolve) => {
    const env = Object.fromEntries(['SystemRoot', 'WINDIR', 'TMP', 'TEMP', 'TMPDIR', 'HOME', 'LANG', 'PATH', 'DISPLAY']
      .filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]))
    const child = spawn(chromePath, ['--headless=new', '--disable-gpu', '--disable-dev-shm-usage', '--mute-audio', '--hide-scrollbars',
      '--disable-extensions', '--disable-sync', '--no-first-run', '--no-default-browser-check', '--disable-breakpad', '--disable-crash-reporter',
      ...args], { env, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', collect ? 'pipe' : 'ignore', 'ignore'] })
    let out = '', exited = false, done = false
    const finish = (value) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try { stopTree(child, exited) } catch { /* already gone */ }
      resolve(value)
    }
    const timer = setTimeout(() => finish({ ok: false, out }), timeoutMs)
    child.stdout?.setEncoding('utf8').on('data', (chunk) => { out += chunk })
    child.once('error', () => finish({ ok: false, out }))
    child.once('exit', () => { exited = true })
    child.once('close', (code) => finish({ ok: code === 0, out }))
  })
}

async function shootPage({ chromePath, html, sizes, temp }) {
  const page = join(temp, 'page.html')
  await writeFile(page, /<\/body>/i.test(html) ? html.replace(/<\/body>/i, probe + '$&') : html + probe, 'utf8')
  const url = (y) => pathToFileURL(page).href + '?y=' + y
  // Both widths are measured and shot at the same time; each Chrome run has its own profile folder.
  const bySize = await Promise.all(sizes.map(async (size) => {
    const window = `--window-size=${size.width},${size.height}`
    const measured = await runChrome(chromePath, ['--user-data-dir=' + join(temp, 'm-' + size.name), '--dump-dom', '--virtual-time-budget=3000', window, url(0)], { collect: true })
    const total = Number(/<title>H(\d+)<\/title>/.exec(measured.out)?.[1]) || size.height
    const count = Math.max(1, Math.min(size.slices, Math.ceil(total / size.height)))
    const slices = await Promise.all(Array.from({ length: count }, async (_, at) => {
      const picture = join(temp, `${size.name}-${at + 1}.png`)
      const shot = await runChrome(chromePath, ['--user-data-dir=' + join(temp, `s-${size.name}-${at}`), `--screenshot=${picture}`, '--virtual-time-budget=3000', window, url(at * size.height)])
      return shot.ok ? { size, at: at + 1, picture, from: at * size.height, pageHeight: total } : null
    }))
    return slices.filter(Boolean)
  }))
  const taken = bySize.flat()
  return taken
}

// One headless Chrome for the whole run. Every picture of a page comes from one page load through the DevTools protocol, so a
// compose that draws three candidates starts Chrome once instead of about sixty times (a Chrome start costs seconds on Windows).
const CDP_FLAGS = ['--headless=new', '--disable-gpu', '--disable-dev-shm-usage', '--mute-audio', '--hide-scrollbars', '--disable-extensions',
  '--disable-sync', '--no-first-run', '--no-default-browser-check', '--disable-breakpad', '--disable-crash-reporter', '--disable-background-networking']
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function openBrowser(chromePath, temp) {
  const env = Object.fromEntries(['SystemRoot', 'WINDIR', 'TMP', 'TEMP', 'TMPDIR', 'HOME', 'LANG', 'PATH', 'DISPLAY']
    .filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]))
  const profile = join(temp, 'browser-profile')
  const child = spawn(chromePath, [...CDP_FLAGS, '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
    { env, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] })
  let exited = false
  child.once('exit', () => { exited = true })
  const close = () => { try { stopTree(child, exited) } catch { /* already gone */ } }
  try {
    let endpoint
    for (let waited = 0; waited < 15000 && !endpoint && !exited; waited += 50) {
      const text = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')
      const [port, path] = text.split('\n')
      if (/^\d+$/.test(port) && path?.startsWith('/devtools/')) endpoint = `ws://127.0.0.1:${port}${path}`
      else await sleep(50)
    }
    if (!endpoint || typeof WebSocket !== 'function') throw new Error('no DevTools endpoint')
    const socket = new WebSocket(endpoint)
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('DevTools connection failed')) })
    let next = 0
    const waiting = new Map()
    const listeners = new Set()
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(String(data))
      if (message.id !== undefined) {
        const entry = waiting.get(message.id)
        waiting.delete(message.id)
        if (entry) message.error ? entry.reject(new Error(message.error.message)) : entry.resolve(message.result ?? {})
      } else for (const listener of listeners) listener(message)
    }
    socket.onclose = () => { for (const entry of waiting.values()) entry.reject(new Error('DevTools closed')); waiting.clear() }
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const id = ++next
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error(method + ' timed out')) }, 20000)
      waiting.set(id, { resolve: (value) => { clearTimeout(timer); resolve(value) }, reject: (error) => { clearTimeout(timer); reject(error) } })
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
    return { send, listeners, close: () => { try { socket.close() } catch { /* closed */ } close() } }
  } catch (error) {
    close()
    throw error
  }
}

async function shootPageCdp(browser, { html, sizes, temp }) {
  const page = join(temp, 'page.html')
  await writeFile(page, html, 'utf8')
  const bySize = await Promise.all(sizes.map(async (size) => {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
    const call = (method, params) => browser.send(method, params, sessionId)
    try {
      await call('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: false })
      await call('Page.enable')
      const loaded = new Promise((resolve) => {
        const done = () => { clearTimeout(timer); browser.listeners.delete(listener); resolve() }
        const listener = (message) => { if (message.sessionId === sessionId && message.method === 'Page.loadEventFired') done() }
        const timer = setTimeout(done, 8000)
        browser.listeners.add(listener)
      })
      await call('Page.navigate', { url: pathToFileURL(page).href })
      await loaded
      // Fonts and the first paint settle before anything is measured, the same budget the one-picture-per-launch path gave.
      await call('Runtime.evaluate', { expression: 'Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]).then(() => new Promise(r => setTimeout(r, 100)))', awaitPromise: true })
      const { result } = await call('Runtime.evaluate', { expression: 'Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)', returnByValue: true })
      const total = Number(result.value) || size.height
      const count = Math.max(1, Math.min(size.slices, Math.ceil(total / size.height)))
      const taken = []
      for (let at = 0; at < count; at++) {
        // The same move as the one-launch path: shift the page up by the offset, so 100vh stays one screen.
        await call('Runtime.evaluate', { expression: `document.documentElement.style.marginTop = "${-at * size.height}px"; new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`, awaitPromise: true })
        const { data } = await call('Page.captureScreenshot', { format: 'png' })
        const picture = join(temp, `${size.name}-${at + 1}.png`)
        await writeFile(picture, Buffer.from(data, 'base64'))
        taken.push({ size, at: at + 1, picture, from: at * size.height, pageHeight: total })
      }
      return taken
    } finally {
      await browser.send('Target.closeTarget', { targetId }).catch(() => {})
    }
  }))
  return bySize.flat()
}

// pages: [{ candidate, route, html }]. Writes outDir/<candidate>-<route>-<desktop|phone>.png and answers what it wrote.
export async function takeShots({ chromePath, pages, outDir, sizes = SHOT_SIZES, onlyCandidates }) {
  if (!chromePath) return { status: 'skipped', reason: 'NO_BROWSER', files: [] }
  const wanted = pages.filter(({ candidate }) => !onlyCandidates || onlyCandidates.includes(candidate))
  const perCandidate = new Map()
  for (const page of wanted) {
    const list = perCandidate.get(page.candidate) ?? []
    if (list.length < MAX_ROUTES) list.push(page)
    perCandidate.set(page.candidate, list)
  }
  await mkdir(outDir, { recursive: true })
  // Pictures of a candidate that is drawn again replace the old ones, so no stale screen is ever looked at.
  for (const name of await readdir(outDir)) if ([...perCandidate.keys()].some((id) => name.startsWith(id + '-')) && name.endsWith('.png')) await rm(join(outDir, name), { force: true })
  const files = []
  const shared = await mkdtemp(join(tmpdir(), 'sitebrew-shots-'))
  let browser
  try { browser = await openBrowser(chromePath, shared) } catch { browser = undefined }
  // The three candidates are drawn side by side; the pages of one candidate follow each other.
  try {
  await Promise.all([...perCandidate.values()].map(async (list) => {
    for (const { candidate, route, html } of list) {
      const temp = await mkdtemp(join(tmpdir(), 'sitebrew-shot-'))
      try {
        const slug = route === '/' ? 'home' : route.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'page'
        const slices = browser ? await shootPageCdp(browser, { html, sizes, temp }).catch(() => undefined) : undefined
        for (const { size, at, picture, from, pageHeight } of slices ?? await shootPage({ chromePath, html, sizes, temp })) {
          const target = join(outDir, `${candidate}-${slug}-${size.name}-${at}.png`)
          await copyFile(picture, target)
          files.push({ candidate, route, view: size.name, width: size.width, scrolledTo: from, pageHeight, path: target })
        }
      } finally {
        await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      }
    }
  }))
  } finally {
    browser?.close()
    await rm(shared, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
  files.sort((left, right) => left.path.localeCompare(right.path))
  return { status: files.length ? 'taken' : 'skipped', ...(files.length ? {} : { reason: 'BROWSER_SHOT_FAILED' }), files }
}

// For the facade: only candidates that carry their own design, and only the ones named (or all when none are).
export async function takeDraftShots({ renderedByCandidate, ir, chromePath, projectRoot, only }) {
  const designed = Object.keys(ir.candidates ?? {}).filter((id) => ir.candidates[id]?.design && (!only || only.includes(id)))
  if (!designed.length) return undefined
  const pages = designed.flatMap((candidate) => (renderedByCandidate[candidate] ?? []).map(({ route, html }) => ({ candidate, route, html })))
  const outDir = join(projectRoot, '.sitebrew', 'shots')
  const result = await takeShots({ chromePath, pages, outDir, onlyCandidates: designed })
  return { ...result, dir: outDir,
    howToUse: 'Open each picture (the Read tool shows images). Numbered files continue down the same page: -1 is the first screen, -2 the next one. Name the weakest things per candidate on desktop and on the phone, then fix them with one design revise.' }
}
