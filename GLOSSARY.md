# Sitebrew Domain Glossary

Sitebrew의 도메인 어휘 정본이다. 모든 코드, MCP 스키마, 스킬 문서, 사용자 UI는 아래 용어를 따른다.

## Language

**Site IR (`site.ir.json`)**:
페이지 목록(`pages[]`), 전역 내비게이션(`globals`), 미디어 슬롯(`assets[]`), 섹션, 디자인 토큰, 검증된 사실을 포함하는 단일 정규 중간 표현.
_Avoid_: `06-pages.json`, `brief+sitemap+variants`, `raw site JSON`

**Preview Shell**:
사전 컴파일되어 별도 `next build`나 `node_modules` 복사 없이 `Site IR`만으로 3개 후보를 수 초 안에 그리는 단일 브라우저 런타임.
_Avoid_: `preview app`, `stamp template clone`, `direction-board`

**Candidate**:
하나의 요청에서 생성되는 서로 다른 세 가지 디자인 시안(`A: Proven Craft`, `B: Reference-Synthesized`, `C: Bespoke Frontier`).
_Avoid_: `draft`, `variant`, `option 1/2/3`, `safe/new/bold`

**Shared Content Core**:
세 후보가 공유하는 검증된 비즈니스 사실과 기본 카피 1벌로, 후보별로는 헤드라인·톤 델타만 덧붙여 토큰 낭비를 막는 단위.
_Avoid_: `04-content` × 3, `full triple copy`

**Design Grammar**:
67개 Base UI 프리미티브와 스타일 축 물리법칙 위에서 닫힌 카탈로그 밖의 커스텀 인터랙티브 섹션을 조합하는 규칙 체계.
_Avoid_: `16×39 matrix`, `template library`

**Sitebrew Studio**:
로컬 호스트(`127.0.0.1`)에서 실행되어 3안 비교, 뷰포트 전환, 토큰 직접 조정, 핀 피드백, 1클릭 배포를 제공하는 브라우저 제어 표면.
_Avoid_: `board.html`, `compare server`, `no-code canvas`

**Design Dial**:
LLM 토큰을 0원 쓰면서 브랜드 색상, 글꼴, 모서리, 여백 밀도, 다크 모드를 즉시 전환하는 Studio 조작자.
_Avoid_: `axis knob`, `revise-axis`

**Pin Feedback**:
사용자가 Studio 화면의 특정 요소를 클릭해 남긴 수정 메모로, 요소 식별자와 의도를 담아 로컬 MCP 세션으로 전달되는 요청.
_Avoid_: `inline comment`, `annotation ticket`

**L1 Structured Revision**:
색·글꼴·여백·섹션 교체 등 결정론적 규칙과 Design Dial/Grammar로 처리하며 2개 대안을 비교할 수 있는 수정.
_Avoid_: `axis revision`, `standard revise`

**L2 Escape-Hatch Revision**:
L1 규칙 밖의 기능·레이아웃 요청을 위해 에이전트가 대상 프로젝트 코드를 직접 수정하되, 사전 스냅샷과 사후 검증을 동반하는 수정.
_Avoid_: `manual hack`, `raw edit`

**Pre-Show Self-Heal**:
후보 화면을 사용자에게 보여주기 직전 자동으로 `1440/768/375` 뷰포트를 렌더링해 하드 게이트와 7축 품질 점수를 판정하고 기준 미달 항목을 교정하는 루프.
_Avoid_: `07-qa`, `finish-review`

**Truth Gate**:
사용자가 확인하지 않은 전화번호·주소·가격·후기 등의 날조나 예시 문구 잔존을 탐지하고 미확인 상태로의 공개 배포를 차단하는 검증.
_Avoid_: `sample-facts check`, `placeholder blocker`

**AI-Slop Gate**:
반복 3열 카드 그리드, 상투적 AI 문구, 한글 `word-break: keep-all` 누락, 대비 부족 등 템플릿 티를 차단하는 디자인 품질 검증.
_Avoid_: `marketing-gate`, `ai-tell check`

**BYO-AI Media Router**:
사용자 보유 미디어 수단(`CUSTOM_MEDIA_DIR`, 로컬/구독 이미지 생성기, Pexels)과 제로키 브랜드 맞춤 SVG/CC0 팩을 우선순위에 따라 연결하는 라우터.
_Avoid_: `HIGGSFIELD_DIR`, `05-media`

**Deploy Adapter**:
생성된 사이트 번들을 대상 호스팅(`instant-share`, `vercel`, `cloudflare-pages`, `github-pages`, `netlify`, `aws`, `docker`)으로 내보내거나 배포하는 교체 가능 모듈.
_Avoid_: `deploy-preview`, `tunnel script`

**Living Site Manifest (`.sitebrew/project.json`)**:
배포된 사이트 폴더 안에 저장되어 이후 언제든 재수정(`revise`)과 재배포(`deliver`)를 이어갈 수 있게 하는 프로젝트 상태 파일.
_Avoid_: `out/my-site`, `deliver receipt`

**Launch Add-on**:
회원가입, 로그인, 결제, 메일, 분석, 데이터베이스가 필요할 때만 선택적으로 결합하는 백엔드 기능 확장(`outputMode: "server"` 및 외부 Launch Add-on 연동).
_Avoid_: `product mode`, `mandatory backend`
