import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { designRuntime } from '../src/design/runtime.mjs'
import { runPreflight } from '../src/core/preflight.mjs'

// A connected contact form on a real page, against a local endpoint that fails or succeeds. (The 15 s limit for a server that never
// answers cannot be run here: Chrome's virtual time stands still while a request is open. It was checked in real time.)
const chrome = process.env.SITEBREW_TEST_CHROME ?? runPreflight().data.browser.path
const skip = !chrome || (process.platform === 'linux' && process.getuid() === 0 && !process.env.SITEBREW_TEST_CHROME)

async function visit(mode, { mailto = 'hello@shop.test', accessKey } = {}) {
  const hits = []
  const seen = []
  const server = createServer((request, response) => {
    response.setHeader('access-control-allow-origin', '*')
    response.setHeader('access-control-allow-headers', 'content-type')
    if (request.method === 'OPTIONS') return response.writeHead(204).end()
    hits.push(request.method)
    let raw = ''
    request.on('data', (chunk) => { raw += chunk })
    request.on('end', () => seen.push({ accept: request.headers.accept, body: raw }))
    request.on('end', () => response.writeHead(mode === 'ok' ? 200 : 500).end('{}'))
    request.resume()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const dir = mkdtempSync(join(tmpdir(), 'sb-form-'))
  try {
    const script = designRuntime({ endpoint: 'http://127.0.0.1:' + server.address().port + '/', mailto, accessKey, locale: 'en', brandName: 'Shop', timeoutMs: 600 })
    const probe = 'addEventListener("load",function(){var f=document.querySelector("form"),m=f.querySelector("textarea");m.value="Two loaves on Friday";' +
      'var go=function(){f.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))};go();go();' +
      'setTimeout(function(){document.title="R"+JSON.stringify({status:f.querySelector("[data-sb-form-status]").textContent,message:m.value,disabled:f.querySelector("button").disabled,' +
      'fallback:!!f.querySelector("[data-sb-form-fallback]"),sending:f.hasAttribute("data-sb-sending")})},1500)})'
    const html = '<!doctype html><html lang="en"><body><form data-sb-form="contact"><textarea name="message"></textarea><button type="submit">Send</button><p data-sb-form-status></p></form>' +
      '<script>' + script + '</script><script>' + probe + '</script></body></html>'
    const file = join(dir, 'page.html')
    writeFileSync(file, html)
    // Asynchronous on purpose: the endpoint lives in this process and has to answer while the page waits.
    const stdout = await new Promise((resolve) => {
      const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--user-data-dir=' + join(dir, 'u'), '--virtual-time-budget=4000', '--dump-dom', pathToFileURL(file).href], { stdio: ['ignore', 'pipe', 'ignore'] })
      let text = ''
      const timer = setTimeout(() => child.kill('SIGKILL'), 30000)
      child.stdout.setEncoding('utf8').on('data', (chunk) => { text += chunk })
      child.on('close', () => { clearTimeout(timer); resolve(text) })
    })
    const shown = JSON.parse(/<title>R(\{.*?\})<\/title>/.exec(stdout)?.[1] ?? 'null')
    return { shown, hits, seen }
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  }
}

test('connected form: success clears the form, a failure keeps the words and offers a copy, a double press sends once', { skip: skip && 'No runnable headless browser' }, async () => {
  const ok = await visit('ok')
  assert.deepEqual(ok.hits, ['POST'], 'pressing twice sent once ')
  assert.equal(ok.shown.status, 'Your message was sent.')
  assert.equal(ok.shown.message, '', 'a sent message is cleared so it is not sent again')
  assert.equal(ok.shown.disabled, false)

  const keyed = await visit('ok', { accessKey: 'public-key-123' })
  assert.equal(JSON.parse(keyed.seen[0].body).access_key, 'public-key-123', 'Web3Forms gets its access key')
  assert.equal(keyed.seen[0].accept, 'application/json')
  assert.equal(JSON.parse(ok.seen[0].body).access_key, undefined, 'and only Web3Forms')

  const failed = await visit('fail')
  assert.match(failed.shown.status, /Could not send.*still here/)
  assert.equal(failed.shown.message, 'Two loaves on Friday', 'the visitor keeps what they wrote')
  assert.equal(failed.shown.fallback, true, 'with the address and the text to copy')
  assert.equal(failed.shown.disabled, false, 'and can press again')

  const noAddress = await visit('fail', { mailto: null })
  assert.equal(noAddress.shown.fallback, false, 'no invented address when the owner gave none')
})
