// "Did the guard step keep the design?" Captures the original page (isolated natively via Chrome CDP) and the adopted
// page via the shared Chrome CDP pool, then compares pixels in pure Node (zero extra Chrome processes).
import { mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBrowserPool } from './browser-pool.mjs'
import { decodePng, diffRgbaBands } from './png.mjs'

const WIDTH = 1440
const HEIGHT = 3600
const BANDS = 12

async function capturePngBuffer(pool, filePath, allowedRoot) {
  const resolvedFile = resolve(filePath)
  const realRoot = realpathSync(resolve(allowedRoot))
  const realDoc = realpathSync(resolvedFile)
  return pool.withTab({ width: WIDTH, height: HEIGHT, timeoutMs: 25000 }, async ({ call, sessionId, listeners, waitForLoad }) => {
    await call('Page.enable')
    const { frameTree } = await call('Page.getFrameTree')
    const mainFrameId = frameTree?.frame?.id
    await call('Emulation.setScriptExecutionDisabled', { value: true })
    await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
    let mainDocAllowed = false
    const onEvent = (message) => {
      if (message.sessionId !== sessionId) return
      if (message.method === 'Page.javascriptDialogOpening') {
        call('Page.handleJavaScriptDialog', { accept: false }).catch(() => {})
        return
      }
      if (message.method !== 'Fetch.requestPaused') return
      const params = message.params ?? {}
      const requestId = params.requestId
      if (!requestId) return
      let allow = false
      try {
        const parsed = new URL(params.request?.url ?? '')
        if (parsed.protocol === 'data:') {
          allow = params.resourceType !== 'Document'
        } else if (parsed.protocol === 'file:' && parsed.hostname === '') {
          parsed.search = ''
          parsed.hash = ''
          const realTarget = realpathSync(fileURLToPath(parsed))
          if (statSync(realTarget).isFile()) {
            if (params.resourceType === 'Document') {
              if (!mainDocAllowed && params.frameId === mainFrameId && realTarget === realDoc) {
                mainDocAllowed = true
                allow = true
              }
            } else {
              const rel = relative(realRoot, realTarget)
              allow = rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
            }
          }
        }
      } catch {
        allow = false
      } finally {
        if (allow) {
          call('Fetch.continueRequest', { requestId }).catch(() => {})
        } else {
          const errorReason = params.resourceType === 'Document' && params.frameId === mainFrameId ? 'Aborted' : 'BlockedByClient'
          call('Fetch.failRequest', { requestId, errorReason }).catch(() => {})
        }
      }
    }
    listeners.add(onEvent)
    try {
      const loaded = waitForLoad(8000)
      await call('Page.navigate', { url: pathToFileURL(resolvedFile).href })
      await loaded
      await Promise.race([
        call('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true }).catch(() => {}),
        new Promise((resolveTimer) => setTimeout(resolveTimer, 2500)),
      ])
      await new Promise((resolveTimer) => setTimeout(resolveTimer, 100))
      const { data } = await call('Page.captureScreenshot', { format: 'png' })
      return Buffer.from(data, 'base64')
    } finally {
      listeners.delete(onEvent)
    }
  })
}

const where = (index) => `${Math.round(index / BANDS * 100)}–${Math.round((index + 1) / BANDS * 100)}% down the page`

// pairs: [{ candidate, route, originalFile, adoptedHtml }]. Answers { candidate, route, diff, worst, hint } per pair.
export async function compareAdoption({ chromePath, pairs, browserPool }) {
  if (!pairs?.length) return []
  if (!browserPool && !chromePath) return pairs.map(({ candidate, route }) => ({ candidate, route, measured: false }))
  const temp = mkdtempSync(join(tmpdir(), 'sb-compare-'))
  const ownPool = !browserPool
  const pool = browserPool ?? createBrowserPool(chromePath)
  try {
    const out = []
    for (const [at, { candidate, route, originalFile, adoptedHtml }] of pairs.entries()) {
      try {
        const adoptedFile = join(temp, `adopted-${at}.html`)
        writeFileSync(adoptedFile, adoptedHtml)
        const [pngA, pngB] = await Promise.all([
          capturePngBuffer(pool, originalFile, dirname(resolve(originalFile))),
          capturePngBuffer(pool, adoptedFile, temp),
        ])
        const result = diffRgbaBands(decodePng(pngA), decodePng(pngB), BANDS)
        const worst = result.bands.map((diff, index) => ({ diff, index })).sort((a, b) => b.diff - a.diff)[0]
        const differs = result.diff > 0.12 || worst.diff > 0.35
        out.push({
          candidate, route, measured: true, diff: Math.round(result.diff * 100) / 100,
          ...(differs ? {
            worst: where(worst.index),
            hint: 'The page Sitebrew shows differs from the one you wrote, most ' + where(worst.index) +
              '. A font, a drawing, a part a script built or a section may be missing: compare the two and fix the files or the report items in adoptionReport.',
          } : {}),
        })
      } catch (error) {
        const reason = error?.message ? String(error.message).slice(0, 160) : 'compare failed'
        process.stderr.write(`[sitebrew] compareAdoption(${candidate} ${route}): ${reason}\n`)
        out.push({ candidate, route, measured: false, error: reason })
      }
    }
    return out
  } finally {
    if (ownPool) await pool.close()
    try { rmSync(temp, { recursive: true, force: true }) } catch { /* temp only */ }
  }
}
