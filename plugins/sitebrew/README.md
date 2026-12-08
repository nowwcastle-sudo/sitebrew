# Sitebrew

Sitebrew turns a short conversation into three website candidates that you can compare in your local browser. The Claude Code and Codex plugins start the pinned Sitebrew MCP runtime with Node.js 22.12 or later. You can work in a new or existing local project folder without cloning this repository.

Use **new** to compare candidates in Studio, **revise** to apply pins or restore an earlier revision, and **deliver** to compile owned Next.js code and approve a deployment or export. The delivery tool shows the target, visibility and artifact hash before it runs. Server output requires Node.js 24.13 or later.

To run the MCP server directly:

```sh
npx -y sitebrew@0.9.0 mcp
```
