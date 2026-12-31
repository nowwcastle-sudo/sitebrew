// A dry run saves nothing, but the agent still needs the same verdict a real compose would give about a drawn page.
// This measures only the candidates that carry an agent-written design, in a real browser, and reports the blocking reasons.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CANDIDATE_IDS } from '../core/ir.mjs'
import { createBrowserPool } from './browser-pool.mjs'
import { renderCandidates, scoreDraft } from './self-heal.mjs'
import { standInsOnly } from './stand-ins.mjs'
import { takeShots } from './shots.mjs'
import { runBrowserSmoke } from './smoke.mjs'

export async function previewDesignQa({ ir, env, chromePath, projectRoot, browserPool }) {
  const ids = CANDIDATE_IDS.filter((id) => ir.candidates?.[id]?.design)
  if (!ids.length) return undefined
  const all = renderCandidates(ir)
  const renderedByCandidate = Object.fromEntries(ids.map((id) => [id, all[id]]))
  const pages = Object.values(renderedByCandidate).flat().map(({ html }) => html)
  const ownPool = !browserPool && Boolean(chromePath)
  const pool = browserPool ?? (chromePath ? createBrowserPool(chromePath) : undefined)
  try {
    const browserResult = await runBrowserSmoke({ chromePath, htmlByViewport: { 1440: pages, 768: pages, 375: pages }, browserPool: pool })
    const scored = scoreDraft({ ir, renderedByCandidate, browserResult, env, candidateIds: ids })
    const { status, blockingReasons, hardGates } = scored
    let screenshotError
    const screenshots = projectRoot && (pool || chromePath)
      ? await previewShots({ renderedByCandidate, chromePath, projectRoot, browserPool: pool }).catch((error) => {
        screenshotError = error?.message ? String(error.message).slice(0, 160) : 'preview shots failed'
        process.stderr.write(`[sitebrew] previewDesignQa screenshots failed: ${screenshotError}\n`)
        return undefined
      })
      : undefined
    return {
      // The facade lifts `screenshots` out to data.screenshots, where a real compose puts its pictures too.
      ...(screenshots ? { screenshots } : {}),
      ...(screenshotError ? { screenshotError } : {}),
      status, measuredCandidates: ids, blockingReasons,
      ...(standInsOnly(blockingReasons, ir) ? { standIns: standInsOnly(blockingReasons, ir) } : {}),
      browser: browserResult.status,
      // Warnings are not blockers but a real compose reports them (the same paragraph twice on a page), so the dry run does too.
      ...(Object.values(hardGates.truthGate.byCandidate).some((truth) => truth.warnings?.length)
        ? { warnings: Object.fromEntries(Object.entries(hardGates.truthGate.byCandidate).filter(([, truth]) => truth.warnings?.length).map(([id, truth]) => [id, truth.warnings])) } : {}),
      ...(hardGates.truthGate.awaitingOwner.length ? { awaitingOwner: hardGates.truthGate.awaitingOwner } : {}),
      note: browserResult.status === 'unmeasured'
        ? 'The browser measurement did not run (no browser found or it timed out), so overflow, contrast and first-screen checks were not made. A real compose runs them.'
        : 'Same checks as a real compose, on the candidates you drew only. Fix these before composing; nothing was saved.',
    }
  } finally {
    if (ownPool) await pool.close()
  }
}

// Pictures of the home page only, a few screens each, and only of a concept that changed since the last dry run: the pictures
// of an unchanged concept stay where they are. That keeps a repeat dry run to about a second per redrawn concept.
const PREVIEW_SIZES = [{ name: 'desktop', width: 1280, height: 900, slices: 2 }, { name: 'phone', width: 375, height: 1000, slices: 3 }]
const digest = (html) => createHash('sha256').update(html).digest('hex')

async function previewShots({ renderedByCandidate, chromePath, projectRoot, browserPool }) {
  const dir = join(projectRoot, '.sitebrew', 'preview-shots')
  await mkdir(dir, { recursive: true })
  const book = await readFile(join(dir, 'index.json'), 'utf8').then(JSON.parse, () => ({}))
  const home = Object.entries(renderedByCandidate).flatMap(([candidate, pages]) => {
    const page = pages.find(({ route }) => route === '/') ?? pages[0]
    return page ? [{ candidate, route: page.route, html: page.html }] : []
  })
  const changed = home.filter(({ candidate, html }) => book[candidate]?.hash !== digest(html))
  const fresh = changed.length ? await takeShots({ chromePath, pages: changed, outDir: dir, sizes: PREVIEW_SIZES, onlyCandidates: changed.map(({ candidate }) => candidate), browserPool }) : { status: 'taken', files: [] }
  if (fresh.status !== 'taken' && changed.length) return undefined
  const next = {}
  for (const { candidate, html } of home) {
    const files = changed.some((page) => page.candidate === candidate) ? fresh.files.filter((file) => file.candidate === candidate) : book[candidate].files
    next[candidate] = { hash: digest(html), files }
  }
  await writeFile(join(dir, 'index.json'), JSON.stringify(next), 'utf8')
  return { status: 'taken', dir, redrawn: changed.map(({ candidate }) => candidate), files: Object.values(next).flatMap(({ files }) => files),
    howToUse: 'Home page only, first screens: open each picture (the Read tool shows images) before you compose. A concept that did not change keeps its earlier pictures. The real compose pictures every page.' }
}
