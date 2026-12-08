---
status: accepted
---

# 0001. Clean-Room v1.0 코어 분리 및 5대 핵심 자산 선별 이식

`v0.2.x`의 78분 스탬핑 파이프라인(`factory/stamp/`), 152KB 단일 바인더(`site-bind.mjs`), 8개 스킬(137KB), 모노레포 강제 클론 구조의 내부 하위 호환을 끊고(`v0.2.10`을 Git 태그로 보존), `packages/sitebrew/` 아래 **Clean-Room `v1.0` 코어**를 새로 구축한다.

## Considered Options

1. **기존 `factory/stamp/` 위 점진 리팩터링**: 337개 레거시 테스트와 `v0.2` 단계 파일(`01`~`08`) 계약을 유지한 채 패치. 78분 빌드 접착 코드와 `site-bind.mjs`(152KB)·`gen-pages.mjs`(120KB) 결합도가 모든 개선 속도를 깎아먹는다.
2. **Clean-Room `v1.0` 코어 + 핵심 자산 5종 이식 (채택)**: 기존 저장소에서 검증된 5대 핵심 자산만 순수 모듈로 이식하고 실행 엔진·플러그인 표면·스킬을 새로 설계한다.

## Consequences

- **이식하는 5대 자산 (전이 의존성 번들링)**: ① `registry/factory/ui-src/` 67개 Base UI 프리미티브와 전이 의존성(`base.css`, `cn-*` 훅, 아이콘, 유틸리티), ② `registry/factory/recipes/` 16개 디자인 DNA·팔레트·서체 페어·`HEROES` 카탈로그(`r11-nocturne`은 운영자 검증 전 기본 제외 정책 유지), ③ 사실 날조 방지(`sample-facts`·`needs-check`·`safe-path`) 규칙, ④ `factory/qa/` 접근성(`judgeA11y`)·대비·히트영역(`hitJudge`)·거리(`visual-distance`) 검증 규칙, ⑤ `launch-factory/` 백엔드(선택 `Launch Add-on`, Node `>=24.13` 서버 모드 전용).
- **격리·폐기**: `Chatbot mode`, `01`~`08` 다단계 강제 셸 왕복, `site-install.mjs`의 3중 `robocopy`/`next build` 프리뷰 경로는 `v1.0` 런타임에 포함하지 않는다.
- **되돌림/보존**: `v0.2` 사용자 및 기존 레지스트리 소비자(`npx shadcn add ...#v0.2.x`)는 Git 태그로 영구 보존된다.

(고정된 버전: 본 개편의 단일 통합 출시 버전은 **`v1.0.0`**이다.)
