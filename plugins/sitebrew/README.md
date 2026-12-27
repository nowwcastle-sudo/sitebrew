# Sitebrew

Sitebrew turns a short conversation into three website candidates that you can compare in your local browser. The Claude Code and Codex plugins start the pinned Sitebrew MCP runtime with Node.js 22.12 or later. You can work in a new or existing local project folder without cloning this repository.

Use **new** to compare candidates in Studio, **revise** to apply pins or restore an earlier revision, and **deliver** to compile owned Next.js code and approve a deployment or export. The delivery tool shows the target, visibility and artifact hash before it runs. Server output requires Node.js 24.13 or later.

The plugin prepares each release once with npm and then runs it directly with Node. Each host owns its process. Disabling the plugin stops future launches. To start MCP manually, use the command below.

```sh
npx -y sitebrew@2.0.1 mcp
```
