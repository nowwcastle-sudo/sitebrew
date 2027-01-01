
# Sitebrew v2.2.1

Node.js `>=22.12.0`에서 동작합니다. `outputMode: "server"`에는 Node.js `>=24.13.0`이 필요합니다.

| 명령 | 동작 |
| --- | --- |
| `sitebrew mcp` | 표준 입출력으로 MCP를 시작합니다. 한 줄 JSON과 `Content-Length` 프레임을 지원합니다. |
| `sitebrew preflight --json --project .` | Node 버전, 브라우저, 배포 CLI를 확인하고 로컬 프로젝트를 등록합니다. |
| `sitebrew new --json --project ./my-site --input brief.json` | `brief`, `contentCore`와 선택 사항인 `deltas`로 후보 세 개를 만들고 리비전 1을 저장합니다. |
| `sitebrew revise --json --project ./my-site --input patch.json` | `mode: "L1"`, `expectedRevision`, `payload`로 Site IR을 수정합니다. |
| `sitebrew revise --json --project ./my-site --mode undo --expected-revision 2` | 이전 스냅샷을 리비전 3으로 복원합니다. `--target-revision`으로 복원 대상을 지정할 수 있습니다. |
| `sitebrew studio --json --project ./my-site` | Studio를 열고 로컬 접속 주소를 JSON으로 한 줄 출력합니다. |
| `sitebrew deliver --json --project ./my-site` | 선택한 후보를 Next.js 소스로 컴파일합니다. |
| `sitebrew deploy --json --project ./my-site --target vercel` | 배포 대상(`instant-share`, `vercel`, `cloudflare-workers`, `cloudflare-pages`, `netlify`, `github-pages`, `aws`, `docker`)의 승인 정보를 준비하고, `--approval-id` 또는 `--target`·`--visibility`·`--artifact-hash` 확인 후 실행합니다. |

`--input`은 UTF-8 JSON 객체 파일을 받습니다. 예를 들어 `patch.json`에 아래 내용을 저장하면 브랜드의 기본 색을 수정합니다.

```json
{
  "mode": "L1",
  "expectedRevision": 1,
  "payload": { "brand": { "colors": { "primary": "#21645a" } } }
}
```

`CUSTOM_MEDIA_DIR`에 로컬 미디어 폴더를 지정할 수 있습니다. 비어 있으면 기존 `HIGGSFIELD_DIR`를 읽습니다. `--media`로 해당 호출의 경로를 지정할 수 있습니다. `preflight --require-server true` 또는 `--node true`로 서버 모드의 Node 최소 버전을 확인합니다.

프로젝트 상태와 스냅샷은 `.sitebrew/`에 저장됩니다. 복원은 선택한 리비전의 IR, 관리 파일, 핀을 되돌린 뒤 새 리비전과 `restoredFromRevision`을 기록합니다. MCP로 이어서 작업할 때는 같은 세션에서 프로젝트를 먼저 등록합니다.

## 후보 품질과 레퍼런스

`sitebrew_extract_reference`에 `projectId`와 `url` 또는 `imagePath` 하나를 넘깁니다. 이미지 경로는 등록한 미디어 폴더를 기준으로 읽습니다. 미디어 폴더 등록을 생략하면 프로젝트 폴더를 기준으로 읽습니다. 반환된 `referenceDna`를 후보 생성 입력에 넣으면 B안의 스타일에 반영합니다.

후보 생성 결과의 `qaReport`에서 점수와 개별 필수 검사를 확인할 수 있습니다. `runBrowserSmoke: true`를 입력하면 설치된 브라우저에서 1440·768·375px의 넘침과 터치 영역을 측정합니다. 브라우저 미측정은 `unmeasured`로 표시합니다. 원본 사진이 필요한 칸의 대체 이미지는 미리보기 전용입니다.

## L2 수정

1. `sitebrew_revise`에 `mode: "L2_prepare"`, `expectedRevision`, `payload.targetSectionId`를 넘깁니다.
2. 반환된 `workspaceRelDir`의 `allowedPaths`에 기본 내보내기 함수와 정적 JSX로 작성한 컴포넌트를 저장합니다. JSX 안에서 쓸 수 있는 요소는 제목·문단·표·목록·펼침 항목 등 의미가 정해진 HTML 요소입니다.
3. 같은 개정 번호로 `mode: "L2_verify"`와 `payload.l2SessionId`를 넘깁니다. 파일을 `payload.stagedFiles`의 경로와 소스 문자열로 바로 보낼 수도 있습니다. 검증을 통과하면 새 개정에 확정하며 `undo`로 복원할 수 있습니다.

## Studio와 컴파일

Studio는 `127.0.0.1`의 임시 포트 두 개에서 실행됩니다. `--host 127.0.0.1`이 기본값입니다.
`launchUrl`을 브라우저에서 열고 후보, 화면 폭, Design Dial, 핀을 조작합니다. 이 주소는 현재 로컬 세션의 로그인 정보입니다.
`--json`을 써도 Studio는 포그라운드에서 실행되며 Ctrl+C 또는 `SIGTERM`으로 종료합니다.
MCP로 연 Studio는 MCP 입력을 닫으면 함께 종료됩니다. 코드에서 `callTool`을 호출할 때는 `await`를 쓰고
`{ studioManager }`를 넘긴 뒤 `finally`에서 `await studioManager.closeAll()`을 호출합니다.

`deliver`는 소스와 옵트브루 인계 정보를 새 리비전에 기록합니다. 직접 수정한 생성 파일과 사용자 소유 파일이 있으면 충돌 경로를 반환합니다.
생성된 프로젝트에서 의존성을 설치한 뒤 `npm run dev`로 확인합니다. 정적 모드는 컴파일 시 `out/`을 즉시 함께 내보내며(`npm run build`도 지원), 서버 모드는 `npm run start`로 실행합니다.

## 라이선스

MIT 비상업 라이선스(`MIT-NC`). [LICENSE](LICENSE)를 참조하세요.
