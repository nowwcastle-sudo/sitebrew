# Sitebrew → Optbrew SEO/GEO/AI-Search Handoff Contract

Sitebrew와 `optbrew`는 역할이 겹치지 않도록 책임을 엄격히 분리한다.

## 책임 경계

| 영역 | `sitebrew` 전담 | `optbrew` 전담 |
|---|---|---|
| 기본 HTML 시맨틱 | `<html lang>`, `<title>`, `<meta description>`, 단일 `<h1>`, canonical URL | 검색 의도 기반 타이틀/메타/답변문 최적화 |
| 크롤링 뼈대 | 라우트 목록 기반 `sitemap.xml`·`robots.txt` 기본 골격 | 고급 크롤링/색인 규칙·봇 정책 진단 |
| 공유·다국어 | 브랜드 로고/컬러 기반 **자동 OG 공유 카드** + **선택 i18n 라우팅** | 다국어 `hreflang`·지역 검색 최적화 |
| 검색/AI 최적화 | **구현하지 않음** | SEO · NEO(네이버) · AEO · GEO · LLMO 감사, `llms.txt` 작성, 고급 JSON-LD 최적화, `fixes.md` 로컬 수정 및 동일 조건 재검증 |

## 인계 페이로드 (`.sitebrew/project.json` → `handoff.optbrew`)

`sitebrew`가 `deliver`(`sitebrew_compile`)를 완료할 때 아래 JSON 객체를 `.sitebrew/project.json`에 기록한다. `optbrew`는 이 파일을 읽어 별도 재질문 없이 감사를 시작할 수 있다. `siteDir`은 프로젝트 루트 기준 상대 경로 `"."`로 기록되어 이동·공유 시 머신 절대 경로에 묶이지 않는다.

```json
{
  "schemaVersion": "2.0.0",
  "handoff": {
    "optbrew": {
      "siteDir": ".",
      "siteUrl": "https://example.pages.dev",
      "locale": "ko",
      "locales": ["ko", "en"],
      "routes": ["/", "/pricing", "/contact"],
      "brandEntity": {
        "name": "브랜드명",
        "archetypePreset": "local"
      },
      "verifiedFacts": {
        "phone": "02-000-0000",
        "address": "확인된 주소"
      },
      "readyForAudit": true,
      "truthGatePassed": true
    }
  }
}
```

## 프리뷰 모드별 동작 (`optbrew preview`)

- **정적 프리뷰 — `siteUrl` 미지정(배포 전)**: `sitebrew_compile` (`outputMode: "static"`)에 `siteUrl`을 주지 않으면 상대 경로 canonical과 `Sitemap: /sitemap.xml`을 생성한다. `optbrew preview --dir <project-dir>`은 이를 배포 전 상태로 인식해 `canonical-consistent`와 `robots-has-sitemap`을 `unknown` (`reason: "preview_site_url_unset"`, `applicable: false`)으로 처리하므로 P0/P1/P2 오탐 실패가 나지 않는다.
- **정적 프리뷰 — `siteUrl` 지정(루프백 검증)**: `siteUrl`이 지정되면 `optbrew preview --dir <project-dir>`은 로컬 루프백(`http://127.0.0.1:<port>/`)에서 서빙하더라도 `handoff.optbrew.siteUrl`의 origin을 기준으로 `canonical-consistent`, `robots-has-sitemap`, 다국어 `hreflang-valid`를 일치 검증한다.
- **서버 모드(`outputMode: "server"`)**: 정적 내보내기(`out/` 또는 `.sitebrew/static-preview/`) 없이 서버 빌드만 있는 프로젝트에 `optbrew preview --dir <project-dir>`을 실행하면 `optbrew`가 Next.js 서버를 먼저 실행한 뒤 `optbrew preview http://127.0.0.1:3000`으로 점검하도록 안내한다.

## 전달 UX 원칙

- `sitebrew` `deliver` 완료 시: 사용자는 기본 사이트 + OG 카드 + `sitemap.xml`을 즉시 얻고, 검색/네이버/AI 인용 점수를 끌어올리고 싶을 때만 `optbrew` 스킬을 이어서 실행하도록 1줄로 안내한다.
- `sitebrew`는 `llms.txt`나 검색 순위 점수를 자체 생성·보증하지 않는다.
