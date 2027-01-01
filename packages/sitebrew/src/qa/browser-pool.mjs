import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE_CDP_FLAGS = [
  '--headless=new',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--mute-audio',
  '--hide-scrollbars',
  '--disable-extensions',
  '--disable-sync',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-breakpad',
  '--disable-crash-reporter',
  '--disable-background-networking',
]
const cdpFlagsFor = (offline) => [
  ...BASE_CDP_FLAGS,
  offline
    ? '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'
    : '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE fonts.googleapis.com, EXCLUDE fonts.gstatic.com, EXCLUDE cdn.jsdelivr.net',
]

const SAFE_ENV_KEYS = ['SystemRoot', 'WINDIR', 'TMP', 'TEMP', 'TMPDIR', 'HOME', 'LANG', 'PATH', 'DISPLAY']
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const activePools = new Set()
const activeChildren = new Set()
process.on('exit', () => {
  for (const child of activeChildren) {
    try { stopTree(child, false) } catch {}
  }
  activeChildren.clear()
})

export async function closeAllBrowserPools() {
  const pools = [...activePools]
  activePools.clear()
  await Promise.allSettled(pools.map((pool) => pool.close()))
}

export function stopTree(child, exited) {
  if (!child?.pid) return
  if (process.platform === 'win32') {
    if (!exited) {
      spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, timeout: 5000, stdio: 'ignore' })
    }
  } else {
    try { process.kill(-child.pid, 'SIGKILL') } catch (error) { if (!['ESRCH', 'EPERM'].includes(error.code)) throw error }
  }
  if (!exited) child.kill('SIGKILL')
}

export async function acquireBrowserSession(chromePath, { timeoutMs = 15000, signal, env: inputEnv } = {}) {
  if (!chromePath) throw new Error('NO_BROWSER')
  const offline = (inputEnv ?? process.env)?.SITEBREW_OFFLINE === '1'
  const env = Object.fromEntries(SAFE_ENV_KEYS.filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]))
  const profile = await mkdtemp(join(tmpdir(), 'sitebrew-cdp-'))
  const child = spawn(chromePath, [...cdpFlagsFor(offline), '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
    { env, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] })
  activeChildren.add(child)
  let exited = false
  const closed = new Promise((resolve) => {
    child.once('error', () => { exited = true; activeChildren.delete(child); resolve() })
    child.once('exit', () => { exited = true; activeChildren.delete(child) })
    child.once('close', () => { exited = true; activeChildren.delete(child); resolve() })
  })
  let socket
  let closedDone = false
  const close = async () => {
    if (closedDone) return
    closedDone = true
    listeners.clear()
    for (const entry of waiting.values()) entry.reject(new Error('DevTools closed'))
    waiting.clear()
    try { socket?.close() } catch {   }
    activeChildren.delete(child)
    stopTree(child, false)
    await Promise.race([closed, sleep(2000)])
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
  let next = 0
  const waiting = new Map()
  const listeners = new Set()
  const send = (method, params = {}, sessionId, commandTimeoutMs = 20000) => new Promise((resolve, reject) => {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      reject(new Error('DevTools not connected'))
      return
    }
    const id = ++next
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(method + ' timed out')) }, commandTimeoutMs)
    waiting.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value) },
      reject: (error) => { clearTimeout(timer); reject(error) },
    })
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
  })
  try {
    let endpoint
    for (let waited = 0; waited < timeoutMs && !endpoint && !exited && !signal?.aborted; waited += 50) {
      const text = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')
      const [port, path] = text.split('\n')
      if (/^\d+$/.test(port) && path?.startsWith('/devtools/')) endpoint = `ws://127.0.0.1:${port}${path}`
      else await sleep(50)
    }
    if (signal?.aborted) throw new Error('Browser launch aborted')
    if (!endpoint || typeof WebSocket !== 'function') throw new Error('no DevTools endpoint')
    socket = new WebSocket(endpoint)
    await new Promise((resolve, reject) => {
      socket.onopen = resolve
      socket.onerror = () => reject(new Error('DevTools connection failed'))
    })
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(String(data))
      if (message.id !== undefined) {
        const entry = waiting.get(message.id)
        waiting.delete(message.id)
        if (entry) message.error ? entry.reject(new Error(message.error.message)) : entry.resolve(message.result ?? {})
      } else {
        for (const listener of [...listeners]) {
          try { listener(message) } catch {   }
        }
      }
    }
    socket.onerror = () => {
      for (const entry of waiting.values()) entry.reject(new Error('DevTools error'))
      waiting.clear()
    }
    socket.onclose = () => {
      for (const entry of waiting.values()) entry.reject(new Error('DevTools closed'))
      waiting.clear()
    }
    return { send, listeners, close, profile }
  } catch (error) {
    await close()
    throw error
  }
}

export function createBrowserPool(chromePath, { launchTimeoutMs = 15000, env } = {}) {
  let sessionPromise = null
  let closed = false
  let launches = 0
  let tabs = 0
  let profile = null
  const launchAbort = new AbortController()
  const ensureSession = async () => {
    if (closed) throw new Error('Browser pool closed')
    if (!sessionPromise) {
      launches += 1
      sessionPromise = acquireBrowserSession(chromePath, { timeoutMs: launchTimeoutMs, signal: launchAbort.signal, env }).then((session) => {
        profile = session.profile
        return session
      }).catch((error) => {
        sessionPromise = null
        throw error
      })
    }
    return sessionPromise
  }
  const withTab = async ({ width, height, deviceScaleFactor = 1, mobile = false, timeoutMs = 20000 } = {}, fn) => {
    const session = await ensureSession()
    if (closed) throw new Error('Browser pool closed')
    const { targetId } = await session.send('Target.createTarget', { url: 'about:blank' }, undefined, timeoutMs)
    tabs += 1
    const ownedListeners = new Set()
    const tabCleanups = new Set()
    const listeners = {
      add(fn) { ownedListeners.add(fn); session.listeners.add(fn); return listeners },
      delete(fn) { ownedListeners.delete(fn); return session.listeners.delete(fn) },
      has(fn) { return session.listeners.has(fn) },
    }
    try {
      const { sessionId } = await session.send('Target.attachToTarget', { targetId, flatten: true }, undefined, timeoutMs)
      const call = (method, params = {}, callTimeoutMs = timeoutMs) => session.send(method, params, sessionId, callTimeoutMs)
      const waitForLoad = (loadTimeoutMs = Math.min(timeoutMs, 10000)) => new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer)
          tabCleanups.delete(done)
          listeners.delete(listener)
          resolve()
        }
        const listener = (message) => { if (message.sessionId === sessionId && message.method === 'Page.loadEventFired') done() }
        const timer = setTimeout(done, loadTimeoutMs)
        tabCleanups.add(done)
        listeners.add(listener)
      })
      if (width && height) {
        await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile })
      }
      return await fn({ call, sessionId, listeners, waitForLoad })
    } finally {
      for (const cleanup of [...tabCleanups]) cleanup()
      tabCleanups.clear()
      for (const fn of ownedListeners) session.listeners.delete(fn)
      ownedListeners.clear()
      await session.send('Target.closeTarget', { targetId }).catch(() => {})
    }
  }
  const close = async () => {
    if (closed) return
    closed = true
    activePools.delete(pool)
    launchAbort.abort()
    const pending = sessionPromise
    sessionPromise = null
    if (!pending) return
    const session = await pending.catch(() => null)
    await session?.close()
  }
  const pool = {
    get launches() { return launches },
    get tabs() { return tabs },
    get profile() { return profile },
    withTab,
    close,
  }
  activePools.add(pool)
  return pool
}

export async function withBrowser(chromePath, fn, options) {
  const pool = createBrowserPool(chromePath, options)
  try { return await fn(pool) } finally { await pool.close() }
}
