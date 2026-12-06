// 정적 서버(모듈 T) — 정적 내보내기 사이트의 out 폴더를 127.0.0.1 의 빈 포트로 서빙한다. next start 는 output: "export" 를 서빙하지 못한다.
//   startStaticServer(root, { host, port }) → { port, pid, stop } — serveSite 가 next start 와 같은 모양으로 쓴다.
//   · 이 프로세스(터널 데몬) 안에서 돈다: pid 는 process.pid, stop 은 서버를 닫는다.
//   · 길 찾기: 경로 → 그 파일 · 경로.html · 경로/index.html. 없으면 404.html 내용으로 404.
//   · GET·HEAD 만 받고, 폴더 밖으로 나가는 경로(.. · 인코딩된 ..)와 링크·junction 은 파일을 열기 전에 막는다.
//   · 검사한 경로를 다시 열지 않는다: no-follow 로 연 fd 의 inode·실제 경로·고정한 루트를 다시 확인한 뒤 그 fd 만 스트림으로 보낸다.
import { closeSync, constants, createReadStream, fstatSync, lstatSync, openSync, realpathSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import { assertNoLinkInPath, realInside } from '../lib/safe-path.mjs'

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
}
const FALLBACK_TYPE = 'application/octet-stream'
const FORBIDDEN = 'forbidden'
const READ_NOFOLLOW = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)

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
  assertNoLinkInPath(root)
  const st = lstatSync(root, { bigint: true })
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('static root is not a plain folder')
  return { path: root, real: realpathSync.native(root), dev: st.dev, ino: st.ino }
}

/** 서버가 켜진 뒤 루트 경로가 링크나 다른 폴더로 바뀌지 않았는지 확인한다. */
function rootIsPinned(root) {
  try {
    assertNoLinkInPath(root.path)
    const st = lstatSync(root.path, { bigint: true })
    return st.isDirectory() && !st.isSymbolicLink() && sameFile(root, st) && realpathSync.native(root.path) === root.real
  } catch { return false }
}

/** 후보를 열고 열린 inode 자체가 링크 없는 고정 루트 안의 같은 파일인지 다시 확인한다 → { file, fd } | null | forbidden. */
function openFile(root, file) {
  if (!lexicalContained(root.path, file) || !rootIsPinned(root)) return FORBIDDEN
  let fd
  try {
    assertNoLinkInPath(file, { stopAt: root.path })
    const before = lstatSync(file, { bigint: true })
    if (before.isSymbolicLink()) return FORBIDDEN
    if (!before.isFile()) return null
    if (!realInside(root.real, file)) return FORBIDDEN

    // O_NOFOLLOW 는 마지막 요소 교체를 커널에서 막는다. 없는 플랫폼도 아래 inode·realpath 재검사로 fail closed 한다.
    fd = openSync(file, READ_NOFOLLOW)
    const opened = fstatSync(fd, { bigint: true })
    if (!opened.isFile() || !sameFile(before, opened)) throw new Error('static file changed before open')

    // 중간 폴더나 루트를 open 직전에 바꾼 경우까지 잡고, 그 뒤에는 pathname 이 아니라 이 fd 를 보낸다.
    if (!rootIsPinned(root)) throw new Error('static root changed before open')
    assertNoLinkInPath(file, { stopAt: root.path })
    if (!realInside(root.real, file)) throw new Error('static file resolves outside root')
    const after = statSync(file, { bigint: true })
    if (!sameFile(opened, after)) throw new Error('static file changed during open')
    return { file, fd }
  } catch (e) {
    if (fd !== undefined) closeSync(fd)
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
  if (target !== root && !target.startsWith(root + sep)) return FORBIDDEN
  const bare = target.replace(/[\\/]+$/, '')
  // 루트 요청의 `${bare}.html` 은 root 의 형제 경로가 되므로 후보에 넣지 않는다.
  return [target, ...(bare === root ? [] : [`${bare}.html`]), join(bare, 'index.html')]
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
function openRequestFile(root, urlPath) {
  const paths = candidates(root.path, urlPath)
  if (paths === FORBIDDEN) return FORBIDDEN
  for (const file of paths) {
    const found = openFile(root, file)
    if (found) return found
  }
  return null
}

function send(res, status, opened, head) {
  const { file, fd } = opened
  res.writeHead(status, { 'content-type': TYPES[extname(file).toLowerCase()] ?? FALLBACK_TYPE, 'x-content-type-options': 'nosniff' })
  if (head) { closeSync(fd); return res.end() }
  // fd 를 주면 createReadStream 은 pathname 을 다시 열지 않는다. 검사 뒤 링크로 바뀌어도 다른 파일을 읽을 수 없다.
  createReadStream(file, { fd, autoClose: true }).on('error', () => res.destroy()).pipe(res)
}

/** root 폴더를 서빙하는 서버를 켠다. */
export function startStaticServer(root, { host = '127.0.0.1', port = 0 } = {}) {
  const base = normalize(root).replace(/[\\/]+$/, '')
  let pinned
  // 루트 자체가 링크·junction 이거나 일반 폴더가 아니면 열지 않고, 이후 요청에도 이 inode 를 요구한다.
  try { pinned = pinRoot(base) } catch (e) { return Promise.reject(Object.assign(new Error(`static root is not a plain folder: ${e.message}`), { reason: 'unsafeExportDir' })) }
  const server = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' })
      return res.end()
    }
    const head = req.method === 'HEAD'
    const found = openRequestFile(pinned, new URL(req.url, 'http://x').pathname)
    if (found && found !== FORBIDDEN) return send(res, 200, found, head)
    const notFound = join(base, '404.html')
    const missing = found === FORBIDDEN ? null : openFile(pinned, notFound)
    if (missing && missing !== FORBIDDEN) return send(res, 404, missing, head)
    res.writeHead(found === FORBIDDEN ? 403 : 404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end(head ? undefined : 'Not found')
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
