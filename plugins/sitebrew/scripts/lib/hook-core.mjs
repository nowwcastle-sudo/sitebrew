import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const SHELLS = new Set(['run_command', 'Bash', 'PowerShell', 'shell', 'exec_command'])
const WRITES = new Set([
  'write_file', 'edit_file', 'write_to_file', 'replace_file_content',
  'multi_replace_file_content', 'Write', 'Edit', 'MultiEdit', 'apply_patch',
])
const MUTATING_TOOLS = new Set([
  'sitebrew_compose_candidates', 'sitebrew_revise', 'sitebrew_compile',
  'sitebrew_deploy_prepare', 'sitebrew_deploy_execute', 'sitebrew_pins_ack',
])
const MCP_TOOL_RE = /^(?:mcp__(?:plugin_[^_]+_)?sitebrew__)?(sitebrew_[a-z_]+)$/
const PROTECTED_FILE_RE = /(?:^|\/)\.sitebrew\/(?:approvals|project)\.json$/i
const SHELL_MUTATE_RE = /(?:>|>>|\b(?:tee|cp|mv|rm|del|copy|move|Set-Content|Add-Content|Out-File|Copy-Item|Remove-Item|writeFile|writeFileSync|unlink|unlinkSync)\b)/i

export function readJson(filePath) {
  try {
    return existsSync(filePath) ? JSON.parse(readFileSync(filePath, 'utf8')) : null
  } catch {
    return null
  }
}

function parseObjectArgs(raw) {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : { patch: raw }
    } catch {
      return { patch: raw }
    }
  }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
}

export function unwrapSitebrewTool(rawName, rawArgs) {
  const args = parseObjectArgs(rawArgs)
  const direct = MCP_TOOL_RE.exec(String(rawName ?? ''))
  if (direct) return { name: direct[1], args }
  if (rawName === 'call_mcp_tool') {
    const inner = MCP_TOOL_RE.exec(String(args.ToolName ?? ''))
    if (inner) return { name: inner[1], args: parseObjectArgs(args.Arguments) }
  }
  return null
}

export function workspaceSessionKey(cwd, sessionId) {
  const normCwd = process.platform === 'win32' ? resolve(cwd).toLowerCase() : resolve(cwd)
  return createHash('sha256').update(normCwd + '\0' + sessionId).digest('hex').slice(0, 24)
}

export function dirtyMarkerPath(cwd, sessionId) {
  return join(tmpdir(), 'sitebrew-dirty-' + workspaceSessionKey(cwd, sessionId) + '.json')
}

export function evaluatePreToolUse(payload, cwd) {
  const rawName = String(payload.toolCall?.name ?? payload.tool_name ?? '')
  const rawArgs = payload.toolCall?.args ?? payload.tool_input ?? {}
  if (WRITES.has(rawName)) {
    const args = parseObjectArgs(rawArgs)
    const paths = [args.Path, args.TargetFile, args.file_path, args.path].filter((v) => typeof v === 'string')
    const patch = String(args.command ?? args.patch ?? args.input ?? (typeof rawArgs === 'string' ? rawArgs : ''))
    for (const m of patch.matchAll(/^\*\*\*\s+(?:(?:Add|Update|Delete)\s+File|Move to):\s+(.+)$/gm)) paths.push(m[1])
    if (paths.some((p) => PROTECTED_FILE_RE.test(p.trim().replace(/^["']|["']$/g, '').replaceAll('\\', '/')))) {
      return { deny: 'Direct edits to .sitebrew/approvals.json or .sitebrew/project.json are blocked. Use sitebrew_deploy_prepare.' }
    }
  }
  if (SHELLS.has(rawName)) {
    const args = parseObjectArgs(rawArgs)
    const cmd = String(args.CommandLine ?? args.command ?? (Array.isArray(args.cmd) ? args.cmd.join(' ') : ''))
    if (/\.sitebrew[\\/](?:approvals|project)\.json/i.test(cmd) && SHELL_MUTATE_RE.test(cmd)) {
      return { deny: 'Shell modification of .sitebrew/approvals.json or .sitebrew/project.json is blocked.' }
    }
  }
  const tool = unwrapSitebrewTool(rawName, rawArgs)
  if (tool?.name === 'sitebrew_deploy_execute') {
    const a = tool.args
    if (typeof a.approvalId !== 'string' || !/^[a-f0-9]{64}$/.test(a.approvalId)) {
      return { deny: 'sitebrew_deploy_execute requires a 64-hex approvalId from sitebrew_deploy_prepare.' }
    }
    const raw = readJson(join(cwd, '.sitebrew', 'approvals.json'))
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.approvals) ? raw.approvals : null
    if (!list && existsSync(join(cwd, '.sitebrew', 'project.json'))) {
      return { deny: 'APPROVAL_NOT_FOUND: call sitebrew_deploy_prepare before sitebrew_deploy_execute.' }
    }
    if (list) {
      const rec = list.find((x) => x?.approvalId === a.approvalId)
      if (!rec) return { deny: 'APPROVAL_NOT_FOUND: approvalId does not match .sitebrew/approvals.json.' }
      if (rec.used || rec.consumedAt) return { deny: 'APPROVAL_ALREADY_USED: prepare a fresh deployment approval.' }
      if (rec.expiresAt && Date.parse(rec.expiresAt) <= Date.now()) return { deny: 'APPROVAL_EXPIRED: prepare a fresh approval.' }
      if (!rec.confirmedInStudio && ['target', 'visibility', 'artifactHash'].some((k) => !a[k] || a[k] !== rec[k])) {
        return { deny: 'APPROVAL_CONFIRMATION_REQUIRED: pass matching target, visibility, and artifactHash.' }
      }
      if (['target', 'visibility', 'artifactHash'].some((k) => a[k] !== undefined && a[k] !== rec[k])) {
        return { deny: 'APPROVAL_CONFIRMATION_MISMATCH: arguments do not match prepared approval.' }
      }
    }
  }
  return { deny: null }
}

export function recordPostToolUse(payload, cwd) {
  if (payload.error) return {}
  const rawName = String(payload.toolCall?.name ?? payload.tool_name ?? '')
  const rawArgs = payload.toolCall?.args ?? payload.tool_input ?? {}
  const tool = unwrapSitebrewTool(rawName, rawArgs)
  if (!tool || !MUTATING_TOOLS.has(tool.name)) return {}
  if (tool.name === 'sitebrew_compose_candidates' && tool.args?.dryRun === true) return {}
  const sessionId = String(payload.conversationId ?? payload.session_id ?? '').trim()
  if (!sessionId) return {}
  try {
    writeFileSync(dirtyMarkerPath(cwd, sessionId), JSON.stringify({
      sessionId,
      tool: tool.name,
      updatedAt: new Date().toISOString(),
    }) + '\n')
  } catch {}
  return {}
}

export function evaluateStop(payload, cwd, isAgy) {
  if (payload.continuationActive === true || Boolean(payload.stop_hook_active) ||
      (isAgy && payload.terminationReason && payload.terminationReason !== 'NO_TOOL_CALL')) {
    return null
  }
  const sessionId = String(payload.conversationId ?? payload.session_id ?? '').trim()
  if (!sessionId || !existsSync(dirtyMarkerPath(cwd, sessionId))) return null
  const manifest = readJson(join(cwd, '.sitebrew', 'project.json'))
  if (!manifest) return null
  const receipt = readJson(join(cwd, '.sitebrew', 'turn_receipt.json'))
  if (receipt?.sessionId && receipt.sessionId !== sessionId) return null
  const pins = readJson(join(cwd, '.sitebrew', 'pins.json'))
  const openStalePins = Array.isArray(pins)
    ? pins.filter((p) => p?.status === 'open' && Number(p.baseRevision) < Number(manifest.revision))
    : []
  const reason = manifest.lastDeploy?.status === 'pending'
    ? `Deployment ${manifest.lastDeploy.deployId ?? ''} is still pending in .sitebrew/project.json. Verify remote status before stopping.`
    : openStalePins.length
      ? `${openStalePins.length} open Studio pin(s) precede revision ${manifest.revision}. Acknowledge resolved pins via sitebrew_pins_ack before stopping.`
      : ''
  if (!reason) return null
  const cbFile = join(tmpdir(), 'sitebrew-cb-' + workspaceSessionKey(cwd, sessionId) + '.json')
  const digest = createHash('sha256').update(JSON.stringify({
    sessionId, reason, rev: manifest.revision, dep: manifest.lastDeploy?.deployId,
  })).digest('hex')
  if (readJson(cbFile)?.digest === digest) return null
  try { writeFileSync(cbFile, JSON.stringify({ digest }) + '\n') } catch {}
  return reason
}
