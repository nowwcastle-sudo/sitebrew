---
status: accepted
---

# 0003. Zero-Clone npm 런타임(`sitebrew`), 로컬 MCP 서버 우선, 3스킬 초경량화

40MB 전체 저장소 `git clone`과 763개 패키지 설치(8분)를 없애고, **`packages/sitebrew/`를 단일 npm 패키지(`sitebrew`, 목표 압축 크기 5~8MB)로 분리·발행**한다. 에이전트 통신은 셸 문자열·종료코드 파싱 대신 내장 **로컬 MCP 서버(`sitebrew mcp`)**를 기본으로 사용하고, 사용자 스킬은 `new`·`revise`·`deliver` 3개(각 ~2KB)로 축소한다.

## Considered Options

1. **모노레포 클론 유지 + `npm ci --omit=dev`**: 여전히 `git` 필수 설치와 저장소 전체 다운로드를 요구한다.
2. **Zero-Clone npm 패키지(`sitebrew`) + 내장 MCP 서버 + CLI 동등 파사드 (채택)**: `npx --yes sitebrew@<version> mcp`(또는 글로벌 1회 캐시)로 Git 없이 즉시 기동하며, MCP를 지원하지 않는 셸 환경을 위해 동일한 코어 핸들러를 `sitebrew <cmd> --json` CLI로도 노출한다.

## Consequences

- **OS·런타임 확대**: `robocopy` 등 Windows 전용 의존성을 제거하고 Windows 10/11 · macOS · Linux 공통 지원, Node.js **LTS `>=22.12.0`**(또는 CI 검증된 최저 LTS)로 진입 장벽을 낮춘다.
- **스킬·프롬프트 제거 대상**: `doctor`·`setup`은 MCP/CLI 첫 호출의 자동 사전 점검(`preflight`)으로 흡수하고, `preview`·`runbook`·`guide`는 `deliver`/문서로 이관한다. `Chatbot mode`와 `references/` 90KB 텍스트 덤프는 전면 삭제한다.
- **보안 유지**: `sitebrew` 패키지는 불변 버전(`@X.Y.Z`)으로 핀하며, 외부 서드파티 키를 MCP 환경에 상주시키지 않고 필요 작업에만 스코프 전달한다.
