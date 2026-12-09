import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { escapeHtml } from '../studio/shell.mjs'

const widths = [1440, 768, 375]
const unmeasured = (reason) => ({
  status: 'unmeasured', reason, viewports: Object.fromEntries(widths.map((width) => [width, 'unmeasured'])),
})
const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'"

function collectMeasurements() {
  const frames = [...document.querySelectorAll('iframe')]
  const report = {}
  for (const frame of frames) {
    const doc = frame.contentDocument
    const root = doc?.documentElement
    if (!root || !doc.querySelector('meta[data-sb-smoke]')) continue
    const width = Number(frame.dataset.width)
    const clientWidth = root.clientWidth
    const boxes = [...doc.body.querySelectorAll('*')].filter((node) => node.getClientRects().length)
      .map((node) => node.getBoundingClientRect())
    const scrollWidth = Math.ceil(Math.max(root.scrollWidth, doc.body.scrollWidth, ...boxes.map((box) => box.right)))
    const controls = [...doc.querySelectorAll('a[href], button, input:not([type=hidden]), textarea, select, summary, [role=button]')]
      .filter((element) => element.getClientRects().length && !element.disabled)
    const minHitTarget = Math.floor(Math.min(10000, ...controls.map((element) => {
      const { width, height } = element.getBoundingClientRect()
      return Math.min(width, height)
    })))
    const row = report[width] ??= { scrollWidth, clientWidth, minHitTarget }
    // Keep both widths from the same page so different scrollbar states cannot look like overflow.
    if (scrollWidth - clientWidth >= row.scrollWidth - row.clientWidth) {
      row.scrollWidth = scrollWidth
      row.clientWidth = clientWidth
    }
    row.minHitTarget = Math.min(row.minHitTarget, minHitTarget)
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
        return '<iframe sandbox="allow-same-origin" style="border:0;width:' + width + 'px;height:900px" data-width="' +
          width + '" srcdoc="' + escapeHtml(src) + '"></iframe>'
      })
  })
  return '<!doctype html><meta charset="utf-8"><pre id="sitebrew-smoke"></pre>' +
    children.join('') + '<script>addEventListener("load", ' + collectMeasurements.toString() + ')</script>'
}

function stopTree(child, exited) {
  if (!child?.pid) return
  if (process.platform === 'win32') {
    if (!exited) {
      spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, timeout: 5000, stdio: 'ignore' })
    }
  } else {
    try { process.kill(-child.pid, 'SIGKILL') } catch (error) { if (error.code !== 'ESRCH') throw error }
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
      '--dump-dom', pathToFileURL(file).href], {
      env, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    })
    closed = new Promise((resolve) => {
      child.once('error', () => resolve(-1))
      child.once('close', (code) => { exited = true; resolve(code) })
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
      return [width, { ...row, status: row.scrollWidth <= row.clientWidth && row.minHitTarget >= 44 ? 'pass' : 'fail' }]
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
