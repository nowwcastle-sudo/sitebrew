// FV1 3D-GEN — 3D 오브젝트 히어로(object-3d-orbit): 이미지에서 시작하는 3D · 다른 사용자용 대체 순서 · 재료 도구.
//   대체 순서(위가 좋은 쪽): 모델(GLB) → 원본 이미지만(2.5D) → 포스터만 → 03 이 이 히어로를 고르지 않음. 기본 도형만으로 채우는 길은 대체가 아니다.
//   이 파일은 찍어내기 쪽(03 readiness · 05-media 오브젝트 칸 · 06 wireMedia · 전용 이미지 API 래퍼 · doctor 문구 · 예시 GLB 예산 · 문서)을 본다.
//   블록 렌더 네 갈래는 hero-new.test.mjs, 실제 그림은 factory/qa/object-3d-orbit.browser.test.mjs(Chrome).
// 실행: node --test --test-force-exit --test-timeout=120000 factory/scripts/object-3d-gen.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { mediaPlan, fetchMedia, REQUEST_FILE } from '../stamp/media.mjs'
import { wireMedia, modelSlotOf } from '../stamp/site-media.mjs'
import { applyObjectReadiness, objectMediaTools, objectRequests, codexImage, OPENAI_IMAGE_ENDPOINT, OPENAI_IMAGE_MAX_BYTES, OPENAI_IMAGE_MODEL, OBJECT_HERO_BLOCK, GLB_BUDGET } from '../stamp/object-media.mjs'
import { runDoctor, formatResult } from '../doctor.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')
const sharp = createRequire(join(ROOT, 'package.json'))('sharp')
const cand = { id: 'a', slot: 'safe', source: 'library', recipe: 'r5-celadon' }

const glb = (binBytes = 0) => {
  const json = Buffer.from('{"asset":{"version":"2.0"}} ')
  const binLength = Math.ceil(binBytes / 4) * 4
  const out = Buffer.alloc(12 + 8 + json.length + (binLength ? 8 + binLength : 0))
  out.write('glTF', 0, 'latin1'); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(json.length, 12); out.writeUInt32LE(0x4e4f534a, 16); json.copy(out, 20)
  if (binLength) { const at = 20 + json.length; out.writeUInt32LE(binLength, at); out.writeUInt32LE(0x004e4942, at + 4) }
  return out
}

const arch = (source) => ({ id: 'landing', pages: [{ id: 'home', route: '/', sections: [{ kind: 'hero', imageSlots: [{ id: 'hero-visual', aspect: '4:3', source }] }] }] })
const MEDIA = { [OBJECT_HERO_BLOCK]: ['scene3d', 'image'] }
const mediaOf = (b) => MEDIA[b] ?? []
const V = { 'home/hero': OBJECT_HERO_BLOCK }
const plan = (source, media = {}) => mediaPlan(arch(source), { locale: 'ko', media }, cand, { variants: V, mediaOf })

async function folder() {
  const dir = await mkdtemp(join(tmpdir(), 'fv1-3dgen-'))
  const hf = join(dir, 'hf'), out = join(dir, 'out')
  await mkdir(hf, { recursive: true })
  await mkdir(out, { recursive: true })
  const img = join(hf, 'obj.png')
  await sharp({ create: { width: 1024, height: 768, channels: 3, background: { r: 40, g: 80, b: 170 } } }).png().toFile(img)
  await writeFile(join(hf, 'obj.glb'), glb(2000))
  await writeFile(join(hf, 'credits.json'), JSON.stringify([
    { file: 'obj.png', job: 'job-img', model: 'gpt_image_2_5', credits: 0.25, slot: 'home/hero/hero-visual', created: '2026-10-11' },
    { file: 'obj.glb', job: 'job-3d', model: 'image_to_3d', credits: 30, slot: 'home/hero/hero-visual', created: '2026-10-11' },
  ]))
  return { dir, hf, out }
}

// ── 03: 재료가 없는 사용자는 이 히어로를 못 채운다 ────────────────────────────────────────────────────
test('03 readiness: 재료(Higgsfield 폴더·전용 이미지 API)가 하나도 없으면 3D 히어로는 「못 채움(2)」이고 다른 블록은 그대로다', async () => {
  const none = await objectMediaTools({ env: {}, exists: () => false })
  assert.deepEqual(none, { higgsfield: false, codex: false, any: false })
  const base = new Map([[OBJECT_HERO_BLOCK, 0], ['block-hero-other', 0], ['block-hero-x', 1]])
  const out = applyObjectReadiness(base, none)
  assert.equal(out.get(OBJECT_HERO_BLOCK), 2)
  assert.equal(out.get('block-hero-other'), 0)
  assert.equal(out.get('block-hero-x'), 1)
  assert.equal(base.get(OBJECT_HERO_BLOCK), 0, '받은 표는 바꾸지 않는다')
  // 양성 대조: 폴더가 있으면 그대로
  const hf = await objectMediaTools({ env: { CUSTOM_MEDIA_DIR: 'X:/hf' }, exists: () => true })
  assert.equal(hf.higgsfield, true)
  assert.equal(applyObjectReadiness(base, hf).get(OBJECT_HERO_BLOCK), 0)
})

test('03 readiness: 전용 이미지 API는 WF_CODEX_IMAGES=1 과 OPENAI_API_KEY 가 모두 있을 때만 재료다', async () => {
  assert.equal((await objectMediaTools({ env: { WF_CODEX_IMAGES: '1', OPENAI_API_KEY: 'sk-test' }, exists: () => false })).codex, true)
  assert.equal((await objectMediaTools({ env: { OPENAI_API_KEY: 'sk-test' }, exists: () => false })).codex, false, '스위치가 없으면 키가 있어도 쓰지 않는다')
  assert.equal((await objectMediaTools({ env: { WF_CODEX_IMAGES: '1' }, exists: () => false })).codex, false, '스위치만 켜고 API 키가 없으면 재료가 아니다')
  assert.equal((await objectMediaTools({ env: { WF_CODEX_IMAGES: '1', OPENAI_API_KEY: ' \t' }, exists: () => false })).codex, false, '공백만 있는 API 키는 사용할 수 없다')
})

// ── 05: 오브젝트 칸 계획 ───────────────────────────────────────────────────────────────────────────
test('05 plan: scene3d 를 선언한 블록의 첫 이미지 칸이 오브젝트 칸이다 — 스톡(Pexels)으로 채우지 않는다', () => {
  for (const source of ['generated-ok', 'stock-ok']) {
    const [row, ...rest] = plan(source)
    assert.equal(rest.length, 0)
    assert.equal(row.source, 'object3d', `${source} 칸도 제3자 사진에서 만든 3D 파생물을 피한다`)
    assert.equal(row.realRequired, false)
  }
  // 변형표 없음·scene3d 없는 블록은 예전 계획 그대로
  assert.equal(mediaPlan(arch('generated-ok'), { locale: 'ko' }, cand)[0].source, 'higgsfield')
  assert.equal(mediaPlan(arch('stock-ok'), { locale: 'ko' }, cand, { variants: { 'home/hero': 'block-hero-old' }, mediaOf })[0].source, 'pexels')
})

test('05 plan: 판매 대상(real-required)은 대표의 실제 사진이 있어야 한다 — 없으면 자리 표시, 있으면 그 사진에서', () => {
  assert.deepEqual(plan('real-required').map((r) => r.source), ['placeholder'])
  const row = plan('real-required', { 'home/hero/hero-visual': { file: 'owner-photo', model: 'owner-model' } })[0]
  assert.deepEqual([row.source, row.file, row.model, row.modelSource, row.realRequired], ['object3d', 'owner-photo', 'owner-model', 'owner', true])
})

// ── 05: 받기 ───────────────────────────────────────────────────────────────────────────────────────
test('05 fetch: 이미지와 GLB 가 모두 있으면 모델 자산(kind model) — GLB 를 복사하고 출처 줄이 이미지·모델 둘, 요청 파일은 없다', async () => {
  const { hf, out } = await folder()
  const p = plan('generated-ok', { 'home/hero/hero-visual': { higgsfield: 'obj.png', higgsfieldModel: 'obj.glb' } })
  const r = await fetchMedia(p, out, { higgsfieldDir: hf, now: () => '2026-10-11T00:00:00.000Z' })
  assert.equal(r.manifest.assets.length, 1)
  const a = r.manifest.assets[0]
  assert.equal(a.kind, 'model')
  assert.equal(a.source, 'higgsfield')
  assert.equal(a.model.glb, 'r5-celadon/home.hero.hero-visual.glb')
  assert.ok(existsSync(join(out, a.model.glb)) && statSync(join(out, a.model.glb)).size === a.model.bytes)
  assert.ok(a.files.some((f) => f.role === 'glb' && f.bytes <= GLB_BUDGET))
  assert.deepEqual(r.credits.map((c) => c.file.endsWith('.glb')), [false, true])
  assert.deepEqual(r.credits.map((c) => c.url), ['higgsfield:job/job-img', 'higgsfield:job/job-3d'])
  assert.equal(r.requests.length, 0)
  assert.equal(r.manifest.placeholders.length, 0)
  assert.equal(existsSync(join(out, REQUEST_FILE)), false)
})

test('05 fetch: 큰 GLB 는 줄이는 도구를 거친다 · 줄여도 예산을 넘으면 던진다', async () => {
  const { hf, out } = await folder()
  await writeFile(join(hf, 'obj.glb'), glb(GLB_BUDGET + 10))
  const p = plan('generated-ok', { 'home/hero/hero-visual': { higgsfield: 'obj.png', higgsfieldModel: 'obj.glb' } })
  let called = 0
  const ok = async (a, b) => { called++; await writeFile(b, glb(899_944)) }
  const r = await fetchMedia(p, out, { higgsfieldDir: hf, optimizeGlb: ok })
  assert.equal(called, 1)
  assert.equal(r.manifest.assets[0].model.bytes, 900_000)
  const { out: out2 } = await folder()
  const huge = async (a, b) => { await writeFile(b, glb(GLB_BUDGET)) }
  await assert.rejects(() => fetchMedia(p, out2, { higgsfieldDir: hf, optimizeGlb: huge }), /모델 파일을 쓸 수 없다/)
  const invalid = async (a, b) => { await writeFile(b, Buffer.from('glTF')) }
  await assert.rejects(() => fetchMedia(p, out2, { higgsfieldDir: hf, optimizeGlb: invalid }), /GLB 머리가 아니다/)
  assert.equal(existsSync(join(out2, r.manifest.assets[0].model.glb)), false)
})

test('05 fetch: 이미지만 있으면 2.5D 자산(kind image) + generate_3d 요청 한 줄 · 자리 표시 없음', async () => {
  const { hf, out } = await folder()
  const p = plan('generated-ok', { 'home/hero/hero-visual': { higgsfield: 'obj.png' } })
  const r = await fetchMedia(p, out, { higgsfieldDir: hf })
  assert.equal(r.manifest.assets[0].kind, 'image')
  assert.equal(r.manifest.placeholders.length, 0, '이미지가 있으니 2.5D 로 그려진다')
  assert.deepEqual(r.requests.map((x) => [x.step, x.tool]), [['generate_3d', 'generate_3d']])
  assert.equal(r.requests[0].from, 'obj.png')
  const file = JSON.parse(readFileSync(join(out, REQUEST_FILE), 'utf8'))
  assert.match(file.how, /generate_3d/)
  assert.match(file.how, /WF_CODEX_IMAGES=1/)
})

test('05 fetch: 아무것도 없으면 「이미지 생성 → generate_3d」 두 줄 요청 + 「이미지 준비 중」 틀 — 기본 도형으로 채우지 않는다', async () => {
  const { hf, out } = await folder()
  const r = await fetchMedia(plan('generated-ok'), out, { higgsfieldDir: hf, codexImages: false })
  assert.deepEqual(r.manifest.assets, [])
  assert.deepEqual(r.requests.map((x) => x.step), ['image', 'generate_3d'])
  assert.ok(r.requests[0].prompt.length > 20)
  assert.deepEqual(r.manifest.placeholders.map((x) => x.reason), ['generate-pending'])
  // 폴더 자체가 없는 사용자(키 없음)도 같다
  const r2 = await fetchMedia(plan('generated-ok'), (await folder()).out, { higgsfieldDir: null, codexImages: false })
  assert.deepEqual(r2.requests.map((x) => x.step), ['image', 'generate_3d'])
})

test('05 fetch: 전용 이미지 API는 켠 사용자(codexImages)에게만, 실사 필수 칸에는 쓰지 않는다 · 출처 줄에 약관 확인 필요', async () => {
  const { hf, out } = await folder()
  const made = []
  const codexImage = async ({ prompt, workDir }) => { made.push({ prompt, workDir }); return { file: join(hf, 'obj.png'), threadId: 't1' } }
  const on = await fetchMedia(plan('generated-ok'), out, { higgsfieldDir: null, codexImages: true, codexImage })
  assert.equal(made.length, 1)
  assert.equal(on.manifest.assets[0].source, 'codex')
  assert.equal(on.credits[0].source, 'codex')
  assert.match(on.credits[0].license, /약관 확인 필요/)
  assert.deepEqual(on.requests.map((x) => x.step), ['generate_3d'], '이미지는 생겼고 모델은 요청으로 남는다 — 그 칸은 2.5D')
  const off = await fetchMedia(plan('generated-ok'), (await folder()).out, { higgsfieldDir: null, codexImages: false, codexImage })
  assert.equal(made.length, 1, '스위치가 없으면 부르지 않는다')
  assert.deepEqual(off.requests.map((x) => x.step), ['image', 'generate_3d'])
  // real-required 칸: 계획 단계에서 자리 표시라 이미지 API가 불릴 길이 없다
  const real = await fetchMedia(plan('real-required'), (await folder()).out, { higgsfieldDir: null, codexImages: true, codexImage })
  assert.equal(made.length, 1)
  assert.deepEqual(real.manifest.placeholders.map((x) => x.reason), ['real-required'])
})

test('요청 줄 모양: 이미지가 있으면 generate_3d 한 줄, 없으면 이미지 → generate_3d 두 줄', () => {
  assert.deepEqual(objectRequests({ slot: 's', recipe: 'r', aspect: '4:3', prompt: 'p', haveImage: false }).map((x) => x.step), ['image', 'generate_3d'])
  assert.deepEqual(objectRequests({ slot: 's', recipe: 'r', aspect: '4:3', prompt: 'p', haveImage: true, imageFile: 'a.png' }).map((x) => [x.step, x.from]), [['generate_3d', 'a.png']])
})

// ── 06: 잇기 ───────────────────────────────────────────────────────────────────────────────────────
const modelAsset = { recipe: 'r5-celadon', slot: 'home/hero/hero-visual', kind: 'model', source: 'higgsfield', width: 960, height: 720, widths: [960, 480], model: { glb: 'r5-celadon/h.glb', bytes: 800_000 }, files: [{ file: 'r5-celadon/h-960.webp', w: 960, role: 'still-max' }, { file: 'r5-celadon/h-480.webp', w: 480 }, { file: 'r5-celadon/h.glb', role: 'glb' }] }
const wire = (asset, flags) => {
  const props = { copy: {} }
  const got = wireMedia({ props, sectionKey: 'home/hero', imageSlots: [{ id: 'hero-visual' }], assets: [asset], recipeId: 'r5-celadon', ...flags })
  return { props, got }
}

test('06 wireMedia: 모델 자산은 model(ModelSlot)로, 이미지만 있는 자산은 media(2.5D)로 잇는다 · model 칸이 없는 블록은 원본 이미지를 media 로', () => {
  const m = wire(modelAsset, { hasMediaProp: true, hasModelProp: true })
  assert.equal(m.props.model.src, '/media/r5-celadon/h.glb')
  assert.equal(m.props.model.source, 'generated-ok')
  assert.equal(m.props.model.poster.kind, 'image')
  assert.match(m.props.model.poster.src, /h-960\.webp$/)
  assert.equal('media' in m.props, false)
  const imgOnly = wire({ ...modelAsset, kind: 'image', model: undefined, files: modelAsset.files.slice(0, 2) }, { hasMediaProp: true, hasModelProp: true })
  assert.equal('model' in imgOnly.props, false)
  assert.match(imgOnly.props.media.src, /h-960\.webp$/)
  const noModelProp = wire(modelAsset, { hasMediaProp: true, hasModelProp: false })
  assert.match(noModelProp.props.media.src, /h-960\.webp$/)
  assert.equal(modelSlotOf({ ...modelAsset, source: 'brand' }).source, 'real-required', '대표 사진에서 만든 모델')
  assert.equal(wire(modelAsset, { hasMediaProp: false, hasModelProp: false }).got, null)
})

test('06 wireMedia: 미리보기 전용 자산은 보드 모드가 아니면 model 로도 잇지 않는다', () => {
  const pv = { ...modelAsset, previewOnly: true }
  assert.equal('model' in wire(pv, { hasMediaProp: true, hasModelProp: true }).props, false)
})

// ── 전용 이미지 API 래퍼 ────────────────────────────────────────────────────────────────────────────
test('이미지 API 래퍼: 고정 엔드포인트에 프롬프트를 JSON 자료로 보내고 PNG 한 장만 저장한다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'fv1-3dgen-openai-'))
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('image')])
  let seen
  const fetch = async (url, init) => {
    seen = { url, init }
    return new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }), { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'image-1' } })
  }
  const r = await codexImage({ prompt: '  a "quoted"\u0000brief with spaces  ', workDir: join(home, 'w'), fetch, env: { OPENAI_API_KEY: '  sk-test  ' } })
  assert.match(r.file, /openai-image\.png$/)
  assert.deepEqual(readFileSync(r.file), png)
  assert.equal(r.requestId, 'image-1')
  assert.equal(r.threadId, r.requestId)
  assert.equal(seen.url, OPENAI_IMAGE_ENDPOINT)
  assert.equal(seen.init.method, 'POST')
  assert.equal(seen.init.redirect, 'error')
  assert.equal(seen.init.headers.Authorization, 'Bearer sk-test')
  assert.deepEqual(JSON.parse(seen.init.body), { model: OPENAI_IMAGE_MODEL, prompt: 'a "quoted" brief with spaces', n: 1, size: '1024x1024', output_format: 'png' })
  await assert.rejects(() => codexImage({ prompt: 'x', workDir: join(home, 'w2'), fetch, env: {} }), /OPENAI_API_KEY/)
  await assert.rejects(() => codexImage({ prompt: 'x', workDir: join(home, 'w3'), fetch: async () => new Response('', { status: 401 }), env: { OPENAI_API_KEY: 'bad' } }), /HTTP 401/)
  await assert.rejects(() => codexImage({ prompt: 'x', workDir: join(home, 'w4'), fetch: async () => new Response('{"data":[]}', { status: 200 }), env: { OPENAI_API_KEY: 'sk-test' } }), /이미지 한 장/)
})

test('이미지 API 래퍼: 빈 설명은 전송하지 않고 네트워크 오류에 자격증명을 남기지 않는다', async (t) => {
  const workDir = await mkdtemp(join(tmpdir(), 'fv1-3dgen-openai-'))
  t.after(() => rm(workDir, { recursive: true, force: true }))
  const fetch = t.mock.fn(async () => { throw new Error('only-this-key') })
  const options = { workDir, fetch, env: { OPENAI_API_KEY: 'only-this-key' }, timeoutMs: 1000 }

  for (const prompt of [undefined, ' \u0000 ']) {
    await assert.rejects(() => codexImage({ ...options, prompt }), /이미지 설명이 비었다/)
  }
  assert.equal(fetch.mock.callCount(), 0)

  await assert.rejects(() => codexImage({ ...options, prompt: 'small red mug' }), {
    message: '도구 실패: OpenAI 이미지 API가 1초 안에 응답하지 않았다 — 네트워크를 확인한다',
  })
  assert.equal(fetch.mock.callCount(), 1)
})

test('이미지 API 래퍼: 형식이 틀리거나 용량을 넘는 응답은 파일로 저장하지 않는다', async (t) => {
  const workDir = await mkdtemp(join(tmpdir(), 'fv1-3dgen-openai-'))
  t.after(() => rm(workDir, { recursive: true, force: true }))
  const options = { workDir, prompt: 'small red mug', env: { OPENAI_API_KEY: 'sk-test' } }
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const oversizedPng = Buffer.alloc(OPENAI_IMAGE_MAX_BYTES + 1)
  pngSignature.copy(oversizedPng)

  await assert.rejects(() => codexImage({ ...options, fetch: async () => new Response('invalid JSON') }), /JSON이 아니다/)
  const cases = [
    [null, /이미지 한 장이 없다/],
    [{}, /이미지 한 장이 없다/],
    [{ data: [null] }, /이미지 한 장이 없다/],
    [{ data: [{ b64_json: '' }] }, /이미지 한 장이 없다/],
    [{ data: [{ b64_json: Buffer.from('not a PNG').toString('base64') }] }, /허용된 PNG 한 장이 아니다/],
    [{ data: [{ b64_json: oversizedPng.toString('base64') }] }, /허용된 PNG 한 장이 아니다/],
  ]
  for (const [payload, error] of cases) {
    await assert.rejects(() => codexImage({ ...options, fetch: async () => Response.json(payload) }), error)
  }
  assert.throws(() => readFileSync(join(workDir, 'openai-image.png')), { code: 'ENOENT' })

  const result = await codexImage({
    ...options,
    fetch: async () => Response.json({ data: [{ b64_json: pngSignature.toString('base64') }] }),
  })
  assert.deepEqual(result, { file: join(workDir, 'openai-image.png'), requestId: null, threadId: null })
})

// ── doctor ─────────────────────────────────────────────────────────────────────────────────────────
test('doctor: 재료가 없으면 ko·en 한 줄씩 알리고 통과(note) — 엄격 모드에서도 이 항목은 실패가 아니다', async () => {
  const deps = { env: {}, readSecret: () => null, isDir: () => false, exec: async () => ({ code: -1 }), fetch: async () => { throw new Error('no net') } }
  for (const strict of [false, true]) {
    const { results } = await runDoctor('stamp', { ...deps, strict })
    const r = results.find((x) => x.id === '3D_OBJECT_HERO')
    assert.ok(r, '3D_OBJECT_HERO 점검이 stamp 단계에 있다')
    assert.equal(r.ok, true)
    assert.equal(r.note, true)
    const lines = formatResult(r)
    assert.equal(lines.length, 2)
    assert.match(lines[0], /모델 대신 2\.5D\/포스터, 이미지도 없으면 이 히어로를 고르지 않는다/)
    assert.match(lines[1], /2\.5D\/poster instead of a model; with no image at all this hero is not chosen/)
  }
})

test('doctor: Higgsfield 폴더가 있거나 전용 이미지 API가 설정되면 note 가 없다', async () => {
  const base = { readSecret: () => null, fetch: async () => { throw new Error('no net') }, strict: false }
  const hf = await runDoctor('media', { ...base, env: { CUSTOM_MEDIA_DIR: 'X:/hf' }, isDir: () => true, exec: async () => ({ code: -1 }) })
  assert.equal(hf.results.find((x) => x.id === '3D_OBJECT_HERO').note, undefined)
  const cx = await runDoctor('media', { ...base, env: { WF_CODEX_IMAGES: '1', OPENAI_API_KEY: 'sk-test' }, isDir: () => false, exec: async () => ({ code: -1 }) })
  const r = cx.results.find((x) => x.id === '3D_OBJECT_HERO')
  assert.equal(r.note, undefined)
  assert.match(r.message, /OpenAI 이미지 API/)
  const cxBad = await runDoctor('media', { ...base, env: { WF_CODEX_IMAGES: '1' }, isDir: () => false, exec: async () => ({ code: 0 }) })
  assert.equal(cxBad.results.find((x) => x.id === '3D_OBJECT_HERO').note, true, '스위치만 켜고 API 키가 없으면 알린다')
  const cxBlank = await runDoctor('media', { ...base, env: { WF_CODEX_IMAGES: '1', OPENAI_API_KEY: ' \t' }, isDir: () => false, exec: async () => ({ code: 0 }) })
  assert.equal(cxBlank.results.find((x) => x.id === '3D_OBJECT_HERO').note, true, '공백만 있는 API 키로 켜면 알린다')
})

// ── 예시 자산 · 문서 ───────────────────────────────────────────────────────────────────────────────
test('음성 대조: 블록과 예시에 라이브러리 기본 도형 장면 코드·문구가 없다', () => {
  const src = read('registry/factory/blocks/hero/object-3d-orbit.tsx') + read('registry/factory/blocks/hero/object-3d-orbit.fixture.ts')
  assert.doesNotMatch(src, /TorusKnotGeometry|IcosahedronGeometry|TorusGeometry|OctahedronGeometry|BoxGeometry|SphereGeometry|flatShading|copy\.objects|objects\?:/)
  assert.doesNotMatch(src, /유리/, '예시 문구가 유리 소품이 아니라 도자 오브제에 맞는다')
  assert.match(src, /GLTFLoader/)
  assert.match(src, /RoomEnvironment/)
  assert.match(src, /ACESFilmicToneMapping/)
  assert.match(src, /ShadowMaterial/)
  // 양성 대조: 이 검사가 도형 코드를 실제로 잡는다
  assert.match('new THREE.TorusKnotGeometry(0.9, 0.3, 160, 24)', /TorusKnotGeometry/)
})

test('문서: 공개 규칙·약관 확인 항목·갈래 안내가 같은 사실을 말한다', () => {
  const rules = read('docs/rules/factory-rules.md')
  assert.match(rules, /3D 오브젝트는 이미지에서 시작/)
  assert.match(rules, /모델 없음 → 원본 이미지 \+ 깊이 시차\(2\.5D\) → 포스터만 → 이 히어로를 고르지 않음/)
  // (public export: docs/qa/factory-v1/asset-licenses.md, the maintainers' licence review, is not shipped, so its three assertions are left out)
  const claude = read('docs/agents/agent-guide.md')
  assert.match(claude, /이미지에서 시작한다/)
  for (const f of ['README.md', 'README.ko.md']) assert.match(read(f), /3D/, `${f} 에 3D 오브젝트 히어로 안내`)
})
