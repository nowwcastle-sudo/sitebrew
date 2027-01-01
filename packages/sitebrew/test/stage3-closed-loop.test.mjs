import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { callTool } from '../src/cli/facade.mjs'
import { compileSiteToNextjs } from '../src/compiler/nextjs.mjs'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { prepareL2Revision, verifyL2Revision } from '../src/core/l2.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { atomicWriteFileSafe, readLocalInputFile } from '../src/core/safe-path.mjs'
import { executeDeploy, prepareDeploy } from '../src/deploy/gate.mjs'
import { buildNext } from '../src/deploy/runner.mjs'
import { runPreflight } from '../src/core/preflight.mjs'
import { readQaLessons, recordQaLessons, runSelfHeal } from '../src/qa/self-heal.mjs'
import { runBrowserSmoke } from '../src/qa/smoke.mjs'
import { composeArgs, withTemp } from './helpers.mjs'

test('SB-01 + XC-04: <100ms design autofixers, autoFixDesign=false opt-out, .sitebrew/.gitignore, and corrupt-resilient qa-lessons closed loop', async () => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  const gitignore = readFileSync(join(root, '.sitebrew', '.gitignore'), 'utf8')
  for (const entry of ['qa-lessons.jsonl', 'approvals.json', 'turn_receipt.json', '*.tmp']) {
    assert.ok(gitignore.includes(entry), entry)
  }

  const ir = composeSiteIRFromBrief({
    projectId,
    brief: { name: '솔빛 공방', locale: 'ko', phone: '02-555-0142', hours: '평일 09:00-18:00' },
    contentCore: {
      candidates: {
        a: {
          design: {
            concept: 'Paper ledger',
            fonts: ['Gowun Batang'],
            css: 'body{word-break:break-all;overflow-x:visible}:focus-visible{outline:none}',
            pages: { '/': '<header><h1>솔빛 공방</h1></header><main><h1>도자기 수업 안내</h1><p>평일 09:00-18:00 · 02-555-0142</p></main>' },
          },
        },
      },
    },
  })

  const optedOut = runSelfHeal({ ir, autoFixDesign: false, env: {} })
  assert.deepEqual(optedOut.fixesApplied.filter((item) => item.candidateId === 'a'), [])
  assert.equal((optedOut.ir.candidates.a.design.pages['/'].match(/<h1\b/gi) ?? []).length, 2)

  const t0 = performance.now()
  const healed = runSelfHeal({ ir, env: {} })
  const elapsedMs = performance.now() - t0
  assert.ok(elapsedMs < 100, `design self-heal took ${elapsedMs.toFixed(2)}ms (>= 100ms)`)
  const codes = healed.fixesApplied.filter((item) => item.candidateId === 'a').map((item) => item.code)
  for (const expected of ['H1_GRAMMAR', 'KOREAN_KEEP_ALL', 'OVERFLOW', 'FOCUS_VISIBLE']) {
    assert.ok(codes.includes(expected), `missing autofix ${expected}: ${JSON.stringify(codes)}`)
  }
  const fixedPage = healed.ir.candidates.a.design.pages['/']
  assert.equal((fixedPage.match(/<h1\b/gi) ?? []).length, 1)
  assert.equal((fixedPage.match(/<h2\b/gi) ?? []).length, 1)
  assert.match(healed.ir.candidates.a.design.css, /word-break\s*:\s*keep-all/)
  assert.match(healed.ir.candidates.a.design.css, /max-width\s*:\s*100%/)
  assert.match(healed.ir.candidates.a.design.css, /:focus-visible\{outline:3px solid currentColor/)

  const roDir = join(root, 'ci-readonly')
  mkdirSync(roDir)
  assert.deepEqual(recordQaLessons(roDir, [{ gate: 'a11y', code: 'LOW_CONTRAST' }], { env: { CI: '1' } }), [])
  assert.equal(existsSync(join(roDir, '.sitebrew')), false)

  writeFileSync(join(root, '.sitebrew', 'qa-lessons.jsonl'), '{corrupt json line\n{"code":"LOW_CONTRAST","gate":"mobileOverflow","count":2,"lastCandidateId":"a","updatedAt":"2026-12-01T00:00:00.000Z"}\ntruncated')
  const manyReasons = Array.from({ length: 60 }, (_, idx) => ({
    gate: 'mobileOverflow',
    code: idx === 0 ? 'LOW_CONTRAST' : `SYNTH_CODE_${idx}`,
    candidateId: 'a',
  }))
  const recorded = recordQaLessons(root, manyReasons, { env: {} })
  assert.equal(recorded.length, 50)
  assert.equal(recorded[0].code, 'LOW_CONTRAST')
  assert.equal(recorded[0].count, 3)
  assert.equal(readQaLessons(root).length, 50)

  const dry = await callTool('sitebrew_compose_candidates', {
    projectId,
    dryRun: true,
    runBrowserSmoke: false,
    brief: { name: '솔빛 공방', phone: '02-555-0142', hours: '평일 09:00-18:00' },
    contentCore: {},
  }, registry)
  assert.equal(dry.ok, true)
  assert.match(dry.data.qaLessonsWarning, /Recurring QA blockers in this workspace: LOW_CONTRAST/)
  assert.ok(dry.data.qaLessonsWarning.split('\n').length <= 3)
}))

test('SB-02 + SB-03: <100ms native static out/ fast-path, vanilla form binding, and cloudflare-workers wrangler.jsonc deploy', async () => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  const composed = await callTool('sitebrew_compose_candidates', {
    projectId,
    runBrowserSmoke: false,
    brief: {
      name: 'Harbor Craft',
      locale: 'en',
      phone: '+1 555 0134',
      hours: 'Mon-Fri 09:00-17:00',
      waitlist: true,
      formProvider: 'formspree',
      formEndpoint: 'https://formspree.io/f/testform',
    },
    contentCore: {
      pages: [
        { id: 'home', route: '/', title: 'Harbor Craft', sectionIds: ['hero', 'contact'] },
        { id: 'privacy', route: '/privacy', title: 'Privacy Policy', legal: true, sectionIds: ['privacy'] },
      ],
      sections: {
        hero: { id: 'hero', kind: 'block', componentId: 'hero', assetIds: [], factRefs: ['hours'], props: { headline: 'Harbor Craft', ctaLabel: 'Join', ctaHref: '#contact' } },
        contact: { id: 'contact', kind: 'block', componentId: 'contact/split-form', assetIds: [], factRefs: ['phone'], props: { title: 'Contact' } },
        privacy: { id: 'privacy', kind: 'block', componentId: 'content/editorial', assetIds: [], factRefs: [], props: { title: 'Privacy Policy', body: 'We use inquiries solely to respond and delete records within 12 months.' } },
      },
    },
  }, registry)
  assert.equal(composed.ok, true, JSON.stringify(composed.blockers))

  const compiled = compileSiteToNextjs({
    projectRoot: root,
    projectId,
    expectedRevision: 1,
    outputMode: 'static',
    siteUrl: 'https://harbor.workers.dev',
    registry,
  })
  assert.equal(compiled.ok, true)
  for (const owned of ['app/page.tsx', 'app/sitemap.ts', 'app/robots.ts', 'public/og-card.svg', 'package.json', 'next.config.mjs', 'lib/site-model.json']) {
    assert.ok(existsSync(join(root, owned)), owned)
  }
  assert.equal(existsSync(join(root, 'public', 'llms.txt')), false)

  const stageDir = join(root, '.tmp-fast-stage')
  mkdirSync(stageDir)
  const started = performance.now()
  await buildNext({
    cwd: stageDir,
    projectRoot: root,
    outputMode: 'static',
    fastStaticBuild: true,
    env: {},
    runner: async () => assert.fail('npm must not be spawned on static fast-path'),
  })
  const fastMs = performance.now() - started
  assert.ok(fastMs < 100, `fast static build took ${fastMs.toFixed(2)}ms (>= 100ms)`)
  const builtIndex = readFileSync(join(stageDir, 'out', 'index.html'), 'utf8')
  assert.match(builtIndex, /submitStaticForm/)
  assert.match(builtIndex, /formspree\.io\/f\/testform/)
  assert.ok(existsSync(join(stageDir, 'out', 'privacy.html')))

  let forcedCalls = 0
  await buildNext({
    cwd: stageDir,
    projectRoot: root,
    outputMode: 'static',
    fastStaticBuild: true,
    env: { SITEBREW_FORCE_NEXT_BUILD: '1' },
    runner: async (cmd) => { forcedCalls++; assert.equal(cmd, 'npm') },
  })
  assert.equal(forcedCalls, 2)

  const env = { SITEBREW_CLOUDFLARE_WORKER: 'harbor-craft' }
  const preparedProd = prepareDeploy({ projectRoot: root, projectId, target: 'cloudflare-workers', visibility: 'production', expectedRevision: 2, registry, env })
  assert.equal(preparedProd.ok, true, JSON.stringify(preparedProd.blockers))
  const wranglerCalls = []
  const prodExec = await executeDeploy({
    projectRoot: root,
    projectId,
    approvalId: preparedProd.data.approvalId,
    confirmation: preparedProd.data,
    registry,
    env,
    runner: async (cmd, args, { cwd }) => {
      if (cmd === 'npm') {
        if (args[0] === 'run') {
          mkdirSync(join(cwd, 'out'), { recursive: true })
          writeFileSync(join(cwd, 'out', 'index.html'), '<h1>Harbor Craft</h1>')
        }
        return { stdout: '', stderr: '' }
      }
      wranglerCalls.push([cmd, ...args])
      return { stdout: 'Deployed to https://harbor-craft.acct.workers.dev', stderr: '' }
    },
  })
  assert.equal(prodExec.ok, true, prodExec.summary)
  assert.equal(prodExec.data.url, 'https://harbor-craft.acct.workers.dev')
  assert.deepEqual(wranglerCalls[0], ['wrangler', 'deploy', '--config', 'wrangler.jsonc'])
  const wranglerJson = JSON.parse(readFileSync(join(root, 'wrangler.jsonc'), 'utf8'))
  assert.deepEqual(wranglerJson, {
    name: 'harbor-craft',
    compatibility_date: '2026-12-01',
    assets: { directory: './out', not_found_handling: '404-page' },
  })
  const manifest = registry.readProject(root).manifest
  assert.equal(Object.hasOwn(manifest.fileOwnership, 'wrangler.jsonc'), false)
  assert.match(manifest.deployExports['wrangler.jsonc'], /^[0-9a-f]{64}$/)

  const preparedPreview = prepareDeploy({ projectRoot: root, projectId, target: 'cloudflare-workers', visibility: 'shared-preview', expectedRevision: 2, registry, env })
  assert.equal(preparedPreview.ok, true, JSON.stringify(preparedPreview.blockers))
  const previewExec = await executeDeploy({
    projectRoot: root,
    projectId,
    approvalId: preparedPreview.data.approvalId,
    confirmation: preparedPreview.data,
    registry,
    env: { ...env, SITEBREW_CLOUDFLARE_CUSTOM_DOMAIN: 'https://preview.harbor.example.org' },
    runner: async (cmd, args, { cwd }) => {
      if (cmd === 'npm') {
        if (args[0] === 'run') {
          mkdirSync(join(cwd, 'out'), { recursive: true })
          writeFileSync(join(cwd, 'out', 'index.html'), '<h1>Harbor Craft</h1>')
        }
        return { stdout: '', stderr: '' }
      }
      wranglerCalls.push([cmd, ...args])
      return { stdout: 'Version Preview URL: https://preview.harbor.example.org', stderr: '' }
    },
  })
  assert.equal(previewExec.ok, true, previewExec.summary)
  assert.deepEqual(wranglerCalls[1], ['wrangler', 'versions', 'upload', '--config', 'wrangler.jsonc'])
  assert.equal(previewExec.data.url, 'https://preview.harbor.example.org')
}))

test('SB-04: facade blocks pins_ack while hard QA blockers remain and blocks mismatched/expired deploy approvals', async () => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  await callTool('sitebrew_compose_candidates', composeArgs(projectId), registry)
  const pin = registry.addPin(root, { candidateId: 'a', pageId: 'home', sectionId: 'hero', elementId: 'headline', baseRevision: 1, note: 'Update headline' })

  const badRev = await callTool('sitebrew_revise', {
    projectId,
    expectedRevision: 1,
    mode: 'L1',
    payload: { sections: { hero: { props: { headline: '혁신적인 솔루션 TODO' } } } },
  }, registry)
  assert.equal(badRev.data.revision, 2)

  const blockedAck = await callTool('sitebrew_pins_ack', { projectId, pinIds: [pin.pinId], appliedRevision: 2 }, registry)
  assert.equal(blockedAck.ok, false)
  assert.equal(blockedAck.blockers[0].code, 'QA_BLOCKERS_UNRESOLVED')
  assert.ok(blockedAck.data.craft_remediation.length > 10)

  const cleanRev = await callTool('sitebrew_revise', {
    projectId,
    expectedRevision: 2,
    mode: 'L1',
    payload: { sections: { hero: { props: { headline: '정성으로 빚는 도자기 작업실' } } } },
  }, registry)
  assert.equal(cleanRev.data.revision, 3)

  const okAck = await callTool('sitebrew_pins_ack', { projectId, pinIds: [pin.pinId], appliedRevision: 3 }, registry)
  assert.equal(okAck.ok, true)
  assert.equal(okAck.data.pins[0].status, 'acked')

  const compiled = await callTool('sitebrew_compile', { projectId, expectedRevision: 3, outputMode: 'static', acceptDefaultCandidate: true }, registry)
  assert.equal(compiled.ok, true)
  const prep = await callTool('sitebrew_deploy_prepare', { projectId, target: 'docker', visibility: 'local', expectedRevision: 4 }, registry)
  assert.equal(prep.ok, true)
  assert.ok(prep.data.preparedAt && prep.data.expiresAt)

  const mismatch = await callTool('sitebrew_deploy_execute', {
    projectId,
    approvalId: prep.data.approvalId,
    target: 'vercel',
    visibility: 'local',
    artifactHash: prep.data.artifactHash,
  }, registry)
  assert.equal(mismatch.blockers[0].code, 'APPROVAL_CONFIRMATION_MISMATCH')
}))

test('SB-05: safe-path cached root blocks descendant junctions, L2 validates real TSX syntax & cross-file exports, and SITEBREW_OFFLINE skips font waits', async (t) => withTemp(async (root) => {
  atomicWriteFileSafe(root, 'nested/a.txt', 'alpha')
  atomicWriteFileSafe(root, 'nested/b.txt', 'beta')
  assert.equal(readLocalInputFile('nested/b.txt', { root }).toString('utf8'), 'beta')
  const outside = join(root, '..', 'sb05-outside-' + Date.now())
  mkdirSync(outside, { recursive: true })
  try {
    symlinkSync(outside, join(root, 'nested', 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
    assert.throws(() => atomicWriteFileSafe(root, 'nested/escape/pwn.txt', 'no'), { code: 'UNSAFE_PATH', reason: 'link' })
  } finally {
    rmSync(outside, { recursive: true, force: true })
  }

  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  await callTool('sitebrew_compose_candidates', composeArgs(projectId), registry)
  const prep = prepareL2Revision({
    projectRoot: root,
    projectId,
    expectedRevision: 1,
    payload: { targetSectionId: 'hero', files: ['components/custom/hero.tsx', 'components/custom/helper.tsx'] },
    registry,
  })
  const [entry, helper] = prep.allowedPaths

  for (const badFiles of [
    { [entry]: "'use client'\nexport default function Bad() { const x = ; return <div>{x}</div> }" },
    { [entry]: "'use client'\nexport default function Bad() { return <button type=\"button\" type=\"button\">Hi</button> }" },
    { [entry]: "'use client'\nexport default 42" },
    {
      [entry]: "'use client'\nimport { Missing } from './helper'\nexport default function Bad() { return <div>{Missing}</div> }",
      [helper]: "export const Present = 'ok'",
    },
  ]) {
    await assert.rejects(
      verifyL2Revision({ projectRoot: root, projectId, expectedRevision: 1, payload: { l2SessionId: prep.l2SessionId, stagedFiles: badFiles }, registry }),
      { code: 'L2_UNSAFE_CODE' },
    )
  }

  const promoted = await verifyL2Revision({
    projectRoot: root,
    projectId,
    expectedRevision: 1,
    payload: {
      l2SessionId: prep.l2SessionId,
      stagedFiles: {
        [entry]: "'use client'\nimport { Label } from './helper'\nexport default function Good() { return <div><h1>{Label}</h1></div> }",
        [helper]: "export const Label: string = 'Workshop Hours'",
      },
    },
    registry,
  })
  assert.equal(promoted.ok, true)
  assert.equal(promoted.mode, 'react-client')

  const chromePath = runPreflight().data.browser.path
  if (chromePath) {
    const html = '<!doctype html><html lang="en"><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"><style>body{margin:0}button{width:48px;height:48px}</style></head><body><main><h1>Offline Check</h1><button>Go</button></main></body></html>'
    const report = await runBrowserSmoke({
      chromePath,
      htmlByViewport: { 1440: html, 768: html, 375: html },
      env: { ...process.env, SITEBREW_OFFLINE: '1' },
    })
    assert.equal(report.status, 'pass', JSON.stringify(report))
  } else {
    t.diagnostic('Chrome binary not detected; offline smoke covered via unit policy check')
  }
}))
