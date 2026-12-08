---
status: accepted
---

# 0002. 정규 Site IR 기반 5초 제로빌드 프리뷰 및 단일 Next.js 출력 컴파일러

비교 단계에서 후보 3개마다 `next build`를 3번 실행하던 구조를 폐기하고, **정규 `Site IR`(`site.ir.json`) → 사전 컴파일된 단일 `Preview Shell` 즉시 렌더링(0 `next build`, 목표 5~15초)**으로 전환한다. 최종 내보내기(`deliver`) 시에만 선택한 1개(또는 L2 수정 결과)를 표준 **Next.js App Router + `output: "export"` 정적 번들 지원 프로젝트**로 컴파일한다.

## Considered Options

1. **단일 Next.js 프리뷰 서버(`/preview/[slot]`)**: 3중 빌드는 막지만 여전히 사용자 PC에서 첫 `npm install` + `next dev`/`next build` 수 분 대기가 필요하다.
2. **이원 컴파일러(정적 HTML 전용 + Next.js 별도 생성기)**: 두 렌더링 엔진 간 CSS·동작 드리프트가 발생해 "프리뷰와 배포 결과가 다른" 결함을 만든다.
3. **Site IR + 사전 번들된 Preview Shell + 단일 Next.js/Export 컴파일러 (채택)**: Preview Shell이 67개 Base UI 컴포넌트와 스타일 축 CSS를 사전 컴파일해 내장하고, `site.ir.json`을 받아 브라우저에서 즉시 3안을 그린다. 최종 출력은 동일 컴포넌트를 쓰는 Next.js 프로젝트 1개 경로로 통일한다.

## Consequences

- **속도**: 3안 비교 프리뷰가 78분 → **5~15초**(노드/브라우저 기동 포함)로 단축된다.
- **일관성**: Preview Shell과 최종 Next.js 컴파일러가 동일한 토큰 계약과 UI 프리미티브를 공유해야 하며, L2 자유 코드 수정이 발생한 이후의 비교/프리뷰는 해당 프로젝트 로컬 Next.js dev 서버(HMR)를 통해 Studio iframe에 연결한다.
- **정적 배포 호환**: Next.js `output: "export"` 경로를 기본 지원해 서버리스·정적 호스트(Cloudflare Pages, GitHub Pages, Netlify, S3)에 Node 서버 없이 배포된다.
