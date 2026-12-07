// 정적 서버(모듈 T) — 정적 내보내기 사이트의 out 폴더를 127.0.0.1 의 빈 포트로 서빙한다. next start 는 output: "export" 를 서빙하지 못한다.
//   startStaticServer(root, { host, port }) → { port, pid, stop } — serveSite 가 next start 와 같은 모양으로 쓴다.
//   · 이 프로세스(터널 데몬) 안에서 돈다: pid 는 process.pid, stop 은 서버를 닫는다.
//   · 길 찾기: 경로 → 그 파일 · 경로.html · 경로/index.html. 없으면 404.html 내용으로 404.
//   · GET·HEAD 만 받고, 폴더 밖으로 나가는 경로(.. · 인코딩된 ..)와 링크·junction 은 파일을 열기 전에 막는다.
//   · 검사한 경로를 다시 열지 않는다: no-follow 로 연 fd 의 inode·실제 경로·고정한 루트를 다시 확인한 뒤 그 fd 만 스트림으로 보낸다.
import { constants, lstatSync, realpathSync } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, extname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path'
import { assertNoLinkInPath, isNetworkOrDevicePath, realInside } from '../lib/safe-path.mjs'

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
}
const FALLBACK_TYPE = 'application/octet-stream'
const FORBIDDEN = 'forbidden'
const READ_NOFOLLOW = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)

const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino
const lexicalContained = (root, file) => {
  const rel = relative(root, file)
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

/** 파일 후보가 링크 없는 일반 파일이고 실제 루트 안인가 → 파일 | null | forbidden. */
function inspectFile(root, file) {
  try {
    assertNoLinkInPath(file, { stopAt: root })
    const st = lstatSync(file)
    if (st.isSymbolicLink()) return FORBIDDEN
    if (!st.isFile()) return null
    return realInside(root, file) ? file : FORBIDDEN
  } catch (e) {
    if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return null
    return FORBIDDEN
  }
}

/** 시작 때 확인한 정적 루트의 실제 경로와 inode 를 고정한다. */
function pinRoot(root) {
  if (isNetworkOrDevicePath(root)) throw new Error('static root is not a local path')
  const path = resolve(root)
  const st = lstatSync(path, { bigint: true })
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('static root is not a plain folder')
  return { path, real: realpathSync.native(path), dev: st.dev, ino: st.ino }
}

/** 서버가 켜진 뒤 루트 경로가 링크나 다른 폴더로 바뀌지 않았는지 확인한다. */
async function rootIsPinned(root) {
  try {
    const [st, current] = await Promise.all([lstat(root.path, { bigint: true }), realpath(root.path)])
    return st.isDirectory() && !st.isSymbolicLink() && sameFile(root, st) && current === root.real
  } catch { return false }
}

async function pathIsPlain(root, path) {
  if (!lexicalContained(root.path, path)) return false
  const ancestors = []
  for (let dir = path; relative(root.path, dir) !== ''; dir = dirname(dir)) {
    ancestors.push(lstat(dir))
  }
  return (await Promise.all(ancestors)).every((stat) => !stat.isSymbolicLink())
}

/** 후보를 열고 열린 inode 자체가 링크 없는 고정 루트 안의 같은 파일인지 다시 확인한다. */
async function openFile(root, file) {
  if (!lexicalContained(root.path, file)) return FORBIDDEN
  let handle
  try {
    const before = await lstat(file, { bigint: true })
    if (before.isSymbolicLink()) return FORBIDDEN
    if (!before.isFile()) return null
    const [plain, resolved] = await Promise.all([pathIsPlain(root, dirname(file)), realpath(file)])
    if (!plain || !lexicalContained(root.real, resolved)) return FORBIDDEN

    // O_NOFOLLOW 는 마지막 요소 교체를 커널에서 막는다. 없는 플랫폼도 아래 inode·realpath 재검사로 fail closed 한다.
    handle = await open(file, READ_NOFOLLOW)
    const opened = await handle.stat({ bigint: true })
    if (!opened.isFile() || !sameFile(before, opened)) throw new Error('static file changed before open')

    // 중간 폴더나 루트를 open 직전에 바꾼 경우까지 잡고, 그 뒤에는 pathname 이 아니라 이 fd 를 보낸다.
    const [pinned, parents, current, after] = await Promise.all([
      rootIsPinned(root), pathIsPlain(root, dirname(file)), realpath(file), lstat(file, { bigint: true }),
    ])
    if (!pinned) throw new Error('static root changed before open')
    if (!parents || !lexicalContained(root.real, current)) throw new Error('static file resolves outside root')
    if (!after.isFile() || !sameFile(opened, after)) throw new Error('static file changed during open')
    return { file, handle }
  } catch (e) {
    if (handle) await handle.close()
    if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return null
    return FORBIDDEN
  }
}

/** URL 경로의 파일 후보 셋. 글자로 루트 밖이면 forbidden. */
function candidates(root, urlPath) {
  let decoded
  try { decoded = decodeURIComponent(urlPath) } catch { return FORBIDDEN }
  if (decoded.includes('\0')) return FORBIDDEN
  const target = normalize(join(root, decoded))
  if (!lexicalContained(root, target)) return FORBIDDEN
  const bare = relative(root, target) === '' ? root : target.replace(/[\\/]+$/, '')
  // 루트 요청의 `${bare}.html` 은 root 의 형제 경로가 되므로 후보에 넣지 않는다.
  if (bare === root) return [join(bare, 'index.html')]
  return [bare, `${bare}.html`, join(bare, 'index.html')]
}

/** URL 경로 → root 안의 링크 없는 실제 파일(없으면 null). 폴더 밖이거나 링크가 끼면 'forbidden'. */
export function resolveFile(root, urlPath) {
  const paths = candidates(root, urlPath)
  if (paths === FORBIDDEN) return FORBIDDEN
  for (const file of paths) {
    const found = inspectFile(root, file)
    if (found) return found
  }
  return null
}

/** URL 후보를 안전하게 열어 fd 로 고정한다. */
async function openRequestFile(root, urlPath) {
  if (!await rootIsPinned(root)) return FORBIDDEN
  const paths = candidates(root.path, urlPath)
  if (paths === FORBIDDEN) return FORBIDDEN
  for (const file of paths) {
    const found = await openFile(root, file)
    if (found) return found
  }
  return null
}

async function send(res, status, opened, head) {
  const { file, handle } = opened
  if (res.destroyed) return handle.close()
  res.writeHead(status, { 'content-type': TYPES[extname(file).toLowerCase()] ?? FALLBACK_TYPE, 'x-content-type-options': 'nosniff' })
  if (head) { await handle.close(); return res.end() }
  // 확인한 FileHandle로만 스트리밍한다. 응답이 일찍 닫혀도 이 핸들을 닫는다.
  const stream = handle.createReadStream()
  res.once('close', () => stream.destroy())
  stream.on('error', () => res.destroy()).pipe(res)
}

/** root 폴더를 서빙하는 서버를 켠다. */
export function startStaticServer(root, { host = '127.0.0.1', port = 0 } = {}) {
  let pinned
  // 루트 자체가 링크·junction 이거나 일반 폴더가 아니면 열지 않고, 이후 요청에도 이 inode 를 요구한다.
  try { pinned = pinRoot(root) } catch (e) { return Promise.reject(Object.assign(new Error(`static root is not a plain folder: ${e.message}`), { reason: 'unsafeExportDir' })) }
  const base = pinned.path
  const respond = async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' })
      return res.end()
    }
    const head = req.method === 'HEAD'
    const found = await openRequestFile(pinned, new URL(req.url, 'http://x').pathname)
    if (found && found !== FORBIDDEN) return send(res, 200, found, head)
    const notFound = join(base, '404.html')
    const missing = found === FORBIDDEN ? null : await openFile(pinned, notFound)
    if (missing && missing !== FORBIDDEN) return send(res, 404, missing, head)
    res.writeHead(found === FORBIDDEN ? 403 : 404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end(head ? undefined : 'Not found')
  }
  const server = createServer((req, res) => {
    void respond(req, res).catch(() => res.destroy())
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      resolve({
        port: server.address().port,
        pid: process.pid,
        stop: () => new Promise((done) => { server.close(() => done()); server.closeAllConnections() }),
      })
    })
  })
}
