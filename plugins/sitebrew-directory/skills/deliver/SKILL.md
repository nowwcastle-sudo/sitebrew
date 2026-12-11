---
name: deliver
description: Compile owned Sitebrew output, get explicit approval and deploy or export it.
---

Use plain, non-technical words in user-facing chat. Never mention internal IR, VDOM, recipe codes such as r11-nocturne, design variable names, hex codes, or CSS internals.

Use connected `sitebrew_*` tools when available; otherwise run the matching local `sitebrew` CLI subcommand with `--json` and `--project <dir>`.

| Step | Tool | Local CLI equivalent |
| --- | --- | --- |
| Compile output | `sitebrew_compile` | `sitebrew deliver --project <dir> --output-mode <static\|server> --json` |
| Prepare approval | `sitebrew_deploy_prepare` | `sitebrew deploy --project <dir> --target <name> [--visibility <scope>] --json` |
| Execute deploy | `sitebrew_deploy_execute` | `sitebrew deploy --project <dir> --approval-id <id> --target <name> --visibility <scope> --artifact-hash <hash> --json` |

## Workflow

1. Compile at the current revision: choose `static` for a static site or `server` for a project requiring a backend add-on. Resolve all blockers and share the result.
2. If required real photos are still missing, name the affected sections in plain words, keep them empty, ask for genuine photos, import them, and compile again before any public delivery. Keep the project in private review while photos are missing.
3. Prepare deployment with the compiled revision, target, and visibility. Present the exact **target**, **visibility**, and **artifact hash** to the user and obtain explicit confirmation of all three in chat or Studio.
4. Execute deployment only after explicit confirmation, passing the returned `approvalId` (and for chat confirmation, the confirmed `target`, `visibility`, and `artifactHash`). If any of those values change, prepare a fresh approval.
5. Report the resulting local export paths or URL and any temporary-share expiry. Offer an optional `optbrew` search and AI discovery audit in one line.
