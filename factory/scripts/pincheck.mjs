// 태그 찍기 전 검사. 사용: npm run registry:pincheck -- vX.Y.Z  (또는 -- --ref vX.Y.Z · --ref=vX.Y.Z)
// 출시 뒤 무결성 검사: npm run registry:pincheck -- --release vX.Y.Z
// 기본 검사는 층별 registry.json 의 registryDependencies 와 package.json 판을 본다. --release 는 GitHub 의 변경 불가 릴리스,
// 서명 검증된 annotated tag, 로컬 HEAD 와 태그의 commit OID 일치까지 요구한다. 하나라도 어긋나면 종료 코드 1.
import { spawnSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseRef } from './lib/registry-lib.mjs'

export const LAYERS = ['ui', 'lib', 'hooks', 'themes', 'base', 'fonts', 'motion', 'icons', 'contract', 'content', 'ax', 'blocks', 'r']
export const RELEASE_REPO = 'nowwcastle-sudo/sitebrew'
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/
const OID = /^[0-9a-f]{40}$/

export function pinProblems(tag, registries, pkgVersion) {
  const problems = []
  if (!RELEASE_TAG.test(tag ?? '')) return [`태그 형식이 vX.Y.Z 가 아닙니다: ${tag}`]
  if (pkgVersion !== tag.slice(1)) problems.push(`package.json version ${pkgVersion} ≠ ${tag.slice(1)}`)
  let deps = 0
  for (const reg of registries) for (const item of reg.items) for (const d of item.registryDependencies ?? []) {
    deps++
    if (!d.endsWith(`#${tag}`)) problems.push(`${item.name}: ${d}`)
  }
  if (deps === 0) problems.push('registryDependencies 가 하나도 없습니다 — 생성물을 읽지 못했을 수 있습니다')
  return problems
}

// 출시 무결성의 정적 판정 부분. CLI 가 git·GitHub API 에서 읽은 값을 넣고, 시험은 같은 경계를 가짜 값으로 잰다.
// 소비자는 이 관문을 통과한 immutable release 의 tag 를 commit OID 로 풀어 설치한다. 내부 의존이 같은 tag 를 읽어도 tag 자체가 잠겨 있다.
export function releaseProblems(tag, { head, localSignatureValid, release, ref, tagObject }) {
  const problems = []
  if (!OID.test(head ?? '')) problems.push(`HEAD commit OID 를 읽지 못했습니다: ${head ?? '(없음)'}`)
  if (localSignatureValid !== true) problems.push(`${tag} 로컬 서명을 git verify-tag 로 검증하지 못했습니다`)
  if (!release || release.tag_name !== tag) problems.push(`GitHub release 의 tag_name 이 ${tag} 가 아닙니다`)
  if (release?.draft !== false) problems.push(`${tag} GitHub release 가 공개 상태가 아닙니다`)
  if (release?.immutable !== true) problems.push(`${tag} GitHub release 가 immutable 이 아닙니다`)
  if (ref?.object?.type !== 'tag' || !OID.test(ref?.object?.sha ?? '')) problems.push(`${tag} 가 signed annotated tag object 를 가리키지 않습니다`)
  if (!tagObject || tagObject.tag !== tag) problems.push(`tag object 의 이름이 ${tag} 가 아닙니다`)
  if (tagObject?.verification?.verified !== true || tagObject?.verification?.reason !== 'valid') problems.push(`${tag} tag object 의 GitHub 서명 검증이 valid 가 아닙니다`)
  if (tagObject?.object?.type !== 'commit' || !OID.test(tagObject?.object?.sha ?? '')) problems.push(`${tag} tag object 가 40자리 commit OID 를 가리키지 않습니다`)
  if (OID.test(head ?? '') && OID.test(tagObject?.object?.sha ?? '') && head !== tagObject.object.sha) problems.push(`${tag} commit ${tagObject.object.sha} ≠ HEAD ${head}`)
  return problems
}

// 태그 인자: 위치 인자와 --ref 둘 다 받는다(예전에는 --ref 자체를 태그로 읽었다). 없거나 둘이 다르면 던진다.
export function tagArg(argv) {
  const ref = parseRef(argv)
  const pos = argv.filter((a, i) => !a.startsWith('-') && argv[i - 1] !== '--ref')
  if (pos.length > 1) throw new Error(`태그를 하나만 준다: ${pos.join(' ')}`)
  if (ref && pos[0] && ref !== pos[0]) throw new Error(`태그가 둘이다: ${pos[0]} · --ref ${ref}`)
  const tag = ref ?? pos[0]
  if (!tag) throw new Error('태그가 필요합니다')
  return tag
}

function command(name, args, exec = spawnSync) {
  const r = exec(name, args, { encoding: 'utf8' })
  return { ok: r.status === 0, stdout: r.stdout?.trim() ?? '', error: r.stderr?.trim() || `${name} 종료 코드 ${r.status}` }
}

function api(path, exec = spawnSync) {
  const r = command('gh', ['api', path, '-H', 'Accept: application/vnd.github+json', '-H', 'X-GitHub-Api-Version: 2022-11-28'], exec)
  if (!r.ok) return { error: `gh api ${path}: ${r.error}` }
  try { return { value: JSON.parse(r.stdout) } } catch (e) { return { error: `gh api ${path}: JSON 을 읽지 못했습니다 (${e.message})` } }
}

export function releaseState(tag, exec = spawnSync) {
  const errors = []
  const headResult = command('git', ['rev-parse', 'HEAD'], exec)
  if (!headResult.ok) errors.push(`git rev-parse HEAD: ${headResult.error}`)
  const signature = command('git', ['verify-tag', '--raw', tag], exec)
  if (!signature.ok) errors.push(`git verify-tag ${tag}: ${signature.error}`)

  const releaseResult = api(`repos/${RELEASE_REPO}/releases/tags/${tag}`, exec)
  if (releaseResult.error) errors.push(releaseResult.error)
  const refResult = api(`repos/${RELEASE_REPO}/git/ref/tags/${tag}`, exec)
  if (refResult.error) errors.push(refResult.error)
  let tagResult = {}
  if (refResult.value?.object?.type === 'tag' && OID.test(refResult.value.object.sha ?? '')) {
    tagResult = api(`repos/${RELEASE_REPO}/git/tags/${refResult.value.object.sha}`, exec)
    if (tagResult.error) errors.push(tagResult.error)
  }
  return {
    errors,
    state: {
      head: headResult.stdout,
      localSignatureValid: signature.ok,
      release: releaseResult.value,
      ref: refResult.value,
      tagObject: tagResult.value,
    },
  }
}

export function runPincheck(argv, { root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), exec = spawnSync, out = console.log, err = console.error } = {}) {
  const releaseMode = argv.includes('--release')
  let tag
  try { tag = tagArg(argv) } catch (e) { err(`pincheck: ${e.message} — 사용: npm run registry:pincheck -- vX.Y.Z | -- --ref vX.Y.Z | -- --release vX.Y.Z`); return 2 }
  const registries = LAYERS.map((l) => join(root, 'registry', 'factory', l, 'registry.json')).filter(existsSync).map((p) => JSON.parse(readFileSync(p, 'utf8')))
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const problems = pinProblems(tag, registries, version)
  if (releaseMode && RELEASE_TAG.test(tag)) {
    const { errors, state } = releaseState(tag, exec)
    problems.push(...errors, ...releaseProblems(tag, state))
  }
  const total = registries.reduce((n, r) => n + r.items.reduce((m, i) => m + (i.registryDependencies?.length ?? 0), 0), 0)
  if (problems.length) { err(`pincheck ${tag}: 실패 ${problems.length}건 (의존 주소 ${total}개)`); for (const p of problems) err('  ' + p); return 1 }
  out(`pincheck ${tag}: 통과 — 의존 주소 ${total}개 모두 #${tag}, package.json ${version}${releaseMode ? ', immutable signed release = HEAD' : ''}`)
  return 0
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) process.exitCode = runPincheck(process.argv.slice(2))
