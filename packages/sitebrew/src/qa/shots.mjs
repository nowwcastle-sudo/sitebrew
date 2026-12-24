// Pictures of what a visitor sees, so the agent can look at its own drafts once and fix the weakest things.
// One headless Chrome run measures a page's height, a second takes the full-page picture. Nothing here judges the page.
import { spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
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
  // The three candidates are drawn side by side; the pages of one candidate follow each other.
  await Promise.all([...perCandidate.values()].map(async (list) => {
    for (const { candidate, route, html } of list) {
      const temp = await mkdtemp(join(tmpdir(), 'sitebrew-shot-'))
      try {
        const slug = route === '/' ? 'home' : route.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'page'
        for (const { size, at, picture, from, pageHeight } of await shootPage({ chromePath, html, sizes, temp })) {
          const target = join(outDir, `${candidate}-${slug}-${size.name}-${at}.png`)
          await copyFile(picture, target)
          files.push({ candidate, route, view: size.name, width: size.width, scrolledTo: from, pageHeight, path: target })
        }
      } finally {
        await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      }
    }
  }))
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
