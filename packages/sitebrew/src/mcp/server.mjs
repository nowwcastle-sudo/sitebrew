
import { callTool, TOOLS } from '../cli/facade.mjs'
import { isRecord } from '../core/ir.mjs'
import { COMPILER_VERSION, ProjectRegistry } from '../core/project.mjs'

const PROTOCOLS = ['2024-11-05', '2025-03-26']
const MAX_BODY = 8 * 1024 * 1024
const MAX_HEADER = 8192
const utf8 = new TextDecoder('utf-8', { fatal: true })
const doubleCRLF = Buffer.from('\r\n\r\n')
const doubleLF = Buffer.from('\n\n')

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })
const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result })

function dispatch(request, registry) {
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
      const result = callTool(params.name, params.arguments === undefined ? {} : params.arguments, registry)
      return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify(result) }], isError: !result.ok })
    }
    default: return rpcError(id, -32601, 'Method not found')
  }
}

export async function runMcpServer({
  input = process.stdin, output = process.stdout, registry = new ProjectRegistry(),
} = {}) {
  let pending = Buffer.alloc(0)
  let length = null
  const send = (message, framed) => {
    const json = JSON.stringify(message)
    output.write(framed ? 'Content-Length: ' + Buffer.byteLength(json) + '\r\n\r\n' + json : json + '\n')
  }
  const invalid = (framed) => send(rpcError(null, -32700, 'Parse error'), framed)
  const receive = (bytes, framed) => {
    let request
    try {
      request = JSON.parse(utf8.decode(bytes))
    } catch {
      invalid(framed)
      return
    }
    if (Array.isArray(request) && request.length) {
      const responses = request.map((entry) => dispatch(entry, registry)).filter(Boolean)
      if (responses.length) send(responses, framed)
      return
    }
    const response = dispatch(request, registry)
    if (response) send(response, framed)
  }
  const isFramed = () => /^content-(?:length|type):/i.test(pending.subarray(0, 16).toString('ascii'))

  for await (const chunk of input) {
    pending = Buffer.concat([pending, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)])
    while (pending.length) {
      if (length !== null) {
        if (pending.length < length) break
        receive(pending.subarray(0, length), true)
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
          invalid(true)
          return
        }
        pending = pending.subarray(end + headerSeparator.length)
        continue
      }

      const end = pending.indexOf(10)
      const size = end === -1 ? pending.length : end
      if (size > MAX_BODY) {
        invalid(false)
        return
      }
      if (end === -1) break
      const line = pending.subarray(0, end)
      if (!/^[\r\t ]*$/.test(line.toString('utf8'))) receive(line, false)
      pending = pending.subarray(end + 1)
    }
  }
  if (length !== null || isFramed()) invalid(true)
  else if (pending.toString('utf8').trim()) receive(pending, false)
}
