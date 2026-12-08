# Sitebrew

짧은 대화로 사이트 후보 세 개를 만듭니다. Claude Code와 Codex 플러그인은 고정 버전의 Sitebrew MCP 런타임을 시작합니다. Node.js 22.12 이상을 준비하고 원하는 로컬 프로젝트 폴더를 고르세요. 저장소를 복제하지 않고 브라우저의 로컬 Studio에서 후보를 비교할 수 있습니다.

**new**로 후보를 만들고, **revise**로 Studio 핀을 반영하거나 이전 버전을 복원하세요. **deliver**는 소유 가능한 Next.js 코드를 작성합니다. 배포 대상, 공개 범위, 산출물 해시를 확인한 뒤 승인하세요. 서버 출력에는 Node.js 24.13 이상이 필요합니다.

MCP 서버를 직접 실행하는 명령입니다.

```sh
npx -y sitebrew@1.0.0 mcp
```
