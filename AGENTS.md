# Sitebrew — Agent Entrance

짧은 입구는 [`CLAUDE.md`](CLAUDE.md)에 있습니다.
- 런타임·컴파일러: `packages/sitebrew/` (`npm test`)
- 번들 자산 원천 동기화: `npm run sync:assets` / `npm run check:assets`
- 플러그인 계약 및 스킬: `plugins/sitebrew/` (`npm run plugin:test`, `SKILL.md` 합계 <= 9216 bytes)
- CI 및 릴리스 검증: `ci/` (`npm run version:check`, `node --test ci/*.test.mjs`)
