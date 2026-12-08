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

`sitebrew`가 `deliver`를 완료할 때 아래 JSON 객체를 `.sitebrew/project.json`에 기록한다. `optbrew`는 이 파일을 읽어 별도 재질문 없이 5개 프로필 감사를 시작할 수 있다.

```json
{
  "schemaVersion": "1.0.0",
  "handoff": {
    "optbrew": {
      "siteDir": "./",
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

## 전달 UX 원칙

- `sitebrew` `deliver` 완료 시: 사용자는 기본 사이트 + OG 카드 + `sitemap.xml`을 즉시 얻고, 검색/네이버/AI 인용 점수를 끌어올리고 싶을 때만 `optbrew` 스킬을 이어서 실행하도록 1줄로 안내한다.
- `sitebrew`는 `llms.txt`나 검색 순위 점수를 자체 생성·보증하지 않는다.
