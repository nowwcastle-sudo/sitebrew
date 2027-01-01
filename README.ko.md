[English](README.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [日本語](README.ja.md)

# Sitebrew

**몇 가지 질문에 답하면, 완성된 웹사이트 세 개가 나옵니다. 마음에 드는 하나를 가지세요.**

Sitebrew는 Claude Code, Codex, Antigravity에서 쓰는 AI 네이티브 웹사이트 스튜디오 플러그인입니다. 만들고 싶은 사이트를 평소 말로 설명하면 서로 다른 후보 세 개를 만들고, `<100ms` 안에 레이아웃·제목 결함을 자동 치유한 뒤 Sitebrew Studio에서 브라우저로 비교·핀 편집해 내 폴더의 Next.js·shadcn/ui 코드(100ms 미만 초고속 정적 `out/` 내보내기 포함)로 가져갑니다. 코드를 직접 쓸 필요도, 시작할 때 API 키도 필요 없습니다. 무료 Cloudflare Workers Static Assets(`wrangler.jsonc`)를 포함한 배포 대상 8종 중 하나를 고르고, 구글·네이버·AI 답변 노출 감사를 `optbrew`에 바로 넘깁니다.

현재 버전 `v2.2.1` · MIT-NC 라이선스 · Windows, macOS, Linux

## 레시피 쇼케이스

| 민원 서비스 | 근거 노트 | 일러스트 브랜드 |
| --- | --- | --- |
| ![민원 서비스](docs/assets/showcase-1.png) | ![근거 노트](docs/assets/showcase-2.png) | ![일러스트 브랜드](docs/assets/showcase-3.png) |

위 세 가지 예시는 가상의 한국어 내용입니다. Sitebrew는 한국어와 영어 사이트를 만듭니다.

## 왜 Sitebrew인가

- **추측 하나가 아니라 진짜 선택지 셋.** 프롬프트 하나를 몇 번이고 다시 쓰는 대신, 완성된 후보 세 개를 나란히 놓고 비교합니다.
- **내 것이 되는 코드.** 결과물은 내 폴더에 들어오는 Next.js·shadcn/ui 프로젝트입니다. 호스팅 빌더도, 종속도 없습니다.
- **지어내지 않습니다.** 전화번호처럼 알려 주지 않은 사실은 표시된 빈칸으로 남깁니다. 법률 문서는 검토되기 전까지 표시가 붙습니다.
- **키 없이도 돌아갑니다.** 키가 없으면 미리보기 모드로 만듭니다. 선택 키를 넣으면 실사 사진, 검토된 법률 문서, 미리보기 링크가 더해집니다.
- **10가지 사이트.** 브랜드, 지역 가게, 온라인 쇼핑몰, 상품 상세, 행사·대기 신청 페이지, 포트폴리오, 공공기관, SaaS, 모바일 앱(PWA), 관리자 대시보드를 한국어나 영어로 만듭니다.
- **움직임과 3D.** 히어로가 움직일 수 있고, 3D 오브젝트 히어로는 이미지 한 장에서 시작합니다(이미지 → 3D 모델). 도구가 없으면 2.5D 이미지로, 그다음 포스터로 물러납니다.
- **필요할 때 뒷단까지.** 회원가입, 결제, 메일, 분석이 필요하면 Node.js `>=24.13.0`에서 `compile`로 Launch Add-on 스캐폴딩을 붙일 수 있습니다.
- **폐루프 자동 치유와 3호스트 훅 가드.** 후보 생성 중 레이아웃·H1 결함을 `<100ms`에 자동 보정하고 `.sitebrew/qa-lessons.jsonl`에 교훈을 축적하며, Claude Code·Codex(Windows PowerShell 포함)·Antigravity 3호스트 훅이 `.sitebrew/` 배포 승인과 미완료 배포를 보호합니다.

## 어떻게 돌아가나

1. **묻기.** `/sitebrew:new` 가 이름, 대상, 연락처, 분위기를 묻습니다. 모르는 것은 건너뛰어도 됩니다.
2. **찍어내기.** 공장이 검증된 부품(블록, 스타일 축, 레시피, 원형)을 조합해 후보 세 개를 만듭니다. 후보마다 배치·접근성·문구 품질 관문을 거칩니다.
3. **고르기.** 보드가 후보 세 개를 나란히 보여 주고, 그중 하나를 고릅니다.
4. **고치기.** `/sitebrew:revise` 로 구획 하나, 색, 글꼴, 움직임, 문구 하나를 바꿉니다.
5. **받기.** `/sitebrew:deliver` 가 고른 사이트를 내 폴더로 옮기고, 공개 전에 채울 것 목록을 함께 줍니다.

## 설치

### 필요한 것

가장 짧은 길은 플러그인(아래 1번)입니다. Claude Code 또는 Codex와 Node >=22.12.0이 필요하고 API 키는 필요 없습니다. 설치 프로그램도 Node >=22.12.0에서 돌아갑니다. 표는 전체 키트와 Windows 설치 프로그램에 필요한 것입니다.

| 항목 | 버전 | 필수 | Windows 설치 |
|---|---|---|---|
| Claude Code 또는 Codex | 최신 | 둘 중 하나 | `winget install Anthropic.ClaudeCode` / `winget install OpenAI.Codex` |
| Node | >=24.13.0 권장, >=22.12.0 최소 | 예 | `winget install OpenJS.NodeJS.LTS` |
| npm | >=11.6.2 | 예 | Node와 함께 설치됨 |
| Git | 최신 | 예 | `winget install Git.Git` |
| Chrome | 최신 | 아니오 | `winget install Google.Chrome` |

플러그인은 저장소를 복제하지 않고 `sitebrew@2.2.1` MCP 런타임을 실행합니다. 전체 키트에는 Node >=24.13.0을 권장하고, 서버 출력과 Launch Add-on에는 필수입니다. PowerShell 설치 프로그램은 일반 사용자로 실행하세요.

### 다섯 가지 중 하나를 고르세요

| 방식 | 이럴 때 |
|---|---|
| 1. 플러그인 | 추천. Claude Code나 Codex에서 Sitebrew를 먼저 써 보고 싶을 때 |
| 2. AI 에이전트 | Claude Code나 Codex가 대신 설치하게 하고 싶을 때 |
| 3. npm | Node가 이미 있을 때 |
| 4. npx | Node가 이미 있고 npx를 즐겨 쓸 때 |
| 5. PowerShell | Node와 Git까지 함께 확인하는 한 줄을 원할 때 |

플러그인 방식은 npm에서 런타임을 실행합니다. npm, npx, PowerShell 설치 프로그램은 전체 키트도 `sitebrew` 폴더에 내려받습니다. 에이전트는 두 방식 모두 안내할 수 있습니다.

#### 1. 플러그인

Claude Code에서:

```text
/plugin marketplace add nowwcastle-sudo/sitebrew#v2.2.1
/plugin install sitebrew@sitebrew
```

Codex에서:

```powershell
codex plugin marketplace add nowwcastle-sudo/sitebrew --ref v2.2.1
codex plugin add sitebrew@sitebrew
```

#### 2. AI 에이전트

아래 글을 Claude Code나 Codex에 붙여 넣으세요. 에이전트는 에이전트용으로 쓴 단계별 안내 [AGENT_INSTALL.md](AGENT_INSTALL.md)를 따라 설치합니다.

```text
Install Sitebrew for me. Read https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/main/AGENT_INSTALL.md and follow it step by step. Ask me before you install any program, and ask me which agent to use. At the end, show me the last lines of the installer output.
```

설치가 도중에 멈추면 종료 코드와 할 일이 [AGENT_INSTALL.md](AGENT_INSTALL.md)에 있습니다.

#### 3. npm

```powershell
npm create sitebrew@2.2.1 sitebrew
```

#### 4. npx

```powershell
npx create-sitebrew@2.2.1 sitebrew
```

두 방식은 옵션이 같습니다. `--dry-run` 은 아무것도 바꾸지 않고 할 일만 보여 줍니다. `--yes` 는 모든 질문에 「예」로 답합니다. `--tool` 은 `claude`, `codex`, `both` 중에서 고릅니다.

#### 5. PowerShell

```powershell
$env:SITEBREW_COMMIT = '86a9320a5bc9eb7043ce079629f945b8cc0d6b8c'; irm https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/86a9320a5bc9eb7043ce079629f945b8cc0d6b8c/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT
```

아무것도 설치하지 않고 할 일만 보려면:

```powershell
$env:SITEBREW_WHATIF = '1'
$env:SITEBREW_COMMIT = '86a9320a5bc9eb7043ce079629f945b8cc0d6b8c'; irm https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/86a9320a5bc9eb7043ce079629f945b8cc0d6b8c/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT
Remove-Item Env:SITEBREW_WHATIF
```

## 첫 사이트 만들기

빈 폴더에서 Claude Code를 열고 실행하세요.

```text
/sitebrew:new
```

`/sitebrew:new`는 실행 환경을 점검하고 후보가 준비되면 Studio를 엽니다. 수정은 `/sitebrew:revise`로, 컴파일과 배포는 `/sitebrew:deliver`로 합니다. Codex에서는 sitebrew new 스킬을 요청하세요. [플러그인 안내](plugins/sitebrew/README.md)를 참고하세요.

## 개발자용

저장소는 세 부분으로 나뉩니다. `packages/sitebrew/`의 MCP 런타임·컴파일러, `packages/create-sitebrew/`의 설치기, `plugins/sitebrew/`의 Claude Code·Codex 플러그인입니다. 디자인·레시피 원천은 `registry/factory/`와 `references/`에 있으며 `npm run sync:assets`로 `packages/sitebrew/assets/`에 묶습니다.

```bash
git clone https://github.com/nowwcastle-sudo/sitebrew.git
cd sitebrew
npm test
```

PR을 열기 전에는 아래 검사를 실행하세요.

```bash
npm run check:assets
npm run plugin:test
npm run version:check
node --test ci/*.test.mjs
```

저장소 구조는 [CLAUDE.md](CLAUDE.md), 기여 절차는 [CONTRIBUTING.md](CONTRIBUTING.md)에 있습니다.

## 기여하기

기여를 환영합니다. 버그 제보, 아이디어, 새 레시피나 블록, 번역 모두 좋습니다. 시작하려면 [CONTRIBUTING.md](CONTRIBUTING.md)를 읽어 주세요. 짧습니다.

## 라이선스

MIT 비상업 라이선스(`MIT-NC`). 개인·교육·연구 및 비상업적 목적으로 무료로 사용할 수 있으며, Sitebrew의 상업적 이용·유료 호스팅·유상 재배포에는 사전 서면 허가가 필요합니다. [LICENSE](LICENSE)와 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)를 보세요.

## 릴리스 기록

| 태그 | 날짜 | 바뀐 것 | 기록 |
|---|---|---|---|
| `v2.2.1` | 2027-01-01 | 100ms 미만 초고속 정적 내보내기(`out/`), Cloudflare Workers Static Assets 배포(`wrangler.jsonc`), `<100ms` 디자인 후보 자동 치유 및 `.sitebrew/qa-lessons.jsonl` 폐루프 학습과 2줄 즉시 처방(`craft_remediation`), 3호스트(Antigravity·Claude Code·Codex Windows PowerShell) 훅 가드, 고밀도 AI 네이티브 레퍼런스 개편. | — |
| `v2.1.0` | 2026-12-28 | 에이전트가 페이지 전체를 일반 파일로 설계하거나, 일반 웹사이트를 넘기면 Sitebrew가 받아들입니다. Sitebrew는 주신 사실을 묶어 두고, 실제 브라우저에서 페이지를 검사하며, 디자이너가 덧붙인 문장은 주인이 정할 때까지 기다립니다. 새 게시 검사: 첫 화면에 연락처와 영업시간이 있어야 하고, 돌봄·전문직 문의 양식에는 동의 칸과 '예약이 아닙니다' 안내가 필요하며, 연결된 양식에는 개인정보 처리방침 쪽이 필요합니다. `compile`은 어느 후보를 골랐는지 되묻습니다. 카카오톡·네이버 버튼, 지도 링크, 사업자 정보, 사실만으로 쓰는 LocalBusiness 데이터와 소유 확인 태그, 사진의 위치 정보 삭제, 사이트에서 직접 제공하는 글꼴도 새로 들어갔습니다. 설치기·플러그인·정적 사이트는 Node.js 22.12에서 돌아갑니다(서버 출력과 Launch Add-on은 24.13). AI가 채점한 72쌍의 블라인드 비교(상대: frontend-design 스킬을 쓴 Claude)에서 위험하게 지어낸 주장은 7건 대 120건이었습니다(마지막 수정 전 빌드). 겉모습은 뚜렷이 앞서지 못했습니다. | — |
| `v2.0.1` | 2026-12-27 | 버전마다 npm으로 한 번 설치한 뒤 Node가 MCP를 직접 실행합니다. 각 앱이 자체 세션을 관리합니다. | — |
| `v2.0.0` | 2026-12-09 | 6개 히어로 계열의 순수 AST 레이아웃 22종을 제공합니다. 레시피별 라이트·다크 팔레트는 WCAG AA를 충족하며 즉시 전환할 수 있습니다. Studio는 조작부 5개와 선택한 요소에 붙는 편집창을 제공합니다. 이미지가 없으면 빈칸으로 표시하고, 키 설정 안내창은 키를 채팅에 노출하지 않습니다. 실제 브라우저의 DOM과 한글 타이포그래피 검사를 확대하고, 간결한 스킬을 갱신했으며 Gemini·OpenAI·xAI 키를 지원합니다. | — |
| `v1.0.0` | 2026-12-08 | Windows, macOS, Linux에서 저장소 복제 없이 쓰는 `sitebrew` MCP 런타임, Sitebrew Studio, 배포 대상 7종, 스킬 3개, `optbrew` 인계. 설치 커밋을 고정하고 키트 해시를 검증합니다. 자격 증명 전달 범위를 제한하고 레시피 화면 3종을 추가했습니다. | — |
| `v0.2.9` | 2026-11-27 | 토스페이먼츠 시험 전용 구독 조립과 모의 결제 흐름 추가; 운영 결제 및 공식 테스트 상점 검증은 아직 지원하지 않음. | — |
| `v0.2.8` | 2026-11-24 | 유지보수 릴리스. 의존성: 저장소 루트·출시 키트·템플릿·생성물의 next 16.4.6(보안 수정판)과 npm 마이너·패치 7건 · web-factory: 상품 목록(그리드 카드·순위 목록)의 가격이 페이지의 로캘을 따름 · palette-lib 함수 시험 추가 · CI 수정: e2e-admin 시드 preload 가 Windows 에서 동작하고 gitleaks 트리 검사가 LF 를 그대로 유지 · v0.2.7 동작 변경 문구를 실제 조건으로 고침 | — |
| `v0.2.7` | 2026-11-13 | 보안 릴리스(daybreak 검토). web-factory: 자식 프로세스에 비밀 환경 변수를 넘기지 않음 · npm·npx·vercel 을 셸 없이 신뢰한 절대 경로로 실행 · 로컬 파일 경로 검사(네트워크 경로·링크·경로 이탈) · 레지스트리 의존을 잠금의 정확한 판으로 고정 · 외부 내려받기를 호스트·크기·리디렉션으로 제한 · 미리보기 터널 시작 경쟁을 고치고 QA 서버를 이 컴퓨터에만 열기 · 로고·파비콘 SVG 를 허용 목록으로 검사 · 폼 멱등 키를 포트까지 전달 · 로고 관문이 숨김·투명 로고를 거절하고 브랜드 색 검사가 그림이 덮은 색을 세지 않음. 출시 키트: 뉴스레터 확인을 POST 로 · 환불·배송 경합 · 구독 유지 제안은 한 번만 · 업로드 주소 재사용 막음 · 요청 본문을 상한까지만 읽음 · 계정마다 푸시 구독 상한 · 가입 응답이 이메일 등록 여부를 드러내지 않음 — **동작 변경: 인증 메일(`verifyEmail`)과 기존 계정 안내 메일(`existingAccount`) 메일러가 둘 다 있을 때만 가입 응답 기본값이 conceal 이 되어 새 계정은 메일 인증 전 로그인할 수 없음(`signUpEnumeration: "reveal"` 로 끌 수 있음)**. 설치: PowerShell 줄이 릴리스 커밋을 고정할 수 있고 옮겨진 태그를 거절. 의존성: next 16.4.5, hono 4.13.16 | — |
| `v0.2.6` | 2026-11-06 | 기능 판: 후보 세 개를 실제 사이트로 나란히 비교(`npm run board:direction -- <run> --serve`) · 브리프의 로고가 세 후보 머리글에 모두 올라가고, 로고가 없으면 시안 6개를 제안 · 선택 기능 예시 정보(`--sample-facts`) — 모든 쪽에 예시 띠가 뜨고 실제 답으로 바꾸기 전에는 `deliver` 가 멈춤 · 브랜드 첫 색이 주색이 됨 · 재료 계열·거리 규칙·선택 질문(포지셔닝)으로 후보끼리 더 다르게 · 마감 리뷰 루프 · 머리글 로고·브랜드 색 노출 새 관문 · 플러그인 스킬 `new`·`deliver`·`revise` 갱신 · web-factory v0.0.16 + launch-factory v0.2.2 (내부 버전) | — |
| `v0.2.5` | 2026-11-02 | 패치 판: 관리자 표가 화면 언어와 시간대를 따름 — `data-table` 블록의 날짜·숫자·정렬·거르기 선택지 · 출시 키트 템플릿 사본도 같이 맞춤 · 의존 패키지 갱신(@hono/node-server 2.1.3, systeminformation 5.33.16, posthog-js 1.438.21, posthog-node 5.57.2, lucide-react 1.59.0, react-resizable-panels 4.14.8, playwright 1.64.1 과 @axe-core/playwright 4.14.0, pglite 0.5.11 과 pglite-tools 0.4.11, typescript-eslint 8.72.0) · 나머지 키트와 플러그인 스킬은 그대로 · web-factory v0.0.16 + launch-factory v0.2.2 (내부 버전) | — |
| `v0.2.4` | 2026-10-26 | 패치 판: 의존 패키지 갱신만 — react·react-dom 19.3.1 · @base-ui/react 1.9.0 · @tabler/icons-react 3.49.0 · react-resizable-panels 4.14.6 · drizzle-orm 0.45.4 · posthog-js 1.438.12 와 posthog-node 5.55.2 · resend 6.32.1 · react-day-picker 10.0.2 · 키트와 플러그인 스킬은 그대로 · web-factory v0.0.16 + launch-factory v0.2.2 (내부 버전) | — |
| `v0.2.3` | 2026-10-26 | 패치 판: 플러그인 스킬 8개를 다듬음 — 분기 안내와 종료 코드 표가 더 분명해짐 · 규칙마다 한 곳에만 둠 · 설치 스킬에 Node.js 가 없을 때의 경로 추가 · 설치 안내에 정확한 릴리스 태그 확인과 Windows 에서 안전한 npm 사용 · 키트가 읽는 위치와 맞춘 브라우저 확인 · new 의 인계가 더 안전해짐 · deliver 의 건너뛰기 사유가 늘어남 · web-factory v0.0.16 + launch-factory v0.2.2 (내부 버전) | — |
| `v0.2.2` | 2026-10-25 | 스킬 감사 반영: doctor 스킬이 직접 설치하지 않고 설치 스킬로 넘김 · deliver 가 Vercel 미리보기 링크와 임시 공개 주소를 구분함 · revise 에 종료 코드 표 하나, runbook 은 장 파일을 장 단위로 읽음, new 는 빌드 시간을 측정 1회 기준으로 표시 · 플러그인 안내에 설치·런북 스킬 추가 · QA 페이지에서 실제 사람 이름 제거 · web-factory v0.0.16 + launch-factory v0.2.2 (내부 버전) | — |
| `v0.2.1` | 2026-10-25 | 패치 판: shadcn 4.22.1을 한 곳에서 정확 고정(중첩 zod 공지 해소) · 광고 도착 쪽은 기본 noindex · 상품 목록에 ItemList, 행사 랜딩에 Event 구조화 데이터 · 공유 그림에 브랜드 로고 · 행사 랜딩 브리프가 일시·장소를 질문 · 레시피 추가 검증이 안내 문서를 그대로 따름 · web-factory v0.0.16 + launch-factory v0.2.2 (내부 버전) | — |
| `v0.2.0` | 2026-10-24 | 키 없이 mock 모드로 도는 뒷단 모듈(쇼핑·한국 결제, 예약, 알림·푸시, 후기, 검색, 저장소, 뉴스레터, 내 요청, 관리자) · Cloudflare 임시 터널로 만드는 공유 미리보기 링크 · 사이트를 쓰기로 정한 뒤에 보이는 주인용 안내와 런북 · 챗봇인지 에이전트인지 알아보는 스킬과, 빠진 것을 깔아 주는 새 설치 스킬 · web-factory v0.0.14 + launch-factory v0.2.0 (내부 버전) | — |
| `v0.1.2` | 2026-10-16 | 플러그인 디렉터리 심사 대응: doctor 가 클론 주소를 compat.json 에서 읽음, 플러그인 README 에 네트워크 호출 표, 릴리스 안내에 GitHub 릴리스 단계 추가, launch 킷 lucide-react 1.53.0 | — |
| `v0.1.1` | 2026-10-15 | Claude 플러그인 디렉터리 등록 준비: 줄바꿈 규칙이 더 이상 `plugins/sitebrew`에 닿지 않음, 플러그인 아이콘, 더 분명한 doctor 안내, 설치 방법 5가지, AGENT_INSTALL.md와 CONTRIBUTING.md | — |
| `v0.1.0` | 2026-10-15 | 첫 공개 릴리스 · web-factory v0.0.13 + launch-factory v0.1.2 (내부 버전) | — |
