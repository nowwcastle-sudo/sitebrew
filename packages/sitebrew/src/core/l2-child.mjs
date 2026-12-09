import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

const envKeys = ['NODE_ENV', 'PATH', 'SITEBREW_L2_STAGE', 'SITEBREW_L2_CANDIDATE_HTML']
// Windows supplies OS variables even when spawn receives a replacement environment.
for (const name of Object.keys(process.env)) if (!envKeys.includes(name)) delete process.env[name]
const { SITEBREW_L2_STAGE: stage, SITEBREW_L2_CANDIDATE_HTML: index } = process.env
const pages = new Map(Object.entries(JSON.parse(readFileSync(join(stage, index), 'utf8')))
  .map(([path, file]) => [path, readFileSync(join(stage, file))]))
const host = '127.0.0.1'
const server = createServer((req, res) => {
  if (req.headers.host !== host + ':' + server.address().port || req.method !== 'GET' ||
      ['cookie', 'authorization', 'x-sitebrew-nonce'].some((name) => Object.hasOwn(req.headers, name))) {
    return res.writeHead(403).end()
  }
  const page = pages.get(req.url.split('?')[0])
  if (!page) return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox; base-uri 'none'; form-action 'none'",
    'X-Content-Type-Options': 'nosniff', 'X-Sitebrew-L2-Runtime': 'isolated-child',
    'Referrer-Policy': 'no-referrer' }).end(page)
})
server.listen(0, host, () => process.send({
  origin: 'http://' + host + ':' + server.address().port, environmentKeys: Object.keys(process.env).sort(),
}))
