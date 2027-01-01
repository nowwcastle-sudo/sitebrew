#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const SHELLS = new Set(['run_command', 'Bash', 'PowerShell', 'shell', 'exec_command'])
const WRITES = new Set(['write_file', 'edit_file', 'write_to_file', 'replace_file_content', 'multi_replace_file_content', 'Write', 'Edit', 'MultiEdit', 'apply_patch'])
const PROTECTED = /(?:^|\/)\.sitebrew\/(?:approvals|project)\.json$/i
const readJson = (p) => { try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null } catch { return null } }
const out = (obj) => { process.stdout.write(JSON.stringify(obj) + '\n'); process.exit(0) }

let payload = {}
try { payload = JSON.parse(readFileSync(0, 'utf8') || '{}') || {} } catch { out({}) }
const isAgy = 'toolCall' in payload || 'continuationActive' in payload || 'terminationReason' in payload || 'hookEventName' in payload
const event = payload.hookEventName ?? payload.hook_event_name ?? ('toolCall' in payload || 'tool_name' in payload ? 'PreToolUse' : 'Stop')
const allow = () => out(isAgy && (event === 'PreToolUse' || event === 'Stop') ? { decision: 'allow' } : {})
if (process.env.SITEBREW_DISABLE_HOOKS === '1') allow()

const cwd = resolve(String(payload.cwd || payload.workspacePaths?.[0] || process.cwd()))
if (event === 'PreToolUse') {
  const deny = (reason) => out(isAgy ? { decision: 'deny', reason }
    : { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } })
  const rawName = String(payload.toolCall?.name ?? payload.tool_name ?? '')
  const rawArgs = payload.toolCall?.args ?? payload.tool_input ?? {}
  if (WRITES.has(rawName)) {
    const paths = [rawArgs.Path, rawArgs.TargetFile, rawArgs.file_path, rawArgs.path].filter((v) => typeof v === 'string')
    const patch = String(rawArgs.command ?? rawArgs.patch ?? rawArgs.input ?? (typeof rawArgs === 'string' ? rawArgs : ''))
    for (const m of patch.matchAll(/^\*\*\*\s+(?:(?:Add|Update|Delete)\s+File|Move to):\s+(.+)$/gm)) paths.push(m[1])
    if (paths.some((p) => PROTECTED.test(p.trim().replace(/^["']|["']$/g, '').replaceAll('\\', '/')))) {
      deny('Direct edits to .sitebrew/approvals.json or .sitebrew/project.json are blocked. Use sitebrew_deploy_prepare.')
    }
  }
  if (SHELLS.has(rawName)) {
    const cmd = String(rawArgs.CommandLine ?? rawArgs.command ?? (Array.isArray(rawArgs.cmd) ? rawArgs.cmd.join(' ') : ''))
    if (/\.sitebrew[\\/](?:approvals|project)\.json/i.test(cmd) &&
        /(?:>|>>|\b(?:tee|cp|mv|rm|del|copy|move|Set-Content|Add-Content|Out-File|Copy-Item|Remove-Item|writeFile|unlink)\b)/i.test(cmd)) {
      deny('Shell modification of .sitebrew/approvals.json or .sitebrew/project.json is blocked.')
    }
  }
  const isDeploy = rawName === 'sitebrew_deploy_execute' || rawName === 'mcp__sitebrew__sitebrew_deploy_execute' ||
    (rawName === 'call_mcp_tool' && rawArgs?.ToolName === 'sitebrew_deploy_execute')
  if (isDeploy) {
    const a = rawName === 'call_mcp_tool' ? (rawArgs.Arguments ?? {}) : rawArgs
    if (typeof a.approvalId !== 'string' || !/^[a-f0-9]{64}$/.test(a.approvalId)) {
      deny('sitebrew_deploy_execute requires a 64-hex approvalId from sitebrew_deploy_prepare.')
    }
    const raw = readJson(join(cwd, '.sitebrew', 'approvals.json'))
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.approvals) ? raw.approvals : null
    if (list) {
      const rec = list.find((x) => x?.approvalId === a.approvalId)
      if (!rec) deny('APPROVAL_NOT_FOUND: approvalId does not match .sitebrew/approvals.json.')
      if (rec.used || rec.consumedAt) deny('APPROVAL_ALREADY_USED: prepare a fresh deployment approval.')
      if (rec.expiresAt && Date.parse(rec.expiresAt) <= Date.now()) deny('APPROVAL_EXPIRED: prepare a fresh approval.')
      if (!rec.confirmedInStudio && ['target', 'visibility', 'artifactHash'].some((k) => !a[k] || a[k] !== rec[k])) {
        deny('APPROVAL_CONFIRMATION_REQUIRED: pass matching target, visibility, and artifactHash.')
      }
      if (['target', 'visibility', 'artifactHash'].some((k) => a[k] !== undefined && a[k] !== rec[k])) {
        deny('APPROVAL_CONFIRMATION_MISMATCH: arguments do not match prepared approval.')
      }
    }
  }
  allow()
}
if (event === 'Stop') {
  if (payload.continuationActive === true || Boolean(payload.stop_hook_active) ||
      (isAgy && payload.terminationReason && payload.terminationReason !== 'NO_TOOL_CALL')) allow()
  const manifest = readJson(join(cwd, '.sitebrew', 'project.json'))
  if (!manifest) allow()
  const sessionId = String(payload.conversationId ?? payload.session_id ?? '')
  const receipt = readJson(join(cwd, '.sitebrew', 'turn_receipt.json'))
  if (receipt?.sessionId && sessionId && receipt.sessionId !== sessionId) allow()
  const pins = readJson(join(cwd, '.sitebrew', 'pins.json'))
  const openStalePins = Array.isArray(pins) ? pins.filter((p) => p?.status === 'open' && Number(p.baseRevision) < Number(manifest.revision)) : []
  const reason = manifest.lastDeploy?.status === 'pending'
    ? `Deployment ${manifest.lastDeploy.deployId ?? ''} is still pending in .sitebrew/project.json. Verify remote status before stopping.`
    : openStalePins.length ? `${openStalePins.length} open Studio pin(s) precede revision ${manifest.revision}. Acknowledge resolved pins via sitebrew_pins_ack before stopping.` : ''
  if (!reason) allow()
  const [{ createHash }, { tmpdir }] = await Promise.all([import('node:crypto'), import('node:os')])
  const sha = (s) => createHash('sha256').update(s).digest('hex')
  const cbFile = join(tmpdir(), 'sitebrew-cb-' + sha(cwd + ':' + sessionId).slice(0, 16) + '.json')
  const digest = sha(JSON.stringify({ sessionId, reason, rev: manifest.revision, dep: manifest.lastDeploy?.deployId }))
  if (readJson(cbFile)?.digest === digest) allow()
  try { writeFileSync(cbFile, JSON.stringify({ digest }) + '\n') } catch {}
  out(isAgy ? { decision: 'continue', reason } : { decision: 'block', reason })
}
allow()
