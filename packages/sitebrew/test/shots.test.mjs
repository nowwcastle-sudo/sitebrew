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
