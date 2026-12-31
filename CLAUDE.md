# Sitebrew — 에이전트 입구 · Agent entrance

이 문서는 저장소 구조·명령·작업 경계를 요약합니다. 설계 배경은 [`docs/adr/`](docs/adr/)와 [`docs/guides/`](docs/guides/)를 참고하세요.

## 한국어

Sitebrew는 한 저장소에 든 세 영역으로 구성됩니다. `packages/sitebrew/`는 Site IR 엔진·오픈 디자인 컴파일러·Studio·MCP 런타임입니다. `packages/create-sitebrew/`는 불변 커밋 기반 `npx create-sitebrew` 설치기입니다. `plugins/sitebrew/`는 Claude Code·Codex 플러그인과 스킬 3종(`new`·`revise`·`deliver`)을 제공합니다. `registry/factory/`와 `references/`의 원천 자산을 `npm run sync:assets`로 `packages/sitebrew/assets/`에 묶으며, API 키 없이도 로컬 미리보기 모드로 동작합니다.

## English

Sitebrew has three core areas in one repository: `packages/sitebrew/` (the Site IR engine, open-design compiler, Studio, and zero-clone MCP runtime), `packages/create-sitebrew/` (the immutable-commit `npx create-sitebrew` installer), and `plugins/sitebrew/` (the Claude Code and Codex plugin with `new`, `revise`, and `deliver` skills). Source recipes, UI parts, and textures in `registry/factory/` and `references/` are bundled into `packages/sitebrew/assets/` via `npm run sync:assets`. Everything works in preview mode without any API key.

## 폴더 지도 · Folder map

| 경로 · Path | 무엇 · What |
|---|---|
| `packages/sitebrew` | MCP 서버·CLI·Site IR·디자인·컴파일러·Studio·QA·배포 게이트 (`assets/` 포함) / MCP server, CLI, Site IR, design, compiler, Studio, QA, deploy gates |
| `packages/create-sitebrew` | `npx create-sitebrew` 설치기 / the npx installer |
| `plugins/sitebrew` | Claude Code·Codex 플러그인 (`skills/`·`.mcp.json`·`compat.json`) / the plugin |
| `registry/factory` | 디자인·레시피·부품 원천 (`ui-src`·`styles`·`recipes`·`icons`·`lib`·`motion`) / source parts, style axes, recipes |
| `references` | 팔레트·스타일·텍스처 원천 / palette, style, and texture sources |
| `docs` | ADR·가이드(`docs/guides/brief.md`·`agent-design.md`·`add-recipe.md`)·인계 계약·릴리스 절차 / ADRs, guides, handoffs, release guide |
| `ci` | 버전·자산·플러그인·설치 검증 스크립트와 테스트 / CI verification scripts and tests |

## 자주 쓰는 명령 · Common commands

| 하려는 일 · Task | 명령 · Command |
|---|---|
| 런타임·컴파일러 전체 테스트 / full runtime & compiler tests | `npm test` |
| 번들 자산 동기화 / sync bundled assets from `registry/factory` & `references` | `npm run sync:assets` |
| 번들 자산 일치 검증 / verify bundled assets match sources | `npm run check:assets` |
| 플러그인 계약 테스트 / plugin contract tests | `npm run plugin:test` |
| 단일 버전·엔진 검증 / single-version & engine check | `npm run version:check` |
| CI 스크립트 테스트 / CI script tests | `node --test ci/*.test.mjs` |
| 플러그인 디렉터리 검증 / plugin directory check | `node ci/directory-check.mjs --repo . --plugin plugins/sitebrew` |

## 먼저 지킬 것 · Rules to keep in mind

- `registry/factory`나 `references` 원천을 고친 뒤에는 반드시 `npm run sync:assets`로 `packages/sitebrew/assets/`를 갱신하고 `npm run check:assets`로 확인합니다. / After editing `registry/factory` or `references`, run `npm run sync:assets` and `npm run check:assets`.
- `plugins/sitebrew/skills/*/SKILL.md` 3개 파일의 합계 크기는 `9216` 바이트 이하를 유지합니다(`npm run plugin:test`). / Keep the combined byte size of the three `SKILL.md` files `<= 9216` bytes (`npm run plugin:test`).
- `plugins/sitebrew/skills/new/references/brief-fields.md`·`agent-design.md`는 `docs/guides/brief.md`·`agent-design.md`와 동일해야 합니다. / Keep skill guide copies synced with `docs/guides/brief.md` and `docs/guides/agent-design.md`.
- 레시피·원형·예시 문구에 실존 브랜드나 회사 이름을 쓰지 않습니다. / No real brand or company names in recipes, archetypes, or sample copy.
- API 키·토큰(`PEXELS_API_KEY`·`LAW_API_OC` 등)은 화면과 기록에 출력하지 않고 존재 여부만 확인합니다. / Never print key values; check only whether they are set.
- 설치 주소에는 항상 `#<tag>` 또는 커밋 SHA를 고정합니다. / Always pin install addresses with `#<tag>` or an immutable commit SHA.
- 외부 배포(`sitebrew_deploy_execute`)·결제·유료 호출은 사용자의 명시적 승인(`target`, `visibility`, `artifactHash`) 없이 실행하지 않습니다. / Never execute external deploys or paid calls without explicit user confirmation.
