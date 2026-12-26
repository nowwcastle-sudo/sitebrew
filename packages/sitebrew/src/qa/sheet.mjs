// One picture of the first screens of every candidate, desktop and phone side by side, so a chooser reads one image instead of a dozen.
// It only lays out the pictures a draft already has (qa/shots.mjs); nothing here judges them.
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { stopTree } from './smoke.mjs'

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const DESKTOP_WIDTH = 460
const PHONE_WIDTH = 170
const PAD = 10

export const sheetHtml = (files) => {
  const ids = [...new Set(files.map(({ candidate }) => candidate))].sort()
  const pick = (id, view) => files.find((file) => file.candidate === id && file.route === '/' && file.view === view && file.scrolledTo === 0)
  const columns = ids.map((id) => {
    const desktop = pick(id, 'desktop'), phone = pick(id, 'phone')
    return `<div class="c"><b>${esc(id)}</b>${desktop ? `<img src="${pathToFileURL(desktop.path).href}" width="${DESKTOP_WIDTH}">` : ''}${phone ? `<img src="${pathToFileURL(phone.path).href}" width="${PHONE_WIDTH}">` : ''}</div>`
  })
  return `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#888;font:bold 20px sans-serif}.c{display:inline-block;vertical-align:top;margin:${PAD}px;background:#fff;padding:${PAD}px}.c img{display:block;margin-top:${PAD}px;border:1px solid #444}</style><body>${columns.join('')}</body>`
}

export async function contactSheet({ chromePath, files, outDir, name = 'sheet.png' }) {
  if (!chromePath || !Array.isArray(files) || !files.some((file) => file.route === '/' && file.scrolledTo === 0)) return null
  const temp = await mkdtemp(join(tmpdir(), 'sb-sheet-'))
  try {
    await mkdir(outDir, { recursive: true })
    const page = join(temp, 'sheet.html')
    await writeFile(page, sheetHtml(files), 'utf8')
    const ids = new Set(files.map(({ candidate }) => candidate)).size
    const out = join(outDir, name)
    const width = ids * (DESKTOP_WIDTH + 4 * PAD) + PAD
    const height = Math.round(DESKTOP_WIDTH * 900 / 1280) + Math.round(PHONE_WIDTH * 1000 / 375) + 8 * PAD + 40
    const ok = await new Promise((resolve) => {
      const child = spawn(chromePath, ['--headless=new', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars', '--no-first-run', '--disable-extensions',
        '--allow-file-access-from-files', '--user-data-dir=' + join(temp, 'p'), `--screenshot=${out}`, `--window-size=${width},${height}`, pathToFileURL(page).href],
      { detached: process.platform !== 'win32', windowsHide: true, stdio: 'ignore' })
      let exited = false, done = false
      const finish = (value) => { if (done) return; done = true; clearTimeout(timer); try { stopTree(child, exited) } catch { /* gone */ } resolve(value) }
      const timer = setTimeout(() => finish(false), 20000)
      child.once('exit', () => { exited = true })
      child.once('close', (code) => finish(code === 0))
      child.once('error', () => finish(false))
    })
    return ok ? out : null
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  }
}
