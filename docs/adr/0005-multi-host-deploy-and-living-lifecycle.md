---
status: accepted
---

# 0005. 멀티 호스트 배포 어댑터, 월 0원 운영 기본값, Living Site 생애주기

`deliver`의 Vercel 프리뷰 단일 경로, `LAW_API_OC` 미설정 시 무조건 공개 차단, 일회성 폴더 복사 한계를 폐기하고 **플러그인 가능한 멀티 호스트 배포 어댑터 + 월 0원 운영 기본값 + `.sitebrew/project.json` 영구 재수정 루프**를 도입한다.

## Considered Options

1. **기존 Vercel preview 전용 + `runbook` 90KB 텍스트 안내**: 비개발자는 토큰·환경변수 벽에 막히고, 타 클라우드(Cloudflare/AWS/GitHub Pages) 선택 자유가 없다.
2. **어댑터 기반 멀티 호스트 배포 + Living Site Manifest (채택)**:
   - **7종 배포 대상 (`instant-share`, `vercel`, `cloudflare-pages`, `github-pages`, `netlify`, `aws`, `docker`)**: 직접 업로드·임시 공유(`deployed`/`temporary`)와 CI 워크플로·Dockerfile 내보내기(`exported`)를 구분한다. Vercel은 `vercel login` 브라우저 로그인을 우선 지원하고 승인 기반 `--prod`를 허용한다.
   - **월 0원 문의 경로 + OG/i18n/`optbrew` 경계 분리**: 정적 문의 `<form>`은 실제 수신 엔드포인트(Cloudflare Workers, Formspree, Web3Forms)만 사용하고 `mailto`는 연락 링크(`contactLink`)로만 제공해 기존 폼 규칙(`marketing-site.mjs`)을 지킨다. `sitebrew`는 기본 HTML 시맨틱(`sitemap.xml`, `robots.txt` 기본 뼈대), 브랜드 **자동 OG 공유 카드**, **선택 i18n 라우팅**만 맡고, SEO·NEO(네이버)·AEO·GEO·LLMO 감사와 `llms.txt`·고급 JSON-LD 최적화는 `optbrew` 인계 계약(`docs/handoffs/optbrew-seo-geo.md`)으로 넘긴다.
   - **DB·백엔드 호환 경계 (`outputMode: "static" | "server"`)**: 기본은 서버/DB 0원 정적 사이트(`static`, Node `>=22.12`)다. 회원가입·결제·Postgres DB(Supabase/Neon/AWS RDS/자체 Postgres)는 `Launch Add-on`(`server`)으로만 결합하며, 활성화 시 Node `>=24.13`·서버 지원 호스트·`DATABASE_URL`/마이그레이션을 사전 점검하고 `static` 전용 배포 대상은 차단한다.
   - **`LAW_API_OC` 완화**: 미설정 시에도 `Truth Gate`만 통과하면 빌드·배포가 가능하며, 한국 상업·개인정보 원형(`commerce`, `detail`, `saas`, `local`)에 한해 법무 확인 권장 경고를 표시한다.
   - **Living Site 생애주기**: `deliver`된 폴더에 `.sitebrew/project.json`(버전, 상대 `irPath`, `revision`, `outputMode`, `adapterId`, `remoteProjectId`, `lastDeploy`, `handoff.optbrew`)을 기록해 며칠·몇 달 뒤에도 해당 폴더에서 `revise` → `deliver` 재배포가 동작한다.

## Consequences

- **안전 가드 (`deploy_prepare` → `deploy_execute`)**: 모든 외부 공개(`shared-preview`, `production`)는 최종 출력 산출물의 `Truth Gate` 재검사 + 산출물 해시·호스트·목적지에 묶인 일회용 `approvalId`를 통과해야 실행된다. 산출물이 변경되면 승인은 무효화된다.
- **비밀값 격리**: 배포 어댑터는 사용자 로컬 CLI 세션(`wrangler login`, `vercel login`, `gh auth`, `aws sso`)을 우선 사용하고, 토큰 문자열을 `.sitebrew/project.json`이나 대화 로그에 저장하지 않는다. 원격 배포 중단 복구를 위해 `lastDeploy.status = "pending"` 영수증을 기록하고 재시도 전 원격 상태를 조회한다.
