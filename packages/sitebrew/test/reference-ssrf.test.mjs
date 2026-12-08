import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { extractReferenceFromImage, extractReferenceFromUrl, isBlockedIp } from '../src/core/reference.mjs'
import { withTemp } from './helpers.mjs'

const publicAddress = { address: '8.8.8.8', family: 4 }
const requestFor = (responses, inspect = () => {}) => (options, callback) => {
  inspect(options)
  const req = new EventEmitter()
  let response
  req.destroy = () => response?.destroy()
  req.end = () => queueMicrotask(() => {
    response = new PassThrough()
    const { statusCode = 200, headers = {}, chunks = [] } = responses.shift()
    Object.assign(response, { statusCode, headers })
    callback(response)
    for (const chunk of chunks) response.write(chunk)
    response.end()
  })
  return req
}

test('address policy rejects non-global ranges, zones, malformed and mapped private addresses', () => {
  for (const address of ['0.1.2.3', '10.2.4.5', '100.127.2.1', '127.0.0.1', '169.254.2.9',
    '172.31.1.1', '192.0.0.2', '192.0.2.23', '192.168.0.1', '198.19.1.1', '198.51.100.8',
    '203.0.113.9', '224.0.0.1', '255.255.255.255', '::', '::1', 'fe80::1%eth0', 'fc00::8', 'fd01::3',
    'ff02::1', '2001:db8::1', '3fff::f', '::ffff:127.0.0.1', '::ffff:7f00:0001',
    '::ffff:a00:10', '300.2.3.4', 'bad', '127.0.0.1%0']) assert.equal(isBlockedIp(address), true, address)
  for (const address of ['8.8.8.8', '100.128.0.1', '2606:4700::1111', '2001:4860::8888', '::ffff:8.8.8.8']) {
    assert.equal(isBlockedIp(address), false, address)
  }
})

test('each redirect re-resolves and pins the checked IP while preserving Host and TLS SNI', async () => {
  const addresses = [publicAddress, { address: '2606:4700::1111', family: 6 }]
  const seen = []
  const dns = async (host, options) => {
    assert.deepEqual(options, { all: true, verbatim: true })
    seen.push(host)
    return [addresses[seen.length - 1]]
  }
  const request = requestFor([
    { statusCode: 302, headers: { location: 'https://layout.test:9443/guide' } },
    { chunks: ['<title>Studio Guide</title><meta content="#17334a" name="theme-color">',
      '<style>body { background:#123; color:oklch(0.9 0.02 200); font-family: "Studio Sans"; border-radius: 8px }</style>'] },
  ], (options) => {
    const host = seen.at(-1)
    assert.equal(options.hostname, host)
    assert.equal(options.servername, host)
    assert.equal(options.headers.Host, seen.length === 1 ? host : host + ':9443')
    options.lookup('irrelevant.test', { all: true }, (error, pinned) => assert.deepEqual([error, pinned], [null, [addresses[seen.length - 1]]]))
    options.lookup(host, {}, (error, ip, family) => assert.deepEqual([error, ip, family],
      [null, addresses[seen.length - 1].address, addresses[seen.length - 1].family]))
  })
  const result = await extractReferenceFromUrl('https://start.test/', { lookup: dns, request })
  assert.deepEqual(seen, ['start.test', 'layout.test'])
  assert.equal(result.url, 'https://layout.test:9443/guide')
  assert.equal(result.mode, 'dark')
  assert.equal(result.radiusHint, 'md')
  assert.deepEqual(result.colors, ['#17334a', '#123', 'oklch(0.9 0.02 200)'])
  assert.deepEqual(result.fonts, ['Studio Sans'])
  assert.deepEqual(result.keywords, ['studio', 'guide'])
})

test('unsafe results fail before request and byte, redirect and wall-clock limits are enforced', async () => {
  const lookup = async () => [publicAddress]
  const noRequest = () => assert.fail('An unsafe address reached the request layer.')
  for (const mixed of [[], [publicAddress, { address: '169.254.1.1', family: 4 }]]) {
    await assert.rejects(extractReferenceFromUrl('https://design.test/', { lookup: async () => mixed, request: noRequest }),
      { code: 'SSRF_BLOCKED' })
  }
  for (const target of ['https://reader:pass@design.test', 'http://127.1/', 'http://[::ffff:7f00:1]']) {
    await assert.rejects(extractReferenceFromUrl(target, { lookup, request: noRequest }), { code: 'SSRF_BLOCKED' })
  }
  await assert.rejects(extractReferenceFromUrl('file:///data', { lookup, request: noRequest }), { code: 'INVALID_INPUT' })
  await assert.rejects(extractReferenceFromUrl('https://design.test', { lookup,
    request: requestFor([{ statusCode: 301, headers: { location: 'http://127.0.0.1/' } }]) }), { code: 'SSRF_BLOCKED' })
  await assert.rejects(extractReferenceFromUrl('https://design.test', { lookup, maxRedirects: 0,
    request: requestFor([{ statusCode: 302, headers: { location: '/more' } }]) }), { code: 'TOO_MANY_REDIRECTS' })
  await assert.rejects(extractReferenceFromUrl('https://design.test', { lookup, maxBytes: 3,
    request: requestFor([{ chunks: ['ab', 'cd'] }]) }), { code: 'REFERENCE_TOO_LARGE' })
  let destroyed = false
  await assert.rejects(extractReferenceFromUrl('https://design.test', { lookup, timeoutMs: 30, request: () => {
    const req = new EventEmitter()
    req.end = () => {}
    req.destroy = () => { destroyed = true }
    return req
  } }), { code: 'REFERENCE_TIMEOUT' })
  assert.equal(destroyed, true)
})

test('local reference reads verify signatures and enforce the registered root', () => withTemp((root) => {
  writeFileSync(join(root, 'motif.svg'), '<svg viewBox="0 0 600 400"><rect fill="#123456"/></svg>')
  const svg = extractReferenceFromImage({ imagePath: 'motif.svg', root })
  assert.deepEqual([svg.format, svg.width, svg.height, svg.aspectRatio, svg.colors], ['svg', 600, 400, 1.5, ['#123456']])
  writeFileSync(join(root, 'photo.png'), Buffer.from('89504e470d0a1a0a0000000d494844520000004000000020', 'hex'))
  const png = extractReferenceFromImage({ imagePath: 'photo.png', root })
  assert.deepEqual([png.format, png.width, png.height], ['png', 64, 32])
  assert.throws(() => extractReferenceFromImage({ imagePath: '../photo.png', root }), { code: 'UNSAFE_PATH' })
  writeFileSync(join(root, 'invalid.jpg'), 'plain text')
  assert.throws(() => extractReferenceFromImage({ imagePath: 'invalid.jpg', root }), { code: 'INVALID_INPUT' })
}))
