
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

export const packageDir = fileURLToPath(new URL('..', import.meta.url))
export const cli = join(packageDir, 'bin', 'sitebrew.mjs')

export async function withTemp(action) {
  const windowsTemp = 'D:\\tmp'
  const parent = realpathSync.native(process.platform === 'win32' && existsSync(windowsTemp) ? windowsTemp : tmpdir())
  const dir = mkdtempSync(join(parent, 'sitebrew-'))
  try {
    return await action(dir)
  } finally {
    assert.ok(dir.startsWith(join(parent, 'sitebrew-')) && !dir.slice(parent.length + 1).includes(sep))
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

const liveMcp = new Set()
process.once('exit', () => {
  for (const child of liveMcp) child.kill('SIGKILL')
})

export async function withMcp({ entry = cli, framing = 'ndjson', cwd = packageDir }, action) {
  const child = spawn(process.execPath, [entry, 'mcp'], {
    cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, CUSTOM_MEDIA_DIR: '', HIGGSFIELD_DIR: '', SITEBREW_DEBUG: '' },
  })
  liveMcp.add(child)
  const closed = new Promise((resolve) => child.once('close', (code, signal) => {
    liveMcp.delete(child)
    resolve({ code, signal })
  }))
  const replies = new Map()
  let failure
  let stderr = ''
  let pending = Buffer.alloc(0)
  const fail = (error) => {
    failure = error
    for (const callback of replies.values()) callback.reject(error)
  }
  child.on('error', fail)
  child.stdin.on('error', fail)
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk })
  child.stdout.on('data', (chunk) => {
    pending = Buffer.concat([pending, chunk])
    try {
      while (pending.length) {
        const prefix = pending.toString('ascii', 0, 15)
        let bytes
        if (/^Content-Length:/i.test(prefix)) {
          const end = pending.indexOf('\r\n\r\n')
          if (end < 0) break
          const length = Number(pending.toString('ascii', 15, end).trim())
          if (pending.length < end + 4 + length) break
          bytes = pending.subarray(end + 4, end + 4 + length)
          pending = pending.subarray(end + 4 + length)
        } else {
          const end = pending.indexOf('\n')
          if (end < 0) break
          bytes = pending.subarray(0, end)
          pending = pending.subarray(end + 1)
        }
        const reply = JSON.parse(bytes.toString('utf8'))
        assert.equal(reply.jsonrpc, '2.0')
        assert.ok(replies.has(reply.id), 'Unexpected stdout response: ' + bytes.toString('utf8'))
        replies.get(reply.id).resolve(reply)
        replies.delete(reply.id)
      }
    } catch (error) {
      fail(error)
    }
  })

  let serial = 0
  const request = async (method, params, { format = framing, split = false, notify = false } = {}) => {
    if (failure) throw failure
    const id = ++serial
    const json = JSON.stringify({ jsonrpc: '2.0', ...(notify ? {} : { id }), method, params })
    const bytes = Buffer.from(format === 'framed'
      ? 'Content-Length: ' + Buffer.byteLength(json) + '\r\n\r\n' + json : json + '\n')
    const reply = notify ? undefined : new Promise((resolve, reject) => replies.set(id, { resolve, reject }))
    if (split) {
      child.stdin.write(bytes.subarray(0, 8))
      await delay(20)
      child.stdin.write(bytes.subarray(8, bytes.length - 3))
      await delay(20)
      child.stdin.write(bytes.subarray(bytes.length - 3))
    } else child.stdin.write(bytes)
    if (!notify) {
      const timer = new AbortController()
      try {
        return await Promise.race([
          reply,
          closed.then(() => { throw new Error('MCP exited before replying: ' + stderr) }),
          delay(20000, undefined, { signal: timer.signal }).then(() => { throw new Error('MCP request timed out: ' + method) }),
        ])
      } finally {
        timer.abort()
        replies.delete(id)
      }
    }
  }
  const call = async (name, args, options) => {
    const response = await request('tools/call', { name: 'sitebrew_' + name, arguments: args }, options)
    assert.equal(response.error, undefined, JSON.stringify(response.error))
    const result = JSON.parse(response.result.content[0].text)
    assert.equal(response.result.isError, !result.ok)
    assert.deepEqual(Object.keys(result).sort(), ['blockers', 'data', 'nextAction', 'ok', 'summary'])
    return result
  }

  let outcome
  try {
    await action({ child, request, call })
  } finally {
    child.stdin.end()
    outcome = await Promise.race([closed, delay(3000, null, { ref: false })])
    if (outcome === null) {
      child.kill('SIGKILL')
      outcome = await closed
    }
    assert.equal(liveMcp.size, 0, 'All test MCP processes must be closed.')
  }
  if (failure) throw failure
  assert.deepEqual(outcome, { code: 0, signal: null }, stderr)
  assert.equal(stderr, '')
  assert.equal(pending.length, 0)
}

export const composeArgs = (projectId) => ({
  projectId, brief: { brand: { name: '솔빛 공방' } }, contentCore: { headline: '오늘의 공예' },
  deltas: { b: { copyDelta: { headline: '손으로 만드는 하루' } } },
})
