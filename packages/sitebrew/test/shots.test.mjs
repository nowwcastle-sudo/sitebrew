import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { takeShots } from '../src/qa/shots.mjs'
import { withTemp } from './helpers.mjs'

const page = '<!doctype html><html><body style="margin:0"><div style="height:900px;background:#fc0">one</div><div style="height:900px;background:#0cf">two</div></body></html>'

test('a browser that cannot be driven gives a skipped result at once instead of hanging', () => withTemp(async (root) => {
  // node rejects the Chrome flags and exits, like a broken browser install would.
  const started = performance.now()
  const result = await takeShots({ chromePath: process.execPath, pages: [{ candidate: 'a', route: '/', html: page }], outDir: join(root, 'shots') })
  assert.deepEqual([result.status, result.reason, result.files], ['skipped', 'BROWSER_SHOT_FAILED', []])
  assert.ok(performance.now() - started < 15000)
}))

test('one browser takes every slice of every page, with the file names and sizes the agent reads', async (t) => {
  const { runPreflight } = await import('../src/core/preflight.mjs')
  const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
  if (!chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)) return t.skip('No runnable headless browser')
  await withTemp(async (root) => {
    const result = await takeShots({ chromePath: chrome, outDir: join(root, 'shots'),
      pages: ['a', 'b'].flatMap((candidate) => ['/', '/visit'].map((route) => ({ candidate, route, html: page }))) })
    assert.equal(result.status, 'taken')
    assert.deepEqual(result.files.map(({ path }) => path.split(/[\\/]/).pop()), [
      'a-home-desktop-1.png', 'a-home-desktop-2.png', 'a-home-phone-1.png', 'a-home-phone-2.png',
      'a-visit-desktop-1.png', 'a-visit-desktop-2.png', 'a-visit-phone-1.png', 'a-visit-phone-2.png',
      'b-home-desktop-1.png', 'b-home-desktop-2.png', 'b-home-phone-1.png', 'b-home-phone-2.png',
      'b-visit-desktop-1.png', 'b-visit-desktop-2.png', 'b-visit-phone-1.png', 'b-visit-phone-2.png'].sort())
    for (const { path, view, width } of result.files) {
      const png = readFileSync(path)
      assert.equal(png.toString('latin1', 1, 4), 'PNG')
      assert.equal(png.readUInt32BE(16), width, view)
    }
  })
})

test('contact sheet: lays out the first screen of every candidate, desktop and phone, from the pictures a draft already has', async () => {
  const { sheetHtml } = await import('../src/qa/sheet.mjs')
  const file = (candidate, view, scrolledTo, route = '/') => ({ candidate, route, view, scrolledTo, path: `/tmp/${candidate}-${view}-${scrolledTo}.png` })
  const html = sheetHtml([file('a', 'desktop', 0), file('a', 'phone', 0), file('a', 'desktop', 900), file('b', 'desktop', 0), file('b', 'desktop', 0, '/services')])
  assert.equal((html.match(/<img /g) ?? []).length, 3, 'one desktop and one phone picture of the home page, no later slices or other pages')
  assert.match(html, /<b>a<\/b>/)
  assert.match(html, /<b>b<\/b>/)
})

test('measured defects are listed per candidate from the scope of their samples, wording gates are left out, a page-wide one has no owner', async () => {
  const { measuredByCandidate } = await import('../src/qa/fix-first.mjs')
  const out = measuredByCandidate([
    { code: 'TEXT_OVERLAP', samples: [{ scope: 'b' }, { scope: 'b' }] }, { code: 'LOW_CONTRAST', samples: [{ scope: 'a' }, { scope: 'b' }] },
    { code: 'HORIZONTAL_OVERFLOW' }, { code: 'DESIGN_PROMISE_NOT_IN_BRIEF', candidateId: 'a' }, { code: 'PLACEHOLDER_TEXT' }])
  assert.deepEqual(out, { b: { TEXT_OVERLAP: 1, LOW_CONTRAST: 1 }, a: { LOW_CONTRAST: 1 }, page: { HORIZONTAL_OVERFLOW: 1 } })
})

test('pure-Node PNG codec and contactSheet composite desktop and phone shots without Chrome', async () => {
  const { createCanvas, decodePng, diffRgbaBands, encodePng, fillRect } = await import('../src/qa/png.mjs')
  const { contactSheet } = await import('../src/qa/sheet.mjs')
  await withTemp(async (root) => {
    const desk = createCanvas(1280, 900, [255, 220, 180, 255])
    fillRect(desk, 40, 40, 200, 100, [20, 30, 40, 255])
    const phone = createCanvas(375, 1000, [210, 240, 255, 255])
    const dPath = join(root, 'a-home-desktop-1.png')
    const pPath = join(root, 'a-home-phone-1.png')
    const { writeFileSync } = await import('node:fs')
    writeFileSync(dPath, encodePng(desk))
    writeFileSync(pPath, encodePng(phone))

    const files = [
      { candidate: 'a', route: '/', view: 'desktop', scrolledTo: 0, path: dPath },
      { candidate: 'a', route: '/', view: 'phone', scrolledTo: 0, path: pPath },
    ]
    const sheetPath = await contactSheet({ files, outDir: join(root, 'out') })
    assert.ok(sheetPath)
    const decoded = decodePng(readFileSync(sheetPath))
    assert.ok(decoded.width > 460 && decoded.height > 600)
    const diff = diffRgbaBands(desk, createCanvas(1280, 900, [255, 220, 180, 255]), 12)
    assert.ok(diff.bands[0] > 0 && diff.bands[11] === 0)
  })
})

test('diffRgbaBands returns 1 for 100%-different 25x25 and 1x1 PNGs (RGB vs RGBA)', async () => {
  const { crc32, deflateSync } = await import('node:zlib')
  const { createCanvas, decodePng, diffRgbaBands, encodePng } = await import('../src/qa/png.mjs')

  // Build an 8-bit RGB (colorType 2) black PNG to test cross-colorType decoding + odd-height band partitioning
  const encodeRgbPng = (width, height, [r, g, b]) => {
    const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    const chunk = (type, data) => {
      const len = Buffer.allocUnsafe(4); len.writeUInt32BE(data.length, 0)
      const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
      const crc = Buffer.allocUnsafe(4); crc.writeUInt32BE(crc32(body) >>> 0, 0)
      return Buffer.concat([len, body, crc])
    }
    const ihdr = Buffer.allocUnsafe(13)
    ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4)
    ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
    const raw = Buffer.allocUnsafe(height * (1 + width * 3))
    for (let y = 0; y < height; y++) {
      const row = y * (1 + width * 3)
      raw[row] = 0
      for (let x = 0; x < width; x++) {
        const p = row + 1 + x * 3
        raw[p] = r; raw[p + 1] = g; raw[p + 2] = b
      }
    }
    return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
  }

  for (const size of [25, 1]) {
    const blackRgb = decodePng(encodeRgbPng(size, size, [0, 0, 0]))
    const whiteRgba = decodePng(encodePng(createCanvas(size, size, [255, 255, 255, 255])))
    const res = diffRgbaBands(blackRgb, whiteRgba, 12)
    assert.equal(res.diff, 1, `${size}x${size} 100%-different PNGs must have diff === 1`)
    assert.ok(res.bands.every((band) => band === 1))
  }
})

test('compareAdoption static sanitizer strips scripts, unquoted/slash handlers, embeds, and external links while injecting strict CSP', async () => {
  const { sanitizeOriginalHtml } = await import('../src/qa/compare-shots.mjs')
  const dirty = '<!doctype html><html><head><base href="https://evil.test/"><link rel="stylesheet" href="https://evil.test/s.css"></head>' +
    '<body onload=alert(1)><script>evil()</script><iframe src="https://evil.test/f"></iframe><img/onerror=alert(2) src="https://evil.test/p.png"><img src="data:image/png;base64,AA=="></body></html>'
  const clean = sanitizeOriginalHtml(dirty)
  assert.match(clean, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none';/)
  assert.doesNotMatch(clean, /<script|<iframe|<base|onload=|onerror=|evil\.test/i)
  assert.match(clean, /data:image\/png;base64,AA==/)
})
