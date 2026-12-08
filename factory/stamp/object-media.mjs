// 3D 오브젝트 칸의 재료(FV1 3D-GEN) — 3D 히어로(object-3d-orbit)는 **이미지에서 시작한다**: 원본 이미지(판매 대상은 실제 사진 · 상징 오브젝트는 생성 이미지) → 이미지-3D 변환 GLB → 화면은 표시만.
// 생성 이미지의 우선순위는 ① Higgsfield(CUSTOM_MEDIA_DIR 의 파일 · 요청 파일) ② OpenAI 이미지 API(WF_CODEX_IMAGES=1 일 때만, 옛 스위치 이름 유지) ③ ChatGPT(사람이 수동으로 만들어 폴더에 둔다).
// 이 모듈은 (1) 03 이 쓰는 「이 사용자가 재료를 만들 수 있나」 판정, (2) 05 의 요청 줄 모양, (3) 도구 권한이 없는 전용 이미지 API 래퍼를 담는다.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { Buffer } from 'node:buffer'
import { join } from 'node:path'
import { higgsfieldDir } from '../lib/higgsfield-dir.mjs'

export const OBJECT_HERO_BLOCK = 'block-hero-object-3d-orbit'
export const CODEX_TIMEOUT_MS = 300_000
export const GLB_BUDGET = 2 * 1024 * 1024
export const OPENAI_IMAGE_ENDPOINT = 'https://api.openai.com/v1/images/generations'
export const OPENAI_IMAGE_MODEL = 'gpt-image-1'
export const OPENAI_IMAGE_MAX_BYTES = 25 * 1024 * 1024

/** 이미지 생성을 켜는 옛 스위치. 켜지 않으면 API 는 부르지 않는다(비용·계정을 쓰는 길이라 명시적으로만). */
export const codexImagesEnabled = (env = process.env) => env.WF_CODEX_IMAGES === '1'

/** Higgsfield 원본 폴더(CUSTOM_MEDIA_DIR → $WF_DESIGN_RULES_DIR/factory/media/higgsfield). 폴더가 실제로 있을 때만. */
export function higgsfieldDirOf(env = process.env, exists = existsSync) {
  return higgsfieldDir({ env, isDir: exists }).dir
}

/** 전용 이미지 API 자격증명이 있는가. 키는 HTTP 인증 머리에만 들어가며 프롬프트나 응답 오류에는 넣지 않는다. */
export const openAIImageAvailable = (env = process.env) => typeof env.OPENAI_API_KEY === 'string' && env.OPENAI_API_KEY.trim() !== ''

/** 미디어 설명(에이전트·콘텐츠가 쓴 글)의 제어 문자를 빼고 API 한도보다 짧게 자른다. */
export const IMAGE_PROMPT_MAX = 1200
export function imagePrompt(prompt) {
  return String(prompt ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, IMAGE_PROMPT_MAX)
}

/**
 * 이 사용자가 3D 오브젝트 재료(원본 이미지)를 만들 길이 있는가 — 03 이 쓴다. { higgsfield, codex, any }.
 * 길이 하나도 없으면 any:false 이고 03 은 이 히어로를 고르지 않는다(다른 히어로가 있는 한).
 * 대표(사용자)가 실행 폴더 manifest로 실제 사진 id(content.media[칸].file)를 주는 길은 04 뒤에야 알 수 있어 여기서 세지 않는다. CUSTOM_MEDIA_DIR 원본과 전용 이미지 API는 여기서 확인한다.
 */
export async function objectMediaTools({ env = process.env, exists = existsSync } = {}) {
  const higgsfield = Boolean(higgsfieldDirOf(env, exists))
  const codex = codexImagesEnabled(env) && openAIImageAvailable(env)
  return { higgsfield, codex, any: higgsfield || codex }
}

/** 03 의 readiness 표(Map<블록, 0|1|2>)에서 재료가 없을 때 3D 히어로를 「못 채움(2)」으로 바꾼 사본. 다른 변형이 있으면 03 이 고르지 않는다. */
export function applyObjectReadiness(readiness, tools, { archetype, sitemap } = {}) {
  const out = new Map(readiness)
  // 재료가 없으면 못 채운다. 그리고(FINAL-WF2 #20) 이 원형에서 3D 히어로를 허용하는 섹션 어디에도 이미지 칸(imageSlots)이 없으면 오브젝트 칸이 없어 재료가 있어도 못 채운다 —
  // portfolio 의 첫 화면(statement)은 이미지 칸이 없는데 3D 히어로를 골라 사진가 포트폴리오가 빈 틀이 됐다.
  if (out.has(OBJECT_HERO_BLOCK) && (!tools.any || (archetype && sitemap && !objectHeroHasImageSlot(archetype, sitemap)))) out.set(OBJECT_HERO_BLOCK, 2)
  return out
}

/** 사이트맵에서 3D 히어로를 허용하는 블록 섹션 중 이미지 칸(출처 none 아님)이 있는 것이 하나라도 있는가 — 허용하는 섹션이 아예 없으면 따질 것이 없어 true. */
export function objectHeroHasImageSlot(archetype, sitemap) {
  let allowedSomewhere = false
  for (const page of sitemap.pages ?? []) for (const s of page.sections ?? []) {
    if (s.status !== 'block' || !(s.allowedVariants ?? []).includes(OBJECT_HERO_BLOCK)) continue
    allowedSomewhere = true
    const spec = archetype.pages?.find((p) => p.id === page.id)?.sections?.find((x) => x.kind === s.kind)
    if ((spec?.imageSlots ?? []).some((i) => i.source !== 'none')) return true
  }
  return !allowedSomewhere
}

/** 05 의 요청 줄(higgsfield.request.json) — 이미지 생성 → generate_3d 두 줄. 이미지가 이미 있으면 generate_3d 한 줄. */
export function objectRequests({ slot, recipe, aspect, prompt, haveImage, imageFile }) {
  const image = { slot, recipe, aspect, step: 'image', tool: 'generate_image', prompt }
  const model = { slot, recipe, aspect, step: 'generate_3d', tool: 'generate_3d', from: imageFile ?? `${slot} 의 위 이미지`, note: '이미지-3D 변환 GLB 를 폴더에 두고 콘텐츠 media["<칸>"].higgsfieldModel 에 파일 이름을 적는다(PBR 재질 유지, 텍스처 1024 이하 권장)' }
  return haveImage ? [model] : [image, model]
}

/** 생성 이미지 프롬프트 기본값(콘텐츠 media[칸].prompt 가 없을 때). 배경은 단색 — 이미지-3D 변환기가 물체만 읽게 한다. */
export const defaultObjectPrompt = (query) => `Studio product photograph of a single ${query}, centered, whole object visible with generous margin, seamless plain light grey background, soft large softbox key light, soft contact shadow, three-quarter view slightly from above, no text, no props, no hands, photorealistic, sharp focus`

/**
 * 도구 권한이 없는 OpenAI 이미지 API 로 PNG 한 장을 만든다 → { file, requestId }.
 * `fetch`·env 는 시험이 바꿔 끼운다. 옛 호출자 호환을 위해 함수 이름과 threadId 별칭은 남긴다.
 */
export async function codexImage({ prompt, workDir, fetch: fetchImpl = globalThis.fetch, env = process.env, timeoutMs = CODEX_TIMEOUT_MS }) {
  const key = openAIImageAvailable(env) ? env.OPENAI_API_KEY.trim() : null
  if (!key) throw new Error('도구 실패: OpenAI 이미지 API 키가 없다(OPENAI_API_KEY 미설정)')
  const cleanPrompt = imagePrompt(prompt)
  if (!cleanPrompt) throw new Error('도구 실패: OpenAI 이미지 API에 보낼 이미지 설명이 비었다')
  mkdirSync(workDir, { recursive: true })
  let response
  try {
    response = await fetchImpl(OPENAI_IMAGE_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: OPENAI_IMAGE_MODEL, prompt: cleanPrompt, n: 1, size: '1024x1024', output_format: 'png' }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new Error(`도구 실패: OpenAI 이미지 API가 ${timeoutMs / 1000}초 안에 응답하지 않았다 — 네트워크를 확인한다`)
  }
  if (!response.ok) throw new Error(`도구 실패: OpenAI 이미지 API HTTP ${response.status} — 계정·키·이미지 생성 권한을 확인한다`)
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('도구 실패: OpenAI 이미지 API 응답이 JSON이 아니다')
  }
  const encoded = payload?.data?.length === 1 ? payload.data[0]?.b64_json : null
  if (typeof encoded !== 'string' || !encoded) throw new Error('도구 실패: OpenAI 이미지 API 응답에 이미지 한 장이 없다')
  const bytes = Buffer.from(encoded, 'base64')
  const png = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (!png || bytes.length > OPENAI_IMAGE_MAX_BYTES) throw new Error('도구 실패: OpenAI 이미지 API 응답이 허용된 PNG 한 장이 아니다')
  const file = join(workDir, 'openai-image.png')
  writeFileSync(file, bytes)
  const requestId = response.headers.get('x-request-id') || null
  return { file, requestId, threadId: requestId }
}
