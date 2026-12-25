import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { errorWithCode } from '../core/project.mjs'
import { readLocalInputFile } from '../core/safe-path.mjs'
import { buildNext, executable } from './runner.mjs'

const host = '127.0.0.1'
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.xml': 'application/xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.woff2': 'font/woff2', '.gif': 'image/gif', '.ico': 'image/x-icon',
}

async function staticOrigin(root) {
  const server = createServer((req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405).end()
      return
    }
    try {
      const path = decodeURIComponent(req.url.split('?')[0]).replace(/^\/|\/$/g, '')
      const candidates = path ? [path, path + '.html', path + '/index.html'] : ['index.html']
      for (const file of candidates) {
        try {
          const bytes = readLocalInputFile(file, { root })
          res.writeHead(200, { 'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream',
            'X-Content-Type-Options': 'nosniff' }).end(req.method === 'HEAD' ? undefined : bytes)
          return
        } catch {
          // Try the next static export route shape.
        }
      }
    } catch {
      // Invalid path encoding receives the same response as an absent file.
    }
    res.writeHead(404).end()
  })
  const close = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections() })
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, host, resolve)
    })
    return { url: 'http://' + host + ':' + server.address().port, close }
  } catch (error) {
    await close()
    throw error
  }
}

async function service(file, args, { cwd, env }, findUrl) {
  const child = execFile(file, args, { cwd, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, () => {})
  child.stdin.end()
  const closed = new Promise((resolve) => child.once('close', resolve))
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    await closed
  }
  let timer
  try {
    const url = await Promise.race([closed.then(() => { throw new Error('service stopped') }),
      new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('service startup timed out')), 30000)
        let tail = ''
        const read = (chunk) => {
          tail = (tail + chunk).slice(-8192)
          const url = findUrl(tail)
          if (url) {
            child.stdout.off('data', read)
            child.stderr.off('data', read)
            resolve(url)
          }
        }
        child.stdout.on('data', read)
        child.stderr.on('data', read)
      })])
    return { url, close, closed }
  } catch {
    await close()
    throw errorWithCode('INSTANT_SHARE_START_FAILED', 'Could not start the preview service. Check that cloudflared is installed and that this computer can reach the internet, then prepare a fresh approval.')
  } finally {
    clearTimeout(timer)
  }
}

export const instant = {
  async deploy(options) {
    const { cwd, env, outputMode, dryRun, keepOpen, startTunnel } = options
    if (dryRun) return { status: 'temporary' }
    if (!keepOpen) throw errorWithCode('INSTANT_SHARE_SESSION_REQUIRED', 'Open a Sitebrew CLI or MCP session for temporary sharing.')
    const cloudflared = startTunnel ? undefined : executable('cloudflared', [], env)[0]
    const buildEnv = await buildNext(options)
    let origin, tunnel
    let handedOff = false
    try {
      origin = outputMode === 'static' ? await staticOrigin(join(cwd, 'out')) :
        await service(process.execPath, [join(cwd, 'node_modules', 'next', 'dist', 'bin', 'next'),
          'start', '--hostname', host, '--port', '0'], { cwd, env: buildEnv },
        (text) => text.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0])
      tunnel = startTunnel ? await startTunnel(origin.url) : await service(cloudflared, ['tunnel', '--url', origin.url, '--no-autoupdate'],
        { cwd, env: buildEnv }, (text) => text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i)?.[0])
      keepOpen(async () => {
        try {
          await tunnel.close()
        } finally {
          await origin.close()
        }
      }, tunnel.closed)
      handedOff = true
      return { status: 'temporary', url: tunnel.url, lifetime: 'Until this Sitebrew session or the tunnel closes.' }
    } finally {
      if (!handedOff) {
        try {
          await tunnel?.close()
        } finally {
          await origin?.close()
        }
      }
    }
  },
}
