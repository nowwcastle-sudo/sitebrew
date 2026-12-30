import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const REC = [24, 13, 0]
const atLeast = (v, min) => { const p = v.split('.').map(Number); for (let i = 0; i < 3; i++) { if (p[i] !== min[i]) return p[i] > min[i] } return true }

// The installer must not stop a Node 22.12+ user ("too low"); below 24.13 it only advises, and step 5 prints the sitebrew preflight command.
test('installer dry-run goes past the Node check on any supported Node and prints sitebrew preflight', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-floor-'))
  try {
    const r = spawnSync(process.execPath, ['packages/create-sitebrew/bin/create-sitebrew.mjs', join(dir, 'site'), '--dry-run', '--yes', '--tool', 'claude'], { cwd: root, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.ok(!r.stdout.includes('너무 낮아요'), 'a supported Node must not be refused')
    assert.equal(r.stdout.includes('Server output and the Launch Add-on need 24.13.0'), !atLeast(process.versions.node, REC), 'advisory appears exactly below the recommended Node')
    assert.match(r.stdout, /npx -y sitebrew@\d+\.\d+\.\d+ preflight/, 'step 5 must point to sitebrew preflight')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
