
import { once } from 'node:events'
import { agentView } from '../cli/agent-view.mjs'
import { callTool, TOOLS } from '../cli/facade.mjs'
import { isRecord } from '../core/ir.mjs'
import { COMPILER_VERSION, ProjectRegistry } from '../core/project.mjs'
import { DeploySession } from '../deploy/gate.mjs'
import { StudioManager } from '../studio/server.mjs'

const PROTOCOLS = ['2024-11-05', '2025-03-26']
const MAX_BODY = 8 * 1024 * 1024
const MAX_HEADER = 8192
const utf8 = new TextDecoder('utf-8', { fatal: true })
const doubleCRLF = Buffer.from('\r\n\r\n')
const doubleLF = Buffer.from('\n\n')

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })
const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result })

async function dispatch(request, registry, context) {
  if (!isRecord(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string' ||
      (Object.hasOwn(request, 'id') && request.id !== null && !['string', 'number'].includes(typeof request.id))) {
    return rpcError(null, -32600, 'Invalid Request')
  }
  if (!Object.hasOwn(request, 'id')) return undefined
  const { id, method, params } = request
  if (params !== undefined && !isRecord(params)) return rpcError(id, -32602, 'Invalid params')
  switch (method) {
    case 'initialize': {
      const requested = params?.protocolVersion
      return rpcResult(id, {
        protocolVersion: PROTOCOLS.includes(requested) ? requested : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'sitebrew', version: COMPILER_VERSION },
      })
    }
    case 'ping': return rpcResult(id, {})
    case 'tools/list': return rpcResult(id, { tools: TOOLS })
    case 'tools/call': {
      if (typeof params?.name !== 'string') return rpcError(id, -32602, 'Provide a tool name')
      const result = agentView(await callTool(params.name, params.arguments === undefined ? {} : params.arguments, registry, context))
      return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify(result) }], isError: !result.ok })
    }
    default: return rpcError(id, -32601, 'Method not found')
  }
}

export async function runMcpServer({
  input = process.stdin, output = process.stdout, registry = new ProjectRegistry(),
  studioManager = new StudioManager(), deploySession = new DeploySession(),
} = {}) {
  const context = { studioManager, deploySession }
  let pending = Buffer.alloc(0)
  let length = null
  const send = async (message, framed) => {
    const json = JSON.stringify(message)
    if (!output.write(framed ? 'Content-Length: ' + Buffer.byteLength(json) + '\r\n\r\n' + json : json + '\n')) {
      await once(output, 'drain')
    }
  }
  const invalid = (framed) => send(rpcError(null, -32700, 'Parse error'), framed)
  const receive = async (bytes, framed) => {
    let request
    try {
      request = JSON.parse(utf8.decode(bytes))
    } catch {
      return invalid(framed)
    }
    if (Array.isArray(request) && request.length) {
      const responses = []
      for (const entry of request) {
        const response = await dispatch(entry, registry, context)
        if (response) responses.push(response)
      }
      if (responses.length) await send(responses, framed)
      return
    }
    const response = await dispatch(request, registry, context)
    if (response) await send(response, framed)
  }
  const isFramed = () => /^content-(?:length|type):/i.test(pending.subarray(0, 16).toString('ascii'))

  const signals = input === process.stdin
  let stopping = false
  const stop = () => { stopping = true; input.destroy() }
  if (signals) {
    process.on('SIGINT', stop)
    process.on('SIGTERM', stop)
  }
  try {
    for await (const chunk of input) {
      pending = Buffer.concat([pending, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)])
      while (pending.length) {
        if (length !== null) {
          if (pending.length < length) break
          await receive(pending.subarray(0, length), true)
          pending = pending.subarray(length)
          length = null
          continue
        }
        if (isFramed()) {
          let end = pending.indexOf(doubleCRLF)
          let headerSeparator = doubleCRLF
          const lf = pending.indexOf(doubleLF)
          if (lf !== -1 && (end === -1 || lf < end)) {
            end = lf
            headerSeparator = doubleLF
          }
          if (end === -1 && pending.length <= MAX_HEADER) break
          const lengths = end < 0 || end > MAX_HEADER ? [] : pending.subarray(0, end).toString('ascii')
            .split(/\r?\n/).filter((line) => /^content-length:/i.test(line))
          const match = lengths.length === 1 ? /^content-length:[ \t]*(\d+)[ \t]*$/i.exec(lengths[0]) : null
          length = match ? Number(match[1]) : 0
          if (!length || length > MAX_BODY) {
            await invalid(true)
            return
          }
          pending = pending.subarray(end + headerSeparator.length)
          continue
        }

        const end = pending.indexOf(10)
        const size = end === -1 ? pending.length : end
        if (size > MAX_BODY) {
          await invalid(false)
          return
        }
        if (end === -1) break
        const line = pending.subarray(0, end)
        if (!/^[\r\t ]*$/.test(line.toString('utf8'))) await receive(line, false)
        pending = pending.subarray(end + 1)
      }
    }
    if (length !== null || isFramed()) await invalid(true)
    else if (pending.toString('utf8').trim()) await receive(pending, false)
  } catch (error) {
    if (!stopping || error.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error
  } finally {
    if (signals) {
      process.off('SIGINT', stop)
      process.off('SIGTERM', stop)
    }
    await Promise.all([studioManager.closeAll(), deploySession.closeAll()])
  }
}
