// Pictures of what a visitor sees, so the agent can look at its own drafts once and fix the weakest things.
// Uses the shared headless Chrome CDP pool and captures each vertical slice with CDP clip (preserving fixed headers & 100vh).
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createBrowserPool } from './browser-pool.mjs'

export const SHOT_SIZES = [{ name: 'desktop', width: 1280, height: 900, slices: 3 }, { name: 'phone', width: 375, height: 1000, slices: 5 }]
const MAX_ROUTES = 5

async function shootPageCdp(pool, { html, sizes, temp }) {
  const page = join(temp, 'page.html')
  await writeFile(page, html, 'utf8')
  const bySize = await Promise.all(sizes.map((size) => pool.withTab({ width: size.width, height: size.height, timeoutMs: 25000 }, async ({ call, waitForLoad }) => {
    await call('Page.enable')
    const loaded = waitForLoad(8000)
    await call('Page.navigate', { url: pathToFileURL(page).href })
    await loaded
    await call('Runtime.evaluate', {
      expression: 'Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]).then(() => new Promise(r => setTimeout(r, 100)))',
      awaitPromise: true,
    })
    const { result } = await call('Runtime.evaluate', {
      expression: 'Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)',
      returnByValue: true,
    })
    const total = Number(result.value) || size.height
    const count = Math.max(1, Math.min(size.slices, Math.ceil(total / size.height)))
    const taken = []
    for (let at = 0; at < count; at++) {
      const y = at * size.height
      const sliceHeight = at === 0 ? size.height : Math.min(size.height, Math.max(1, total - y))
      const { data } = await call('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y, width: size.width, height: sliceHeight, scale: 1 },
        captureBeyondViewport: true,
      })
      const buffer = Buffer.from(data, 'base64')
      const picture = join(temp, `${size.name}-${at + 1}.png`)
      await writeFile(picture, buffer)
      taken.push({ size, at: at + 1, picture, buffer, from: y, pageHeight: total })
    }
    return taken
  })))
  return bySize.flat()
}

// pages: [{ candidate, route, html }]. Writes outDir/<candidate>-<route>-<desktop|phone>-<slice>.png and answers what it wrote.
export async function takeShots({ chromePath, pages, outDir, sizes = SHOT_SIZES, onlyCandidates, browserPool }) {
  if (!browserPool && !chromePath) return { status: 'skipped', reason: 'NO_BROWSER', files: [] }
  const wanted = (pages ?? []).filter(({ candidate }) => !onlyCandidates || onlyCandidates.includes(candidate))
  const perCandidate = new Map()
  for (const page of wanted) {
    const list = perCandidate.get(page.candidate) ?? []
    if (list.length < MAX_ROUTES) list.push(page)
    perCandidate.set(page.candidate, list)
  }
  await mkdirFallback(outDir)
  for (const name of await readdir(outDir)) {
    if ([...perCandidate.keys()].some((id) => name.startsWith(id + '-')) && name.endsWith('.png')) await rm(join(outDir, name), { force: true })
  }
  if (!perCandidate.size) return { status: 'skipped', reason: 'BROWSER_SHOT_FAILED', files: [] }

  const files = []
  const failures = []
  const ownPool = !browserPool
  const pool = browserPool ?? createBrowserPool(chromePath)
  try {
    await Promise.all([...perCandidate.values()].map(async (list) => {
      for (const { candidate, route, html } of list) {
        const temp = await mkdtemp(join(tmpdir(), 'sitebrew-shot-'))
        try {
          const slug = route === '/' ? 'home' : route.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'page'
          let slices = []
          try {
            slices = await shootPageCdp(pool, { html, sizes, temp })
          } catch (error) {
            const message = error?.message ? String(error.message).slice(0, 160) : 'screenshot failed'
            failures.push({ candidate, route, error: message })
            process.stderr.write(`[sitebrew] takeShots(${candidate} ${route}): ${message}\n`)
          }
          for (const { size, at, buffer, from, pageHeight } of slices) {
            const target = join(outDir, `${candidate}-${slug}-${size.name}-${at}.png`)
            await writeFile(target, buffer)
            files.push({ candidate, route, view: size.name, width: size.width, scrolledTo: from, pageHeight, path: target })
          }
        } finally {
          await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
        }
      }
    }))
  } finally {
    if (ownPool) await pool.close()
  }
  files.sort((left, right) => left.path.localeCompare(right.path))
  return {
    status: files.length ? 'taken' : 'skipped',
    ...(files.length ? {} : { reason: 'BROWSER_SHOT_FAILED' }),
    ...(failures.length ? { errors: failures } : {}),
    files,
  }
}

async function mkdirFallback(dir) {
  const { mkdir } = await import('node:fs/promises')
  await mkdir(dir, { recursive: true })
}

// For the facade: only candidates that carry their own design, and only the ones named (or all when none are).
export async function takeDraftShots({ renderedByCandidate, ir, chromePath, projectRoot, only, browserPool }) {
  const designed = Object.keys(ir.candidates ?? {}).filter((id) => ir.candidates[id]?.design && (!only || only.includes(id)))
  if (!designed.length) return undefined
  const pages = designed.flatMap((candidate) => (renderedByCandidate[candidate] ?? []).map(({ route, html }) => ({ candidate, route, html })))
  const outDir = join(projectRoot, '.sitebrew', 'shots')
  const result = await takeShots({ chromePath, pages, outDir, onlyCandidates: designed, browserPool })
  return {
    ...result, dir: outDir,
    howToUse: 'Open each picture (the Read tool shows images). Numbered files continue down the same page: -1 is the first screen, -2 the next one. Name the weakest things per candidate on desktop and on the phone, then fix them with one design revise.',
  }
}
