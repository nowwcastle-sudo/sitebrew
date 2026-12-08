# Sitebrew v1.0 Architecture — EGM 5-Persona Review Synthesis

*   **Reviewed Checkout:** `3f23c76` + `design/v1.0-architecture`
*   **Reviewers (Fresh-Context Read-Only Goldfish):** `zoom_out`, `comprehension`, `design_critic`, `inventive_catalyst`, `implementation_readiness`
*   **Outcome:** **P0 4건 · P1 7건 · P2 1건** 식별 → 전부 설계 정본(`v100-architecture.md`, `GLOSSARY.md`, `docs/adr/0002..0005`)에 반영 완료.

## P0 Blocker (4건)

| # | 핵심 지적 (출처) | 반영한 수정 (`v100-architecture.md` 등) |
|---|---|---|
| **P0-1** | **외부 공개 승인 우회 가능**: `confirmedByUser` 불리언과 `--prod` 한정 차단으로는 `instant-share`·Cloudflare Pages 공개 노출 및 승인 후 변경을 못 막음 (`zoom_out`, `comprehension`, `design_critic`, `inventive_catalyst`, `impl_readiness`) | `sitebrew_deploy_prepare` + `sitebrew_deploy_execute` 2단계로 분리. 모든 `visibility: "shared-preview" \| "production"` 경로에 공통 `Truth Gate` 재검사 + 산출물 해시·호스트·목적지에 묶인 일회용 `approvalId` 발급·검증 필수화. |
| **P0-2** | **`Site IR` 다중 페이지·위젯·핀 식별 계약 누락**: 스키마에 `pages[]`, `globals`, `assets[]`, `SectionIR`, `CandidateDelta`가 없어 Preview Shell과 Next.js 출력 일치 불가 (`5인 전원`) | `SiteIR` Zod 계약에 `pages[]`, `globals`, `assets[]`(`realRequired` 포함), `SectionIR`(`pageId+sectionId+elementId`), `CandidateDelta` 및 단일 공유 해석기 `resolveCandidate(ir, id)` 명시. 비교 C안은 선언형 내장 위젯 레지스트리로 제한. |
| **P0-3** | **Studio 제어권 및 L2 코드 실행 격리 누락**: 쓰기 요청만 nonce를 보고 L2 dev 서버 iframe이 동일 출처에 열릴 위험, L2 수정 시 파일 소유권·충돌 규칙 부재 (`5인 전원`) | Studio 모든 API에 `Host`+세션 토큰 검증, 변경 API에 `Origin` 검증 추가. L2 Next.js dev 서버는 별도 포트(별도 origin)·자격증명 분리 환경에서 실행. `L2_prepare`/`L2_verify` + 생성기/사용자/커스텀 파일 소유권 경계 + `expectedRevision` 낙관적 잠금 적용. |
| **P0-4** | **SSRF DNS rebinding 및 쓰기 경로 루트 미고정**: `reference.ts` DNS 검증과 실제 TCP 연결 사이 TOCTOU, `safe-path` 쓰기·복원 루트 필수 검증 누락 (`comprehension`, `design_critic`, `inventive_catalyst`, `impl_readiness`) | `reference.ts` 리다이렉트 홉마다 공인 IP 검증 후 **검증한 IP로 소켓 직접 바인딩**(원래 호스트 SNI/TLS 유지). 모든 파일 읽기·쓰기·스냅샷 복원은 세션에 등록된 `projectId` 루트(`projectRoot`/`mediaRoot`) 기준 `safe-path` 필수 적용. |

## P1 High (7건)

| # | 핵심 지적 | 반영한 수정 |
|---|---|---|
| **P1-5** | **90점이 사실/접근성 결함을 가릴 위험** (`5인 전원`) | 90점은 품질 지표로 두고, 사실 검증(`Truth Gate`)·필수 접근성(`judgeA11y`)·가로 넘침 0·키보드·`real-required` 사진·후보 거리(`>=2` 축)를 **독립 하드 게이트(`pass/fail/unverified`)**로 분리. 재료 계열은 가산점 유지. |
| **P1-6** | **`Launch Add-on` Node `>=24.13` vs 코어 Node `>=22.12` 및 정적/서버 호환 충돌** (`5인 전원`) | 코어는 Node `>=22.12`, `outputMode: "static" \| "server"` 명시. `Launch Add-on` 활성화 시 Node `>=24.13`·서버 호스팅·`DATABASE_URL`/마이그레이션 사전 검증 강제, `static` 대상 차단. |
| **P1-7** | **UI/레시피 전이 의존성 누락** (`5인 전원`) | `sync-assets.mjs`가 `ui-src`·`base.css`·아이콘·폰트·`HEROES`·`r11-nocturne` 정책까지 **전이 의존성 매니페스트**로 번들. PR 2에서 다중 페이지 fixture 1개로 Shell vs Next.js 교차 렌더링 비교. |
| **P1-8** | **`Studio` Pin 후속 처리 MCP 도구 누락** (`inventive_catalyst`, `impl_readiness`) | `sitebrew_pins_list` · `sitebrew_pins_ack` 추가, 핀에 `pinId`/`pageId`/`sectionId`/`elementId`/`baseRevision`/`status` 저장. |
| **P1-9** | **`mailto`를 정적 폼으로 분류 시 `marketing-site.mjs` 위반** (`design_critic`) | `mailto`는 연락 링크(`contactLink`)로만 제공. `<form>`은 실제 수신 엔드포인트(CF Worker/Formspree/Web3Forms) + 제출 상태/오류 UI만 허용. |
| **P1-10** | **`project.json` 배포 영수증 및 원격 중단 복구 누락** (`design_critic`, `inventive_catalyst`, `impl_readiness`) | `project.json`에 `outputMode`, `adapterId`, `remoteProjectId`, `lastDeploy(pending\|deployed\|temporary\|exported, artifactHash)` 저장, 재시도 전 원격 상태 조회. |
| **P1-11** | **`npm pack --dry-run`만으로는 무클론 설치·MCP 기동 검증 부족** (`zoom_out`, `comprehension`, `design_critic`, `inventive_catalyst`, `impl_readiness`) | PR 1·PR 4 검증에 저장소/캐시 없는 Win·macOS·Linux 환경의 `.tgz` 실설치 → `initialize`·`tools/list`·`preflight` 측정 추가, PR 순서를 `최소 Next 컴파일러(PR 2~3 앞)` → `L2 검증` 순으로 정돈. |

## P2 Polish (1건)

| # | 핵심 지적 | 반영한 수정 |
|---|---|---|
| **P2-12** | **버전(`v0.3.0` vs `v1.0.0`), 어댑터 기능표(5 vs 7), `optbrew` 필드명, 뷰포트(`1440/375` vs `1440/768/375`) 및 15초 타이머 범위 불일치** (`5인 전원`) | 출시 버전 **`v1.0.0`** 단일화, 배포 어댑터 7개 대상 기능표(`upload`/`ci-workflow`/`dockerfile`/`tunnel`) 통합, `optbrew` 필드 `handoff.optbrew.readyForAudit` 단일화, Self-Heal·스모크 뷰포트 `1440/768/375` 및 콜드 설치(`<=45s`)·웜 프리뷰(`<=15s`) 측정 경계 통일. |
