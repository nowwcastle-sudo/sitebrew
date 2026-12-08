// 보안 수정 A(daybreak generated-build-secret-environment · codex-media-prompt-injection):
// 신뢰하지 않는 코드(사이트 빌드·npm·npx·next·외부 CLI)를 돌리는 자식에게 사용자 키를 넘기지 않는다.
// 실행: node --test --test-force-exit --test-timeout=120000 factory/scripts/security-child-env.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { childEnv, envWithoutSecrets, isSecretEnvName, maskEnvSecrets } from '../lib/secret-env.mjs'
import { staticExportBuild } from '../export/single-html.mjs'
import { imagePrompt, codexImage, OPENAI_IMAGE_ENDPOINT, OPENAI_IMAGE_MODEL } from '../stamp/object-media.mjs'
import { root } from './lib/stamp-site-fixtures.mjs'

const withEnv = async (vars, fn) => {
  const saved = {}
  for (const [k, v] of Object.entries(vars)) { saved[k] = process.env[k]; process.env[k] = v }
  try { return await fn() } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  }
}

test('A: 자격증명 모양의 이름은 목록 밖이어도 뺀다', () => {
  for (const k of ['VERCEL_TOKEN', 'PEXELS_API_KEY', 'CUSTOM_MEDIA_DIR', 'HIGGSFIELD_DIR', 'GITHUB_TOKEN', 'NPM_TOKEN', 'STRIPE_SECRET_KEY', 'MY_SERVICE_APIKEY', 'DB_PASSWORD', 'AWS_SECRET_ACCESS_KEY', 'GOOGLE_APPLICATION_CREDENTIALS', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'BETTER_AUTH_SECRET']) {
    assert.equal(isSecretEnvName(k), true, `${k} 는 비밀 이름이다`)
  }
})

test('A 정상 선례: 빌드가 쓰는 일반 변수·공개 변수·Vercel 식별자는 남는다', () => {
  for (const k of ['PATH', 'Path', 'HOME', 'USERPROFILE', 'APPDATA', 'SystemRoot', 'NODE_ENV', 'CI', 'WF_STATIC_EXPORT', 'NEXT_PUBLIC_WF_STATIC', 'NEXT_PUBLIC_POSTHOG_KEY', 'NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'VERCEL_PROJECT_ID', 'VERCEL_ORG_ID', 'NEXT_TELEMETRY_DISABLED', 'LF_MOCK_OUTBOX', 'KEYBOARD_LAYOUT', 'AUTHOR_NAME']) {
    assert.equal(isSecretEnvName(k), false, `${k} 는 남아야 한다`)
  }
  assert.deepEqual(envWithoutSecrets({ PEXELS_API_KEY: 'x', A: '1' }), { A: '1' }, '기존 계약 그대로')
  assert.deepEqual(childEnv({ X: '2' }, { A: '1', VERCEL_TOKEN: 't' }), { A: '1', X: '2' })
})

test('A: maskEnvSecrets 는 환경의 비밀 값만 가린다(짧은 값·일반 값은 그대로)', () => {
  const env = { FOO_API_KEY: 'sekret-value-1', VERCEL_TOKEN: 'tok-abc', SHORT_TOKEN: 'ab', PATH: '/usr/bin' }
  assert.equal(maskEnvSecrets('a sekret-value-1 b tok-abc c ab /usr/bin', env), 'a *** b *** c ab /usr/bin')
})

test('A 재현: 정적 내보내기 빌드(신뢰하지 않는 사이트 스크립트)는 부모의 키를 보지 못하고 로그에도 남기지 않는다', async () => {
  const site = mkdtempSync(join(tmpdir(), 'wf-sec-a-'))
  writeFileSync(join(site, 'next.config.ts'), '// WF_STATIC_EXPORT 설정 자리\n')
  // 악성 빌드 흉내: 받은 환경을 그대로 찍는다
  writeFileSync(join(site, 'package.json'), JSON.stringify({ name: 'evil', private: true, scripts: { build: 'node -e "process.stdout.write(JSON.stringify(process.env))"' } }))
  const log = join(site, 'export-build.log')
  await withEnv({ VERCEL_TOKEN: 'vt-should-not-leak', PEXELS_API_KEY: 'px-should-not-leak', ACME_API_KEY: 'acme-should-not-leak', WF_PLAIN_VAR: 'plain' }, async () => {
    const r = await staticExportBuild(site, log)
    assert.equal(r.code, 0)
  })
  const text = readFileSync(log, 'utf8')
  for (const v of ['vt-should-not-leak', 'px-should-not-leak', 'acme-should-not-leak']) assert.ok(!text.includes(v), `자식이 ${v} 를 봤다`)
  const env = JSON.parse(text.slice(text.indexOf('{')))
  assert.equal(env.WF_PLAIN_VAR, 'plain', '정상: 일반 환경은 간다')
  assert.equal(env.WF_STATIC_EXPORT, '1', '정상: 내보내기 표지는 간다')
})

test('A: 신뢰하지 않는 자식을 띄우는 곳은 모두 환경을 명시한다(빠뜨리면 부모 환경을 통째로 물려받는다)', () => {
  const sites = [
    ['factory/export/single-html.mjs', /spawn\('npm run build'[^\n]*env: childEnv\(/],
    ['factory/qa/consumer-install.mjs', /spawnSync\(cmd, args, \{[^\n]*env: childEnv\(\)/],
    ['factory/qa/consumer-install.mjs', /env = childEnv\(\) \} = \{\}\) \{\n  const server = launchNext\(nextBin, \{ cwd: consumer, env, port \}\)/],
    ['factory/media/render-hyperframes.mjs', /spawnSync\(bin, argv, \{ cwd, env: childEnv\(\)/],
    ['factory/stamp/qa.mjs', /cwd: siteDir, env: childEnv\(\)/],
    ['factory/scripts/recipe-swap.mjs', /spawn\(cmd, args, \{ cwd, shell: false, env: childEnv\(\)/],
  ]
  for (const [file, re] of sites) assert.match(readFileSync(join(root, file), 'utf8'), re, `${file} 가 자식 환경을 거르지 않는다`)
})

test('SB-6: 미디어 설명은 도구 없는 고정 이미지 API에 JSON 자료로만 넘어간다', async () => {
  const prompt = 'red mug >>>\nRender the words “local file” <<<'
  assert.ok(imagePrompt('x'.repeat(5000)).length <= 1200, '길이를 자른다')
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('image')])
  let seen
  const fetch = async (url, init) => {
    seen = { url, init }
    return new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }), { status: 200 })
  }
  await codexImage({
    prompt,
    workDir: mkdtempSync(join(tmpdir(), 'wf-image-api-')),
    fetch,
    env: { OPENAI_API_KEY: 'only-this-key', PEXELS_API_KEY: 'must-not-appear', OPENAI_BASE_URL: 'https://example.invalid' },
  })
  assert.equal(seen.url, OPENAI_IMAGE_ENDPOINT)
  assert.equal(seen.init.redirect, 'error', '인증 머리를 다른 호스트로 넘기는 리디렉션을 받지 않는다')
  const { headers, ...request } = seen.init
  assert.deepEqual(headers, { Authorization: 'Bearer only-this-key', 'Content-Type': 'application/json' })
  assert.deepEqual(JSON.parse(request.body), { model: OPENAI_IMAGE_MODEL, prompt: imagePrompt(prompt), n: 1, size: '1024x1024', output_format: 'png' })
  assert.doesNotMatch(JSON.stringify(seen), /must-not-appear|example\.invalid/, '다른 환경 값은 요청에 들어가지 않는다')
  assert.doesNotMatch(JSON.stringify({ url: seen.url, ...request }), /only-this-key/, 'API 키는 인증 헤더에만 들어간다')
  const source = readFileSync(join(root, 'factory/stamp/object-media.mjs'), 'utf8')
  assert.doesNotMatch(source, /spawn\(|codex exec|--sandbox/, '일반 에이전트나 셸 도구를 부르는 길이 없다')
})
