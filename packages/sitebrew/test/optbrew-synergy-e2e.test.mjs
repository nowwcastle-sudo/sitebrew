import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { callTool } from '../src/cli/facade.mjs'
import { projectRegistry } from '../src/core/project.mjs'
import { withTemp } from './helpers.mjs'

const execFileAsync = promisify(execFile)

const OPTBREW_CANDIDATES = [
  fileURLToPath(new URL('../../../../optbrew', import.meta.url)),
  'D:\\work\\optbrew',
]

const optbrewRoot = OPTBREW_CANDIDATES.find((dir) =>
  existsSync(join(dir, 'src', 'pipeline.mjs')) &&
  existsSync(join(dir, 'lib', 'cli.mjs')) &&
  existsSync(join(dir, 'bin', 'optbrew.mjs')))

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
}

function createStaticPreviewTransport(host, previewDir) {
  return {
    kind: 'direct',
    timeoutMs: 2000,
    maxRedirects: 3,
    async request(url, peer) {
      assert.equal(url.hostname, host)
      assert.equal(peer.address, '1.1.1.1')
      const pathname = decodeURIComponent(url.pathname)
      const rel = pathname === '/'
        ? 'index.html'
        : pathname.replace(/^\/+/, '') + (extname(pathname) ? '' : '.html')
      const filePath = join(previewDir, rel)
      if (!existsSync(filePath)) {
        return { status: 404, headers: { 'content-type': 'text/plain' }, body: Buffer.from('Not found') }
      }
      const body = readFileSync(filePath)
      const type = MIME_BY_EXT[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
      return { status: 200, headers: { 'content-type': type }, body }
    },
  }
}

function buildKoreanBusinessInput(projectId) {
  return {
    projectId,
    brief: {
      brand: { name: '솔빛 로스터리' },
    },
    contentCore: {
      locale: 'ko',
      siteUrl: 'https://solbit.invalid',
      headline: '매일 아침 직접 볶는 스페셜티 커피',
      subheadline: '서울 마포구 양화로 120에서 만나는 싱글 오리진 핸드드립 로스터리',
      pages: [
        {
          id: 'home',
          route: '/',
          title: '솔빛 로스터리 — 스페셜티 커피',
          description: '서울 마포구 양화로 120에 위치한 솔빛 로스터리의 스페셜티 커피, 원두, 운영시간 안내입니다.',
          sectionIds: ['hero', 'highlights', 'about'],
        },
        {
          id: 'services',
          route: '/services',
          title: '원두와 브루잉 메뉴 · 솔빛 로스터리',
          description: '솔빛 로스터리의 싱글 오리진 핸드드립 메뉴, 원두 소매 및 브루잉 클래스 안내입니다.',
          sectionIds: ['services-hero', 'services-list'],
        },
        {
          id: 'contact',
          route: '/contact',
          title: '오시는 길과 문의 · 솔빛 로스터리',
          description: '솔빛 로스터리 매장 위치, 전화번호, 영업시간 및 카카오톡·네이버 톡톡 문의 안내입니다.',
          sectionIds: ['contact-hero', 'contact-info'],
        },
      ],
      sections: {
        hero: {
          id: 'hero',
          kind: 'block',
          componentId: 'hero/band',
          props: {
            headline: '매일 아침 직접 볶는 스페셜티 커피',
            subheadline: '서울 마포구 양화로 120에서 소량 직화 로스팅 원두를 내립니다.',
            ctaLabel: '메뉴 보기',
            ctaHref: '/services',
          },
          assetIds: ['roastery'],
          factRefs: ['hours'],
        },
        highlights: {
          id: 'highlights',
          kind: 'block',
          componentId: 'features/cards-grid',
          props: {
            title: '솔빛 로스터리 특징',
            items: [
              { title: '소량 직화 로스팅', description: '매주 선별한 생두를 소량씩 로스팅해 신선도를 지킵니다.' },
              { title: '맞춤 핸드드립 추출', description: '산지 특성에 맞는 물 온도와 분쇄도로 추출합니다.' },
            ],
          },
          assetIds: [],
          factRefs: [],
        },
        about: {
          id: 'about',
          kind: 'block',
          componentId: 'content/editorial',
          props: {
            title: '매장 안내',
            body: '솔빛 로스터리는 서울특별시 마포구 양화로 120, 1층에 자리한 동네 스페셜티 커피 공간입니다. 매일 09:00-20:00 동안 매장을 운영하며 전화 02-555-0192 또는 공식 채널로 문의를 받습니다.',
          },
          assetIds: [],
          factRefs: ['address', 'phone', 'hours'],
        },
        'services-hero': {
          id: 'services-hero',
          kind: 'block',
          componentId: 'hero',
          props: {
            headline: '원두와 브루잉 메뉴',
            subheadline: '매장에서 내리는 싱글 오리진 커피와 홀빈 원두 라인업입니다.',
            ctaLabel: '오시는 길',
            ctaHref: '/contact',
          },
          assetIds: [],
          factRefs: [],
        },
        'services-list': {
          id: 'services-list',
          kind: 'block',
          componentId: 'features/cards-grid',
          props: {
            title: '주요 메뉴 및 원두',
            items: [
              { title: '싱글 오리진 핸드드립', description: '산미와 단맛의 균형을 살린 브루잉 커피입니다.' },
              { title: '홀빈 원두 패키지', description: '200g 단위로 원두 또는 분쇄 형태로 제공합니다.' },
            ],
          },
          assetIds: [],
          factRefs: [],
        },
        'contact-hero': {
          id: 'contact-hero',
          kind: 'block',
          componentId: 'hero',
          props: {
            headline: '오시는 길과 문의',
            subheadline: '방문 전 매장 운영시간과 실시간 상담 채널을 확인해 주세요.',
            ctaLabel: '전화 문의',
            ctaHref: 'tel:025550192',
          },
          assetIds: [],
          factRefs: [],
        },
        'contact-info': {
          id: 'contact-info',
          kind: 'block',
          componentId: 'contact/split-form',
          props: {
            title: '연락처 및 운영시간',
          },
          assetIds: [],
          factRefs: ['address', 'phone', 'email', 'hours'],
        },
      },
      assets: {
        roastery: {
          id: 'roastery',
          slotType: 'real-required',
          source: 'user-file',
          path: 'photos/roastery.svg',
          alt: '솔빛 로스터리 매장 전경',
          previewOnly: false,
        },
      },
      verifiedFacts: {
        address: '서울특별시 마포구 양화로 120, 1층',
        phone: '02-555-0192',
        email: 'hello@solbit.invalid',
        hours: '09:00-20:00',
        'social-instagram': 'https://instagram.com/solbit_roastery',
        'kakao-channel': 'https://pf.kakao.com/_solbit',
        'naver-place': 'https://naver.me/SolbitPlace',
        'naver-talk': 'https://talk.naver.com/ct/solbit',
      },
      forms: {
        contactLink: { type: 'tel', value: '02-555-0192' },
      },
    },
    deltas: {
      b: { copyDelta: { headline: '한 잔의 여운을 볶는 동네 로스터리' } },
    },
    runBrowserSmoke: false,
  }
}

function assertCheckPassed(observations, checkId, label) {
  const rows = observations.filter((row) => row.check_id === checkId)
  assert.ok(rows.length > 0, `${label}: expected check ${checkId} to be present`)
  assert.ok(rows.every((row) => row.status === 'pass'),
    `${label}: expected all ${checkId} rows to pass, got ${JSON.stringify(rows)}`)
}

test('cross-repo E2E synergy: sitebrew compile -> optbrew static preview CLI & public https audit pass with 0 P0/P1', async (t) => {
  if (!optbrewRoot) {
    t.skip('Sibling optbrew repository not found')
    return
  }

  const [{ runAuditPipeline }, { main: runOptbrewCli }] = await Promise.all([
    import(pathToFileURL(join(optbrewRoot, 'src', 'pipeline.mjs')).href),
    import(pathToFileURL(join(optbrewRoot, 'lib', 'cli.mjs')).href),
  ])
  const optbrewBin = join(optbrewRoot, 'bin', 'optbrew.mjs')

  await withTemp(async (root) => {
    mkdirSync(join(root, 'photos'), { recursive: true })
    writeFileSync(
      join(root, 'photos', 'roastery.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#2b2118"/></svg>\n',
      'utf8',
    )

    // 1. Construct real Korean local business site via preflight -> compose_candidates -> compile
    const preflight = await callTool('sitebrew_preflight', { projectDir: root, checkBrowser: false }, projectRegistry)
    assert.equal(preflight.ok, true, preflight.summary)
    const { projectId } = preflight.data

    const composed = await callTool('sitebrew_compose_candidates', buildKoreanBusinessInput(projectId), projectRegistry)
    assert.equal(composed.ok, true, `${composed.summary} ${JSON.stringify(composed.blockers)}`)
    assert.equal(composed.data.truthGate.ok, true, JSON.stringify(composed.data.truthGate))

    const compiled = await callTool('sitebrew_compile', {
      projectId,
      expectedRevision: composed.data.revision,
      outputMode: 'static',
      siteUrl: 'https://solbit.invalid',
      acceptDefaultCandidate: true,
    }, projectRegistry)
    assert.equal(compiled.ok, true, `${compiled.summary} ${JSON.stringify(compiled.blockers)}`)
    assert.equal(compiled.data.truthGate.ok, true, JSON.stringify(compiled.data.truthGate))

    const manifest = JSON.parse(await readFile(join(root, '.sitebrew', 'project.json'), 'utf8'))
    assert.equal(manifest.handoff?.optbrew?.siteDir, '.')
    assert.equal(manifest.handoff?.optbrew?.readyForAudit, true)
    assert.equal(manifest.handoff?.optbrew?.truthGatePassed, true)

    const previewDir = join(root, '.sitebrew', 'static-preview')
    for (const rel of ['index.html', 'services.html', 'contact.html', 'robots.txt', 'sitemap.xml', 'styles.css', 'og-card.svg']) {
      assert.ok(existsSync(join(previewDir, rel)), `Expected static preview artifact: ${rel}`)
    }

    // 2(a). Zero-Config Static Preview via real optbrew CLI subprocess
    const cliOutDir = join(root, 'optbrew-static-cli')
    const cliExec = await execFileAsync(process.execPath, [
      optbrewBin, 'preview', '--dir', root, '--static-preview', '--out', cliOutDir, '--json',
    ], { cwd: root })
    const cliReceipt = JSON.parse(cliExec.stdout)
    assert.equal(cliReceipt.exit_code, 0)
    assert.ok(existsSync(cliReceipt.reports.json))
    assert.ok(existsSync(cliReceipt.reports.fixes))

    const staticReport = JSON.parse(await readFile(cliReceipt.reports.json, 'utf8'))
    assert.equal(staticReport.p0_fail_count, 0, JSON.stringify(staticReport.clusters))
    assert.equal(staticReport.p1_fail_count, 0, JSON.stringify(staticReport.clusters))
    assert.equal(staticReport.target.lang, 'ko')
    assert.equal(staticReport.target.preview_source, 'static_files')
    assert.deepEqual(staticReport.normalized_urls, [
      'https://static-preview.invalid/',
      'https://static-preview.invalid/contact',
      'https://static-preview.invalid/services',
    ])

    const staticChecks = [
      'title-present-unique',
      'meta-description-valid',
      'naver-og-complete',
      'naver-channels-marked',
      'jsonld-valid-truth',
      'heading-h1-structure',
      'images-alt-present',
      'html-lang-declared',
      'ai-snippet-allowed',
      'mobile-viewport',
      'facts-consistency',
    ]
    for (const checkId of staticChecks) {
      assertCheckPassed(staticReport.comparison_observations, checkId, 'static-preview CLI')
    }

    // Also verify runCli + runAuditPipeline staticPreview + sitebrew project root source-map/fixes.md
    let cliStdout = ''
    let cliStderr = ''
    const runCliOut = join(root, 'optbrew-static-runcli')
    const runCliCode = await runOptbrewCli([
      'preview', '--dir', root, '--static-preview', '--out', runCliOut, '--json',
    ], {
      cwd: root,
      stdout: { write: (text) => { cliStdout += text } },
      stderr: { write: (text) => { cliStderr += text } },
    })
    assert.equal(runCliCode, 0, cliStderr)
    const runCliReceipt = JSON.parse(cliStdout)
    assert.equal(runCliReceipt.exit_code, 0)

    const pipelineStaticReceipt = await runAuditPipeline({
      preset: 'preview',
      dir: root,
      repo: root,
      staticPreview: true,
      cwd: root,
      out: 'optbrew-static-pipeline',
    })
    assert.equal(pipelineStaticReceipt.exit_code, 0)
    const pipelineStaticReport = JSON.parse(await readFile(pipelineStaticReceipt.reports.json, 'utf8'))
    assert.equal(pipelineStaticReport.p0_fail_count, 0)
    assert.equal(pipelineStaticReport.p1_fail_count, 0)
    assert.ok(pipelineStaticReport.suggested_config)
    assert.ok(pipelineStaticReport.suggested_config.inferred_facts?.phone || pipelineStaticReport.suggested_config.inferred_facts?.name)
    const staticFixesMd = await readFile(pipelineStaticReceipt.reports.fixes, 'utf8')
    assert.ok(staticFixesMd.length > 0)

    // Zero-config local preview (without --static-preview) also surfaces sitebrew_handoff.readyForAudit === true
    const handoffPreviewReceipt = await runAuditPipeline({
      preset: 'preview',
      dir: root,
      noRender: true,
      cwd: root,
      out: 'optbrew-handoff-preview',
    })
    assert.equal(handoffPreviewReceipt.exit_code, 0)
    const handoffPreviewReport = JSON.parse(await readFile(handoffPreviewReceipt.reports.json, 'utf8'))
    assert.equal(handoffPreviewReport.p0_fail_count, 0)
    assert.equal(handoffPreviewReport.sitebrew_handoff?.readyForAudit, true)
    assert.equal(handoffPreviewReport.sitebrew_handoff?.truthGatePassed, true)

    // 2(b). Full Public Audit via In-Process https:// Loopback Transport
    const publicReceipt = await runAuditPipeline({
      preset: 'audit',
      url: 'https://solbit.invalid/',
      cwd: root,
      repo: root,
      noRender: true,
      out: 'optbrew-public-audit',
      resolve: async () => ['1.1.1.1'],
      transport: createStaticPreviewTransport('solbit.invalid', previewDir),
    })
    assert.equal(publicReceipt.exit_code, 0)
    assert.ok(existsSync(publicReceipt.reports.json))
    assert.ok(existsSync(publicReceipt.reports.fixes))

    const publicReport = JSON.parse(await readFile(publicReceipt.reports.json, 'utf8'))
    assert.equal(publicReport.p0_fail_count, 0, JSON.stringify(publicReport.clusters))
    assert.equal(publicReport.p1_fail_count, 0, JSON.stringify(publicReport.clusters))
    assert.equal(publicReport.sitebrew_handoff?.readyForAudit, true)
    assert.equal(publicReport.sitebrew_handoff?.truthGatePassed, true)
    assert.ok(publicReport.suggested_config?.url === 'https://solbit.invalid/')
    const publicFixesMd = await readFile(publicReceipt.reports.fixes, 'utf8')
    assert.ok(publicFixesMd.length > 0)

    const publicChecks = [
      ...staticChecks,
      'internal-links-healthy',
      'http-status-ok',
      'https-secure',
      'canonical-consistent',
      'robots-allow-google',
      'robots-allow-naver',
      'robots-allow-ai-search',
      'robots-has-sitemap',
    ]
    for (const checkId of publicChecks) {
      assertCheckPassed(publicReport.comparison_observations, checkId, 'public https audit')
    }

    t.diagnostic(
      `[SYNERGY E2E] static_p0=${staticReport.p0_fail_count} static_p1=${staticReport.p1_fail_count} static_clusters=${staticReport.clusters.length} ` +
      `static_tech=${staticReport.planes.plane1_technical.score} static_checks=${staticReport.comparison_observations.length} ` +
      `public_p0=${publicReport.p0_fail_count} public_p1=${publicReport.p1_fail_count} public_clusters=${publicReport.clusters.length} ` +
      `public_tech=${publicReport.planes.plane1_technical.score} public_checks=${publicReport.comparison_observations.length} ` +
      `readyForAudit=${publicReport.sitebrew_handoff?.readyForAudit}`,
    )
  })
})
