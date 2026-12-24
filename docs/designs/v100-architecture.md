# Sitebrew v1.0 Architecture & Plugin Redesign

*   **Author:** Sitebrew Maintainer + Architecture Manager
*   **Status:** Approved (EGM 5-Persona Review Integrated — see [v100-egm-review.md](v100-egm-review.md))
*   **Date:** 2026-12-08
*   **Target Release:** `v1.0.0`

---

## Overview

Sitebrew v1.0은 비개발자가 코딩, 터미널, Git, API 키 없이 Claude Code·Codex 등 AI 에이전트와 짧게 대화해 세 가지 디자인 시안을 즉시 비교하고, 브라우저 스튜디오(`Sitebrew Studio`)에서 직접 다듬은 뒤, 소유 가능한 Next.js/정적 코드로 받아 원하는 클라우드에 배포하고 이후에도 계속 수정할 수 있게 하는 오픈소스 웹사이트 생성·운영 플러그인이다.

기존 v0.2.x의 5대 강점(사실 날조 방지 `Truth Gate`, 3안 디자인 거리 강제, 67개 Base UI + 16개 디자인 DNA, 자동 품질 게이트, 코드 소유권)을 `packages/sitebrew/` Clean-Room 코어로 이식하되, 78분 3중 Next.js 빌드·40MB Git 클론·137KB 8개 스킬 프롬프트·단일 배포 종속을 해체한다. SEO·NEO(네이버)·AEO·GEO·LLMO 감사 및 최적화는 [optbrew 인계 계약](../handoffs/optbrew-seo-geo.md)에 따라 `optbrew`가 전담한다.

---

## The Problem

1. **속도와 설치 벽**: v0.2.x는 40MB 저장소 전체 `git clone`과 763개 npm 패키지 설치(약 8분)를 요구하고, 비교 단계에서 후보 `a/b/c`마다 `node_modules` 복사와 `next build` + Chrome QA를 3번 반복해 78분이 걸린다. Windows·Node 24.13 제한과 5갈래 설치 경로가 비개발자와 macOS/Linux 사용자를 막는다.
2. **에이전트 프롬프트 비대화 및 토큰 낭비**: 8개 스킬 합계 137KB와 `Chatbot mode`, 종료코드 표, 20KB 카피 가이드, 3중 `04-content.json` 풀 생성이 컨텍스트와 토큰을 소모하고 긴 대화에서 지침 이탈을 일으킨다.
3. **디자인 만족도 상한**: 닫힌 16레시피 × 39블록 카탈로그는 참고 URL/이미지 DNA를 흡수하거나 업종 특화 인터랙티브 섹션(요금 계산기·메뉴 필터·예약 시간표 등)을 만들지 못한다. 키가 없으면 이미지 칸이 빈 박스로 남아 첫인상이 무너진다.
4. **자유도와 생애주기 단절**: 고정 문장 패턴 밖의 수정을 거절하고, Vercel preview 단일 경로만 허용하며, `LAW_API_OC` 미설정 시 공개 불가를 강제한다. `deliver`가 일회성 폴더 복사로 끝나 배포 후 수정·재배포가 이어지지 않는다.

---

## Goals

| 지표 | v0.2.10 실측 | v1.0 목표 SLA (측정 경계 명시) |
|---|---|---|
| 콜드 설치 / 첫 MCP 기동 | ~8분 (40MB clone + 763 pkg) | **<= 45초** (`sitebrew` npm ~5–8MB, 빈 캐시 → `mcp initialize` 응답) |
| 웜 3안 비교 프리뷰 생성 | ~78분 (3× `next build`) | **<= 15초** (설치 완료 후 `compose_candidates` 호출 → 3안 필수 게이트 완료) |
| 비교 단계 LLM 토큰 소모 | 후보 3벌 전체 카피 생성 | **<= 30%** (`Shared Content Core` 1벌 + 델타) |
| 스킬 수 / 총 프롬프트 크기 | 8개 / ~137KB | **3개(`new`, `revise`, `deliver`) / <= 7KB** (`Chatbot mode` 삭제) |
| 지원 OS / 최소 Node | Windows 10/11 / Node `>=24.13` | **Windows·macOS·Linux / Node `>=22.12.0` LTS** (`Launch Add-on` 서버 모드는 `>=24.13`) |
| 프리뷰 품질 판정 | 사후 수동 발견 | **하드 게이트 100% `pass` + 7축 품질 점수 `>= 90/100`** (`1440/768/375`) |
| 지원 호스팅 / 폼 유지비 | Vercel preview 전용 | **7종 배포 대상 + 월 0원 정적 폼 + 평생 재수정** |

> 2026-12-24: 스킬 `SKILL.md` 합계 상한을 7KB에서 9KB(9216바이트)로 올렸다. 7KB는 이 저장소가 정한 목표였고 호스트(Claude Code, Codex, 디렉터리)가 요구하지 않는다. 137KB 8개 스킬을 없앤다는 뜻은 그대로다. 늘어난 2KB는 판단 규칙(누가 보는지, 어떤 배포 대상, 공유 편집과 후보 하나 편집)에만 쓰고, 긴 표와 오류 안내는 `references/`에 두어 필요할 때만 읽는다.

---

## Non-Goals

- **Webflow형 자유 좌표 드래그 캔버스 금지**: `Sitebrew Studio`는 토큰·문구·미디어·요소 핀 지정만 담당한다. 임의 픽셀 좌표 편집이나 WYSIWYG DOM 직렬화는 구현하지 않는다.
- **이원화된 출력 컴파일러 금지**: 정적 HTML 전용 생성기와 Next.js 생성기를 따로 만들지 않는다. 프리뷰는 `Preview Shell` 1개, 최종 출력은 단일 Next.js 컴파일러(`output: "export"` 정적 내보내기 옵션 포함)로 통일한다.
- **`launch-factory` 25패키지 전면 재작성 금지**: 인증·결제·DB·메일 백엔드는 기존 `launch-factory/`를 `Launch Add-on`으로 지연 연결하며 코어 `sitebrew` npm 번들에 포함하지 않는다.
- **검색·AI 답변 최적화 중복 구현 금지**: SEO/NEO/AEO/GEO/LLMO 감사, `llms.txt`, 고급 JSON-LD 최적화는 `optbrew`가 전담한다([optbrew 인계 계약](../handoffs/optbrew-seo-geo.md)).
- **내부 개발/QA 벤치 배포 금지**: `app/qa/`, 267개 레거시 테스트, `docs/superpowers/`는 npm 배포본에서 제외한다.

---

## Open Questions

*   *(모두 확정됨 — F1: [ADR-0001](../adr/0001-clean-room-v1-core.md) `accepted`, F2: [ADR-0002](../adr/0002-canonical-ir-zero-build-preview.md) `accepted`, Q22: `optbrew` 경계 분리 -> [optbrew 인계 계약](../handoffs/optbrew-seo-geo.md))*

---

## Critical User Journeys (CUJs)

### CUJ 1: 비개발자의 3분 첫 사이트 생성 및 0원 공개 배포
*   **Given**: macOS/Windows/Linux에 Node `>=22.12`와 Claude Code 또는 Codex가 있고, 사용자는 코딩·Git·API 키가 전혀 없다. 플러그인 `sitebrew`만 설치했다.
*   **When**: 사용자가 "동네 소아과 홈페이지 만들어줘. 색은 따뜻한 민트, 참고 분위기는 이 URL처럼"이라고 입력한다(`/sitebrew:new`).
*   **Then**:
    1. 에이전트가 `sitebrew mcp`를 자동 부팅(콜드 `<= 45초`)하고 `sitebrew_preflight`·`sitebrew_extract_reference`(SSRF 방어) 후 `Site IR` 초안을 구성한다(누락 연락처는 `verifiedFacts` 밖으로 유지, 지어내지 않음).
    2. 15초 안에 `Sitebrew Studio`(`http://127.0.0.1:<port>`)가 열리고, 하드 게이트 및 7축 품질 90점 이상을 통과한 3안(`A: Proven Craft`, `B: Reference-Synthesized`, `C: Bespoke Frontier` 내장 선언형 위젯 포함)이 `1440/768/375` 뷰포트 전환과 함께 표시된다.
    3. 사용자가 B안을 고르고 `Design Dial`로 민트를 조정한 뒤 Cloudflare Pages(또는 임시 공유 / Vercel 브라우저 로그인)를 선택하면, `sitebrew_deploy_prepare`가 최종 산출물 해시·호스트·공개 범위를 제시해 사용자 승인(`approvalId`)을 받고 `sitebrew_deploy_execute`가 실제 라이브 URL과 `.sitebrew/project.json`(소유 가능한 코드 + `handoff.optbrew`)을 반환한다.

### CUJ 2: 클릭-투-핀 기반 L2 자유 커스텀 수정
*   **Given**: 사용자가 `Sitebrew Studio`에서 사이트를 보고 있으나 고정 섹션 외에 "진료비 예상 계산기 위젯"이 필요하다.
*   **When**: 사용자가 Studio에서 요금 섹션을 클릭해 핀(`pinId`, `pageId`, `sectionId`, `elementId`, `baseRevision`)을 남기고 `"여기에 과목별 진료비 계산기 토글 넣어줘"`라고 적은 뒤 반영을 누른다.
*   **Then**: 에이전트가 `sitebrew_pins_list`로 핀을 읽고, `sitebrew_revise(mode: "L2_prepare", expectedRevision)`으로 격리된 작업 트리 + 스냅샷을 만든다. Base UI 프리미티브와 토큰으로 커스텀 계산기 모듈(`components/custom/*`)을 작성하면 `L2_verify`가 별도 출처 dev 서버(자격증명 분리)에서 빌드·스모크·`Truth Gate`를 검증해 원자적으로 확정하고 `sitebrew_pins_ack`로 핀을 완료 처리한다.

### CUJ 3: 토큰 0원 즉시 스타일 조정 및 1초 타임머신 롤백
*   **Given**: 사용자가 Studio에서 텍스트 오타, 폰트, 모서리 둥글기, 다크 모드를 바꾸고 싶다.
*   **When**: 사용자가 Studio의 `Design Dial`을 움직이고 헤드라인을 인라인 편집한 뒤, L2 수정 결과가 마음에 들지 않아 "방금 전으로 되돌려"라고 말한다.
*   **Then**: 스타일·문구 변경은 LLM 호출 없이 0토큰으로 `site.ir.json`에 반영된다(`expectedRevision` 직렬화). 롤백 요청 시 `.sitebrew/snapshots/<revision>/`의 IR·변경 소스·참조 자산을 원자적으로 1초 복원한다.

### CUJ 4: 배포 1주일 뒤 재수정 및 재배포
*   **Given**: 이미 Cloudflare Pages나 Vercel에 배포된 로컬 프로젝트 폴더(`my-clinic/`)에 `.sitebrew/project.json`이 남아 있다.
*   **When**: 사용자가 그 폴더에서 "진료 시간 토요일 오전만으로 바꾸고 다시 올려줘"(`/sitebrew:revise` → `/sitebrew:deliver`)라고 요청한다.
*   **Then**: 에이전트가 `.sitebrew/project.json`의 `irPath`, `revision`, `fileOwnership`, `adapterId`, `lastDeploy`를 읽어 `Truth Gate`와 빌드를 검증하고, 생성기 관리 파일만 안전하게 갱신(사용자 직접 수정 파일 충돌 시 중단·보고)한 뒤 `deploy_prepare` → `deploy_execute`로 증분 재배포한다.

### CUJ 5: 정적 사이트에서 인증·결제·DB 풀스택으로 확장 (`Launch Add-on`)
*   **Given**: 정적 소개 사이트(`outputMode: "static"`)로 운영하던 프로젝트에 회원가입·예약금 결제가 필요해졌다.
*   **When**: 사용자가 `/sitebrew:deliver` 또는 `/sitebrew:revise`에서 회원가입·결제·Postgres DB(Supabase/Neon/RDS/자체 Postgres) 연결을 요청한다.
*   **Then**: 사전 점검이 현재 Node(`>=24.13` 필요)와 대상 호스트의 `server` 지원 여부를 먼저 검사한다(`static` 전용 호스트면 호스트 전환 안내 후 진행). 고정 버전의 `Launch Add-on` 번들을 지연 내려받아 임시 폴더에서 `composeProduct` 호환 합성 + 기존 페이지/L2 모듈 보존 + 스모크 검증을 통과한 뒤 `outputMode: "server"`로 전환 확정한다.

---

## Technical Plan (Architecture)

```text
+-------------------------------------------------------------------------+
|  AI Agent (Claude Code / Codex / Cursor / Antigravity)                  |
|  3 Thin Skills (~2KB each): /sitebrew:new | :revise | :deliver          |
+-----------------------------------+-------------------------------------+
                                    | MCP (stdio JSON-RPC) or CLI (--json)
+-----------------------------------v-------------------------------------+
|  packages/sitebrew (Zero-Clone npm Runtime ~5-8MB, Node >=22.12)        |
|                                                                         |
|  1. Preflight & Intake   -> Cross-OS check, Reference DNA (IP-pinned)   |
|  2. Design Compiler      -> Shared Content Core + Grammar -> SiteIR v1  |
|  3. Quality & Self-Heal  -> Hard Gates (Truth/A11y) + 7-axis >=90       |
|  4. BYO-AI Media Router  -> CUSTOM_MEDIA_DIR > AI Gen > Pexels > SVG/CC0|
|  5. Sitebrew Studio      -> 127.0.0.1 Control (Host/Origin/Session)     |
|                             + Separate-Origin L2 Preview iframe         |
|  6. Next/Export Compiler -> Owned Next.js src + output:"export" bundle  |
|  7. Deploy Gate & 7 Hosts-> deploy_prepare (hash/approvalId) -> execute |
+-----------------------------------+-------------------------------------+
                                    | On-demand only (outputMode: "server", Node >=24.13)
                          +---------v----------+
                          | Launch Add-on      | (pinned launch-factory bundle)
                          +--------------------+
```

### 1. 패키지 및 플러그인 레이아웃 (`packages/sitebrew/`)

```text
packages/sitebrew/
├── package.json              # name: "sitebrew", version: "1.0.0", bin: { sitebrew: "bin/sitebrew.mjs" }, engines: ">=22.12.0"
├── bin/sitebrew.mjs          # `mcp` | `preflight` | `new` | `revise` | `deliver` | `studio` | `deploy`
├── scripts/
│   └── sync-assets.mjs       # 67 UI(ui-src+base.css+cn-*+icons) + 16 DNA + HEROES 전이 의존성 번들링
├── src/
│   ├── mcp/server.ts         # 최소 의존성 stdio MCP 서버 (10개 구조화 도구 노출)
│   ├── cli/facade.ts         # MCP와 동일 핸들러를 호출하는 `--json` CLI 파사드
│   ├── core/
│   │   ├── ir.ts             # Canonical SiteIR v1 Zod 스키마 + resolveCandidate(ir, id)
│   │   ├── project.ts        # `.sitebrew/project.json` + `.sitebrew/snapshots/`(IR+소스) + expectedRevision 잠금
│   │   ├── safe-path.ts      # 읽기/쓰기/복원 공통 루트 경계 (UNC/장치/symlink/junction 차단)
│   │   ├── grammar.ts        # A/B/C 후보 생성 + 선언형 위젯 레지스트리 + 16 DNA
│   │   ├── reference.ts      # SSRF 방어(홉별 공인 IP 직접 소켓 바인딩) DNA 추출기
│   │   └── truth.ts          # Truth Gate(날조·예시 문구 차단) + LAW_API_OC 선택 경고
│   ├── media/
│   │   ├── router.ts         # CUSTOM_MEDIA_DIR(HIGGSFIELD_DIR 폴백) > AI > Pexels > SVG/CC0(장식 전용)
│   │   ├── brand-svg.ts      # 브랜드 팔레트 반응형 기하학/일러스트 SVG 생성기
│   │   └── cc0-pack/         # 저작권 안전한 경량 WebP/SVG 기본 이미지 팩
│   ├── qa/
│   │   ├── gates.ts          # 독립 하드 게이트(Truth, judgeA11y, overflow, keyboard, realRequired, distance)
│   │   ├── self-heal.ts      # 7축 100점 채점기 + <90점 최대 2회 자동 교정 루프
│   │   ├── ai-slop.ts        # 반복 3열 그리드·AI 클리셰·한글 keep-all·줄바꿈 검사
│   │   └── smoke.ts          # 1440/768/375 헤드리스 Chrome/Playwright 경량 스모크 (`pass|fail|unmeasured`)
│   ├── studio/
│   │   ├── server.ts         # 127.0.0.1 Studio 제어 서버 (Host/Origin/Session 검증) + SSE + L2 별도 origin 프록시
│   │   └── shell/            # 사전 빌드된 Preview Shell (resolveCandidate + UI 전이 의존성 공유)
│   ├── compiler/
│   │   ├── nextjs.ts         # SiteIR + resolveCandidate -> 소유 가능 Next.js 16 + output:"export" 생성
│   │   ├── ownership.ts      # generated vs custom vs user 소유권 해시 대조 및 충돌 방지
│   │   ├── og-i18n.ts        # 기본 메타/sitemap/robots, 자동 OG 공유 카드, 선택 i18n, optbrew 인계 데이터
│   │   └── forms.ts          # contactLink(mailto) + 정적 수신 폼(CF Worker/Formspree/Web3Forms) + 제출 상태 UI
│   └── deploy/
│       ├── gate.ts           # preparePublish(산출물 해시·호스트·공개범위 -> approvalId) & 공통 검증
│       ├── types.ts          # DeployAdapter 인터페이스 + 7종 대상 기능 매트릭스
│       ├── instant.ts        # trycloudflare.com 무계정 임시 공유 (shared-preview)
│       ├── vercel.ts         # vercel login 우선 + approvalId 검증 배포
│       ├── cloudflare.ts     # wrangler pages deploy (output: "export")
│       ├── git-pages.ts      # GitHub Pages / Netlify 배포·CI 워크플로 생성
│       └── aws-docker.ts     # S3+CloudFront/Amplify + 멀티스테이지 Dockerfile 내보내기
└── assets/                   # 전이 의존성 매니페스트로 고정된 67 UI · CSS · 아이콘 · 16 DNA · CC0 팩

plugins/sitebrew/
├── .claude-plugin/plugin.json # mcpServers: { sitebrew: { command: "npx", args: ["-y","sitebrew@1.0.0","mcp"] } }, userConfig: { CUSTOM_MEDIA_DIR }
├── .codex-plugin/plugin.json  # Codex MCP 설정 + defaultPrompt(`sitebrew new` / `revise` / `deliver`, 구 `doctor` 제거)
└── skills/
    ├── new/SKILL.md           # <= 2.5KB (대화·브리프·참고자료·스튜디오 오픈)
    ├── revise/SKILL.md        # <= 2.5KB (L1/L2·Pin 처리·스냅샷·롤백)
    └── deliver/SKILL.md       # <= 2.5KB (Truth Gate·컴파일·7종 배포·재배포·optbrew 안내)
```

### 2. 정규 `Site IR` (`site.ir.json`) 및 `.sitebrew/project.json` 스키마 계약

`Preview Shell`과 `Next.js Compiler`는 동일한 순수 함수 `resolveCandidate(ir, candidateId)`를 호출해 라우트·전역 영역·섹션 순서·블록/위젯 props·미디어 참조를 해석한다.

```ts
export interface PageIR {
  id: string;                 // 안정적 페이지 식별자 (예: "home", "pricing")
  route: string;              // 예: "/", "/pricing"
  title: string;
  description?: string;
  sectionIds: string[];       // 순서가 고정된 섹션 ID 배열
  legal?: boolean;
}

export interface SectionIR {
  id: string;                 // 안정적 섹션 식별자 (예: "sec-pricing-1")
  kind: "block" | "widget" | "l2-custom";
  componentId: string;        // 블록/선언형 위젯 ID 또는 L2 등록 ID
  props: Record<string, unknown>;
  assetIds: string[];         // 참조 미디어 ID
  factRefs: string[];         // 참조하는 verifiedFacts 키 목록
}

export interface AssetIR {
  id: string;
  slotType: "decorative" | "real-required"; // real-required 는 SVG/CC0 대체 시 previewOnly 강제
  source: "user-file" | "custom-media" | "ai-gen" | "pexels" | "brand-svg" | "cc0";
  path: string;               // projectRoot 또는 mediaRoot 기준 검증된 상대 경로
  alt: string;
  previewOnly: boolean;
}

export interface CandidateDelta {
  recipeId: string;
  axes: Record<string, string>;
  brandOverrides?: Partial<SiteIR["brand"]>;
  copyDelta: { headline?: string; subheadline?: string; ctaLabel?: string };
  sectionOverrides?: Record<string, Partial<SectionIR>>;
}

export interface SiteIR {
  schemaVersion: "1.0.0";
  projectId: string;
  revision: number;
  locale: string;
  locales?: string[];
  archetypePreset: string;
  brand: {
    name: string;
    logo?: { type: "svg" | "file"; value: string; alt: string };
    colors: { primary: string; secondary?: string; ink?: string; surface?: string };
    fonts: { display: string; body: string };
    radius: "none" | "sm" | "md" | "lg" | "full";
    density: "compact" | "balanced" | "airy";
    mode: "light" | "dark" | "system";
  };
  verifiedFacts: Record<string, string | number | boolean | null>;
  sampleFactPaths: string[];
  globals: { headerSectionId: string; footerSectionId: string; navRoutes: string[] };
  pages: PageIR[];
  sections: Record<string, SectionIR>;
  assets: Record<string, AssetIR>;
  candidates?: Record<"a" | "b" | "c", CandidateDelta>;
  selectedCandidate?: "a" | "b" | "c";
  customModules: Array<{ id: string; pageId: string; sectionId: string; path: string }>;
  forms: {
    contactLink?: { type: "mailto" | "tel"; value: string };
    submitForm?: { provider: "cf-worker" | "formspree" | "web3forms" | "launch-addon"; endpoint?: string; enabled: boolean };
  };
}
```

`.sitebrew/project.json` (Living Site Manifest):
```ts
export interface LivingProjectManifest {
  schemaVersion: "1.0.0";
  compilerVersion: string;
  projectId: string;
  irPath: string; // 프로젝트 루트 기준 검증된 상대 경로 (기본 ".sitebrew/site.ir.json")
  revision: number;
  outputMode: "static" | "server";
  fileOwnership: Record<string, { owner: "generated" | "custom" | "user"; sha256: string }>;
  adapterId?: DeployTargetId;
  remoteProjectId?: string;
  lastDeploy?: {
    deployId: string;
    status: "pending" | "deployed" | "temporary" | "exported" | "failed";
    visibility: "local" | "shared-preview" | "production";
    url?: string;
    artifactHash: string;
    updatedAt: string;
  };
  handoff: {
    optbrew: {
      siteDir: string;
      siteUrl?: string;
      locale: string;
      locales: string[];
      routes: string[];
      brandEntity: { name: string; archetypePreset: string };
      verifiedFacts: Record<string, string | number | boolean | null>;
      readyForAudit: boolean;
      truthGatePassed: boolean;
    };
  };
}
```

### 3. MCP 도구 계약 (`sitebrew mcp`)

모든 도구는 등록된 `projectId`의 신뢰 루트 안에서만 파일에 접근하고, 상태 변경 도구는 `expectedRevision`을 검사하며, `{ ok, summary, nextAction, data, blockers }` JSON을 반환한다.

| 도구명 | 입력 핵심 | 역할 |
|---|---|---|
| `sitebrew_preflight` | `projectDir`, `checkBrowser?`, `requireServer?` | OS·Node(`>=22.12`, 서버 모드 `>=24.13`)·브라우저·`CUSTOM_MEDIA_DIR`·배포 CLI 점검, 세션 `projectId` 등록 |
| `sitebrew_extract_reference` | `projectId`, `url?`, `imagePath?` | DNS-IP 바인딩 SSRF 방어 또는 `mediaRoot` 내 이미지에서 스타일 DNA 추출 |
| `sitebrew_compose_candidates` | `projectId`, `brief`, `contentCore`, `deltas` | `Site IR` 생성 + BYO-AI 미디어 라우팅 + 하드 게이트/Self-Heal(`1440/768/375`) 실행 |
| `sitebrew_studio_open` | `projectId`, `mode: "compare" \| "revise"` | `127.0.0.1` Studio 제어 서버 + 별도 origin 프리뷰/L2 dev 프록시 기동, 세션 URL 반환 |
| `sitebrew_pins_list` | `projectId`, `status?: "open" \| "stale" \| "acked"` | Studio에서 사용자가 남긴 핀 목록(`pinId`, `candidateId`, `pageId`, `sectionId`, `elementId`, `baseRevision`, `note`) 조회 |
| `sitebrew_pins_ack` | `projectId`, `pinIds`, `appliedRevision` | 처리 완료 또는 구 리비전 만료(`stale`) 처리로 중복 적용 차단 |
| `sitebrew_revise` | `projectId`, `expectedRevision`, `mode: "L1" \| "L2_prepare" \| "L2_verify" \| "undo"`, `payload` | 스냅샷 커밋, L1 즉시 반영, L2 격리 작업본 준비·검증 확정, IR+파일 1초 복원 |
| `sitebrew_compile` | `projectId`, `expectedRevision`, `outputMode: "static" \| "server"`, `launchAddons?` | `resolveCandidate`로 Next.js/`output: "export"` 컴파일, `fileOwnership` 충돌 검사, OG/i18n/`optbrew` 인계 작성 |
| `sitebrew_deploy_prepare` | `projectId`, `target`, `expectedRevision` | 최종 산출물 해시 계산 + `Truth Gate` 검사 + 대상/공개범위 요약 반환 + 사용자 직접 승인을 기다리는 일회용 `approvalId` 생성 |
| `sitebrew_deploy_execute` | `projectId`, `approvalId` | Studio/사용자 승인된 `approvalId`의 해시·대상 일치 및 `Truth Gate` 재검증 후 실제 업로드/내보내기 실행 |

### 4. Sitebrew Studio 권한·출처 격리 (`127.0.0.1` 전용)

- **제어 평면 vs 실행 평면 분리**:
  - 제어 UI/API: `http://127.0.0.1:<ctrlPort>` — 모든 엔드포인트(`GET`/`PATCH`/`POST`)는 `Host === 127.0.0.1:<ctrlPort>` 및 세션 토큰을 검증하고, `POST`/`PATCH`는 추가로 `Origin === http://127.0.0.1:<ctrlPort>` + 32바이트 `X-Sitebrew-Nonce`를 검증한다.
  - 프리뷰/L2 실행 iframe: `http://127.0.0.1:<previewPort>` (별도 origin, 자격증명·세션 토큰 없는 별도 프로세스) — `postMessage`는 `event.origin`과 `pinNonce`를 검증해 `Pin Feedback` 좌표만 제어 평면으로 전달한다.
- **엔드포인트**: `GET /api/ir`, `PATCH /api/ir/dial` (`expectedRevision` 필수, 0토큰), `POST /api/pins`, `GET /api/pins`, `POST /api/pick`, `POST /api/deploy/approve` (사용자가 브라우저 버튼으로 직접 `approvalId` 확정), `POST /api/undo`, `GET /api/events` (SSE).

### 5. 하드 게이트 + 7축 품질 루브릭 (`1440 / 768 / 375`)

품질 점수(90점 목표)와 공개/통과 하드 게이트를 분리한다.
- **독립 하드 게이트 (`pass | fail | unmeasured`)**:
  1. `Truth Gate`: `sampleFactPaths` 비어 있음 + 최종 출력 본문 내 예시/자리표시 문구 0건 + `real-required` 사진 미확인 시 `preview_only` 표지(외부 공개 차단)
  2. 필수 접근성(`judgeA11y` 이식): 텍스트/버튼 WCAG AA 대비, 키보드 포커스/조작, 중복 `h1` 0건
  3. 모바일 가로 넘침 0건 (`scrollWidth <= clientWidth` at `375px`) + 44px 터치 타겟(`hitJudge`)
  4. 후보 간 시각 거리 (`visual-distance.mjs` 규칙 `>= 2` 축 차이; 재료 계열 분리는 가산점 유지)
- **7축 품질 점수 (100점 만점, 목표 `>= 90`)**: 5초 명확성(15), 시각 리듬(15), 명암 대비(15), 한글 `keep-all`/타이포(15), 모바일 여유(15), 브랜드 일관성(15), AI-Slop 0%(10). 브라우저 미설치 시 DOM 측정 축은 `unmeasured`로 남기며 2회 보정 후에도 하드 게이트 실패 또는 `unmeasured` 미확인 시 상태는 `blocked` 또는 `unchecked`로 명확히 표기한다.

### 6. 배포 어댑터 7종 기능표 & `Launch Add-on` 경계

| 대상 ID (`DeployTargetId`) | 결과 유형 | 정적(`static`) | 서버(`server`) | 가시성 |
|---|---|---|---|---|
| `instant-share` | `temporary` (trycloudflare) | O | O (mock/로컬) | `shared-preview` |
| `vercel` | `deployed` (`vercel login` / 토큰) | O | O | `shared-preview` / `production` |
| `cloudflare-pages` | `deployed` (`wrangler pages`) | O | X (`server` 차단) | `shared-preview` / `production` |
| `github-pages` | `exported` (정적 + GH Actions) | O | X (`server` 차단) | `production` |
| `netlify` | `deployed` / `exported` | O | X (`v1.0` 정적 지원) | `shared-preview` / `production` |
| `aws` | `exported` (S3+CloudFront / Amplify 가이드) | O | O (Amplify) | `production` |
| `docker` | `exported` (멀티스테이지 `Dockerfile`) | O | O | `local` / `production` |

- `Launch Add-on`: 코어 `sitebrew`는 Node `>=22.12`로 동작하지만, `outputMode: "server"`(`AuthPort`/`BillingPort`/Postgres) 선택 시 사전 점검이 Node `>=24.13.0`, 지원 호스트(`vercel`/`aws`/`docker`), `DATABASE_URL` 및 마이그레이션 계획을 검증한 뒤 고정 버전·SHA-256 해시 번들로 `composeProduct`를 실행한다.

### 7. 보안·신뢰 경계

1. **SSRF DNS-IP 고정(`reference.ts`)**: `http:`/`https:`만 허용, 리다이렉트(최대 3홉)마다 DNS 해석 후 루프백/사설망/링크로컬 차단, **검증한 공인 IP로 소켓 직접 연결**하며 원래 호스트 TLS SNI 검증 유지, 본문 2MB·8초 제한, 하위 리소스 미수집.
2. **루트 바인딩(`safe-path.ts`)**: 읽기·쓰기·삭제·복원 모두 세션에 등록된 `projectId`의 `projectRoot`/`mediaRoot` 안에서만 허용(UNC/장치/symlink/junction 탈출 차단).
3. **비밀값 격리**: `plugin.json` `userConfig`는 비비밀 `CUSTOM_MEDIA_DIR`만 유지, API 키/배포 토큰은 작업 스코프 환경 또는 사용자 CLI 세션만 사용.
4. **공통 공개 가드(`deploy/gate.ts`)**: `shared-preview`·`production` 모든 외부 공개 전 최종 산출물 기준 `Truth Gate` 재검사 + 해시·대상 일치 `approvalId` 검증 필수.

---

## Alternatives Considered

### Alternative A: 기존 `factory/stamp/` 위에서 단일 Next.js 프리뷰 서버만 추가
*   **Pros**: 기존 337개 테스트와 8개 스킬 구조를 유지해 초기 변경량이 작다.
*   **Cons**: 40MB Git 클론·763개 패키지 설치·137KB 프롬프트·닫힌 16×39 카탈로그·Next.js 첫 빌드 수 분 대기가 남는다.
*   **Reason for Rejection**: 사용자 목표("기존 구조에 묶이지 말고 상한 자체를 깨라")에 못 미친다.

### Alternative B: Preview Shell(정적 HTML)과 배포용 HTML 생성기 별도 유지
*   **Pros**: Next.js 의존성을 완전히 없애 번들이 가장 작다.
*   **Cons**: 프리뷰와 배포 코드가 갈라져 L2 React 커스텀 위젯, `launch-factory` 백엔드 업그레이드, `shadcn` 생태계 소유권이 무너진다.
*   **Reason for Rejection**: 동일한 `resolveCandidate` + 67 Base UI + Next.js/Export 단일 컴파일러가 프리뷰 일관성과 확장성을 모두 만족한다.

---

## 5-PR Implementation & Verification Plan

| PR | 범위 | 로컬/CI 통과 기준 (Verification Gate) |
|---|---|---|
| **PR 1** | `packages/sitebrew/` 골격 + `sitebrew mcp` + CLI 파사드 + `safe-path`(읽기/쓰기) + `project`(리비전·소유권·스냅샷) + `preflight`(Win/macOS/Linux, Node `>=22.12`) + 전이 의존성 번들 매니페스트(`sync-assets.mjs`) + 시험 채널 플러그인 연결(기존 8스킬 유지) | `packages/sitebrew` unit test 100% pass, `npm pack --dry-run <= 8MB`, 빈 캐시 Win/macOS/Linux `.tgz` 실설치 → Claude/Codex MCP `initialize`·`tools/list`·`preflight` 성공 실측, `directory-check` `blocks/stops 0` |
| **PR 2** | `SiteIR` Zod + 단일 `resolveCandidate` + 다중 페이지 `Preview Shell` + 최소 Next.js/`output:"export"` 컴파일러 + `Sitebrew Studio`(Host/Origin/Nonce 격리, 3안/3뷰포트, 0토큰 다이얼, `Pin` + `pins_list`/`pins_ack`, 1초 롤백) + `Shared Content Core` | 고정 다중 페이지 fixture의 Shell vs Next.js 교차 렌더링 일치 테스트, 웜 비교 `<= 15s` 실측, Studio Playwright E2E(CSRF/Origin/핀/롤백) |
| **PR 3** | `Design Grammar`(A/B/C + 선언형 위젯 레지스트리) + IP-pinned SSRF 레퍼런스 DNA + `BYO-AI Media Router`(브랜드 SVG + CC0 팩 + `real-required` 가드) + 독립 하드 게이트 + 7축 Self-Heal(`1440/768/375`) + `L2_prepare`/`L2_verify` 별도 origin 실행/소유권 충돌 차단 + `LAW_API_OC` 완화 | DNS-rebinding/SSRF/경로/Truth Gate 단위 테스트, 하드 게이트·Self-Heal 검증, L2 스냅샷→컴파일→충돌보호→롤백 E2E |
| **PR 4** | 7종 배포 어댑터(`deploy_prepare`/`deploy_execute` 공통 `approvalId` 가드, `lastDeploy` 원격 복구) + OG 카드/선택 i18n/`optbrew` 인계(`.sitebrew/project.json`) + `contactLink`·월 0원 정적 폼 + `Launch Add-on`(`static`/`server` 판정·Node `>=24.13` 체크) + **공식 3스킬(`<=7KB`) 및 Claude/Codex 플러그인 전환** | 정적 export 빌드 + 실제 폼 수신/오류 테스트 + 7종 어댑터 mock/dry-run 및 원격 중단 복구 E2E + `optbrew` 인계 스키마 테스트 + 3스킬/플러그인 계약 테스트 |
| **PR 5** | 빈 캐시 3 OS 실측 벤치마크(콜드 설치 `<=45s`, 웜 프리뷰 `<=15s`, 토큰 `<=30%`) + 5개 언어 README/쇼케이스 갱신 + CI/보안 전수 통과 | `ci:verify` + `plugin-checks` + `security` + 실측 벤치 리포트 → `v1.0.0` 일괄 배포·게시 절차 안내 |
