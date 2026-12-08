
# Sitebrew v1.0 alpha

Node.js `>=22.12.0`에서 동작합니다. `outputMode: "server"`에는 Node.js `>=24.13.0`이 필요합니다.

| 명령 | 동작 |
| --- | --- |
| `sitebrew mcp` | 표준 입출력으로 MCP를 시작합니다. 한 줄 JSON과 `Content-Length` 프레임을 지원합니다. |
| `sitebrew preflight --json --project .` | Node 버전, 브라우저, 배포 CLI를 확인하고 로컬 프로젝트를 등록합니다. |
| `sitebrew new --json --project ./my-site --input brief.json` | `brief`, `contentCore`, `deltas`로 후보 세 개를 해석하고 리비전 1을 저장합니다. |
| `sitebrew revise --json --project ./my-site --input patch.json` | `mode: "L1"`, `expectedRevision`, `payload`로 Site IR을 수정합니다. |
| `sitebrew revise --json --project ./my-site --mode undo --expected-revision 2` | 이전 스냅샷을 리비전 3으로 복원합니다. `--target-revision`으로 복원 대상을 지정할 수 있습니다. |
| `sitebrew studio --json --project ./my-site` | Studio 도구를 호출합니다. PR 2 예정입니다. |
| `sitebrew deliver --json --project ./my-site` | 컴파일 도구를 호출합니다. PR 2 예정입니다. |
| `sitebrew deploy --json --project ./my-site --target vercel` | 배포 준비 도구를 호출합니다. PR 4 예정입니다. |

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
