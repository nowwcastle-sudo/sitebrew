#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { evaluatePreToolUse, evaluateStop, recordPostToolUse } from './lib/hook-core.mjs'

const out = (obj) => { process.stdout.write(JSON.stringify(obj) + '\n'); process.exit(0) }
const agyEnv = Boolean(process.env.PLUGIN_ROOT && !process.env.CLAUDE_PLUGIN_ROOT)
const fallback = () => out(agyEnv ? { decision: 'allow' } : {})

if (process.env.SITEBREW_DISABLE_HOOKS === '1') fallback()

let payload = null
try { payload = JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, '')) } catch { fallback() }
if (!payload || typeof payload !== 'object' || Array.isArray(payload)) fallback()

const isAgy = agyEnv || 'toolCall' in payload || 'continuationActive' in payload ||
  'terminationReason' in payload || 'hookEventName' in payload
const event = payload.hookEventName ?? payload.hook_event_name ??
  ('toolCall' in payload || 'tool_name' in payload ? 'PreToolUse' : 'Stop')
const allow = () => out(isAgy && (event === 'PreToolUse' || event === 'Stop') ? { decision: 'allow' } : {})
const cwd = resolve(String(payload.cwd || payload.workspacePaths?.[0] || process.cwd()))

if (event === 'PreToolUse') {
  const { deny } = evaluatePreToolUse(payload, cwd)
  if (deny) {
    out(isAgy
      ? { decision: 'deny', reason: deny }
      : { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: deny } })
  }
  allow()
}

if (event === 'PostToolUse') {
  out(recordPostToolUse(payload, cwd))
}

if (event === 'Stop') {
  const reason = evaluateStop(payload, cwd, isAgy)
  if (reason) out(isAgy ? { decision: 'continue', reason } : { decision: 'block', reason })
  allow()
}

allow()
