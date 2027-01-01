#!/usr/bin/env node
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { OPTION_NAMES, customMediaValue } from './lib/kit.mjs'

export const NAMES = OPTION_NAMES

export function exportLine(name, value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '' || /[\r\n\0']/.test(trimmed)) return null
  const normalized = /^[A-Za-z]:\\/.test(trimmed) ? trimmed.replaceAll('\\', '/') : trimmed
  return `export ${name}='${normalized}'\n`
}

export function plan(env = process.env, existing = '') {
  const lines = []
  const skippedQuote = []
  const powershellBlocked = []
  for (const name of NAMES) {
    if (typeof env[name] === 'string' && env[name].trim() !== '') continue
    const raw = customMediaValue(env)
    if (typeof raw === 'string' && raw.includes("'") && !/[\r\n\0]/.test(raw)) skippedQuote.push(name)
    const line = exportLine(name, raw)
    if (!line) continue
    if (/[`$;&|<>"]/.test(raw.trim())) powershellBlocked.push(name)
    if (!existing.split('\n').includes(line.trimEnd())) lines.push(line)
  }
  return { lines, skippedQuote, powershellBlocked }
}

export function linesFor(env = process.env, existing = '') {
  return plan(env, existing).lines
}

function writeBridgeStatus(dataDir, status) {
  if (!dataDir) return
  try {
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(join(dataDir, 'env-bridge-status.json'), JSON.stringify(status) + '\n')
  } catch (error) {
    if (process.env.SITEBREW_DEBUG === '1') {
      process.stderr.write(`[sitebrew:env-bridge] status write failed (${error?.code ?? 'ERR'})\n`)
    }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const data = process.env.CLAUDE_PLUGIN_DATA
  try {
    const file = process.env.CLAUDE_ENV_FILE
    const existing = file && existsSync(file) ? readFileSync(file, 'utf8') : ''
    const p = plan(process.env, existing)
    if (file && p.lines.length) {
      const lead = existing !== '' && !existing.endsWith('\n') ? '\n' : ''
      appendFileSync(file, lead + p.lines.join(''), { mode: 0o600 })
    }
    writeBridgeStatus(data, {
      ok: true,
      skippedQuote: p.skippedQuote,
      powershellBlocked: process.platform === 'win32' ? p.powershellBlocked : [],
    })
  } catch (error) {
    const code = String(error?.code ?? 'ENV_BRIDGE_FAILED')
    writeBridgeStatus(data, { ok: false, error: code, skippedQuote: [], powershellBlocked: [] })
    if (process.env.SITEBREW_DEBUG === '1') {
      process.stderr.write(`[sitebrew:env-bridge] ${code}\n`)
    }
  }
}
