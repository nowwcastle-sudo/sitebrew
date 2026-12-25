// "Did the guard step keep the design?" Renders the page the agent wrote and the page Sitebrew now shows, at desktop width,
// and compares the two pictures in headless Chrome (which decodes the images itself, so nothing is installed for it).
// A lost font, drawing, script-built part or section shows up as a band of the page that differs, with a plain hint.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { stopTree } from './smoke.mjs'

const WIDTH = 1440
const HEIGHT = 3600
const BANDS = 12

function runChrome(chromePath, args, { timeoutMs = 25000, collect = false } = {}) {
  return new Promise((resolve) => {
    const profile = mkdtempSync(join(tmpdir(), 'sb-compare-profile-'))
    const env = Object.fromEntries(['SystemRoot', 'WINDIR', 'TMP', 'TEMP', 'TMPDIR', 'HOME', 'LANG', 'PATH', 'DISPLAY']
      .filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]))
    const child = spawn(chromePath, ['--headless=new', '--disable-gpu', '--disable-dev-shm-usage', '--mute-audio', '--hide-scrollbars', '--disable-extensions',
      '--disable-sync', '--no-first-run', '--no-default-browser-check', '--disable-breakpad', '--user-data-dir=' + profile, ...args],
    { env, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', collect ? 'pipe' : 'ignore', 'ignore'] })
    let out = '', exited = false, done = false
    const finish = (value) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try { stopTree(child, exited) } catch { /* already gone */ }
      try { rmSync(profile, { recursive: true, force: true }) } catch { /* temp only */ }
      resolve(value)
    }
    const timer = setTimeout(() => finish({ ok: false, out }), timeoutMs)
    child.stdout?.setEncoding('utf8').on('data', (chunk) => { if (out.length < 200_000) out += chunk })
    child.once('error', () => finish({ ok: false, out }))
    child.once('exit', () => { exited = true })
    child.once('close', (code) => finish({ ok: code === 0, out }))
  })
}

const shoot = (chromePath, url, png) => runChrome(chromePath, ['--virtual-time-budget=4000', `--window-size=${WIDTH},${HEIGHT}`, '--screenshot=' + png, url])

const COMPARE = `<!doctype html><meta charset="utf-8"><body><script>
function load(src){return new Promise(function(ok,no){var i=new Image();i.onload=function(){ok(i)};i.onerror=no;i.src=src})}
function pixels(i){var c=document.createElement('canvas');c.width=i.width;c.height=i.height;var x=c.getContext('2d');x.drawImage(i,0,0);return x.getImageData(0,0,i.width,i.height).data}
Promise.all([load(A),load(B)]).then(function(p){var w=Math.min(p[0].width,p[1].width),h=Math.min(p[0].height,p[1].height);var a=pixels(p[0]),b=pixels(p[1]),bands=[],all=0;
var bh=Math.ceil(h/${BANDS});for(var k=0;k<${BANDS};k++){var n=0,d=0;for(var y=k*bh;y<Math.min(h,(k+1)*bh);y++)for(var x=0;x<w;x+=2){var ia=(y*p[0].width+x)*4,ib=(y*p[1].width+x)*4;n++;if(Math.abs(a[ia]-b[ib])+Math.abs(a[ia+1]-b[ib+1])+Math.abs(a[ia+2]-b[ib+2])>60)d++}bands.push(n?d/n:0);all+=d}
var total=0;for(var q=0;q<bands.length;q++)total+=bands[q];document.title=JSON.stringify({diff:total/bands.length,bands:bands})}).catch(function(){document.title='FAILED'})
</script>`

function compareFiles(chromePath, pngA, pngB, temp, name) {
  const data = (file) => 'data:image/png;base64,' + readFileSync(file).toString('base64')
  const page = join(temp, name + '.html')
  writeFileSync(page, COMPARE.replace('<script>', `<script>var A=${JSON.stringify(data(pngA))},B=${JSON.stringify(data(pngB))};`))
  return runChrome(chromePath, ['--virtual-time-budget=4000', '--dump-dom', pathToFileURL(page).href], { collect: true }).then(({ out }) => {
    const title = /<title>([^<]*)<\/title>/i.exec(out)?.[1]
    try { return title && title !== 'FAILED' ? JSON.parse(title.replaceAll('&quot;', '"')) : null } catch { return null }
  })
}

const where = (index) => `${Math.round(index / BANDS * 100)}–${Math.round((index + 1) / BANDS * 100)}% down the page`

// pairs: [{ candidate, route, originalFile, adoptedHtml }]. Answers { candidate, route, diff, worst, hint } per pair (null when it could not be measured).
export async function compareAdoption({ chromePath, pairs }) {
  if (!chromePath) return pairs.map(({ candidate, route }) => ({ candidate, route, measured: false }))
  const temp = mkdtempSync(join(tmpdir(), 'sb-compare-'))
  try {
    return await Promise.all(pairs.map(async ({ candidate, route, originalFile, adoptedHtml }, at) => {
      const adoptedFile = join(temp, `adopted-${at}.html`), pngA = join(temp, `original-${at}.png`), pngB = join(temp, `adopted-${at}.png`)
      writeFileSync(adoptedFile, adoptedHtml)
      await Promise.all([shoot(chromePath, pathToFileURL(originalFile).href, pngA), shoot(chromePath, pathToFileURL(adoptedFile).href, pngB)])
      const result = await compareFiles(chromePath, pngA, pngB, temp, 'compare-' + at).catch(() => null)
      if (!result) return { candidate, route, measured: false }
      const worst = result.bands.map((diff, index) => ({ diff, index })).sort((a, b) => b.diff - a.diff)[0]
      const differs = result.diff > 0.12 || worst.diff > 0.35
      return { candidate, route, measured: true, diff: Math.round(result.diff * 100) / 100,
        ...(differs ? { worst: where(worst.index), hint: 'The page Sitebrew shows differs from the one you wrote, most ' + where(worst.index) +
          '. A font, a drawing, a part a script built or a section may be missing: compare the two and fix the files or the report items in adoptionReport.' } : {}) }
    }))
  } finally {
    try { rmSync(temp, { recursive: true, force: true }) } catch { /* temp only */ }
  }
}
