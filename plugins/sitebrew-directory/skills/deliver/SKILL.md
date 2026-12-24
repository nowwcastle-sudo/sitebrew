---
name: deliver
description: Use when someone wants to publish, go live, launch, share a link, host on Vercel, Netlify, Cloudflare Pages, GitHub Pages, AWS or Docker, or download the finished site ("배포해줘", "공개해줘"). Compiles, gets approval, then deploys or exports. Not for edits (revise) or a new site (new).
---

Use plain words in chat. Never mention IR, VDOM, recipe codes, token names, hex codes or CSS. The version check code below is the one hash you show.

Use connected `sitebrew_*` tools when available; otherwise run the matching local `sitebrew` CLI subcommand with `--json` and `--project <dir>`, passing structured arguments with `--input <jsonFile>`.

| Step | Tool | Local CLI equivalent |
| --- | --- | --- |
| Compile | `sitebrew_compile` | `sitebrew deliver --project <dir> --output-mode <static\|server> --json` |
| Prepare approval | `sitebrew_deploy_prepare` | `sitebrew deploy --project <dir> --target <name> --visibility <scope> --json` |
| Execute | `sitebrew_deploy_execute` | `sitebrew deploy --project <dir> --approval-id <id> --target <name> --visibility <scope> --artifact-hash <hash> --json` |

Read `references/targets.md` first. Read `references/errors-and-recovery.md` only after an error code or an unclear deploy; skip it on a clean run.

1. Ask who may see the site, whether it needs a permanent address, and whether visitors need a form. Choose `target`, `visibility`, `outputMode` with the targets file; say the pick in one plain sentence. Set up a form path first if needed.
2. `sitebrew_compile` at the latest revision. On blockers, fix what you can and recompile. Ask for facts you lack. If the user only wants a copy of the site, stop here.
3. Real photos or facts still missing: name the affected sections plainly and offer only a private preview (`local`, or the Studio preview). Import photos with `sitebrew_revise`, then recompile.
4. `sitebrew_deploy_prepare` with `target`, `visibility`, `expectedRevision`. Tell the user the target, who can see it, and the artifact hash (call it "version check code").
5. Get a clear yes to those three things, in chat or in Studio. "Looks good" about the design is not that yes.
6. `sitebrew_deploy_execute` with `approvalId`. For a chat yes also pass `target`, `visibility`, `artifactHash`.
7. Report `url` (live), `files` (export folder, not live yet) or `lifetime` (share expiry), and ask the user to open it. Offer an `optbrew` audit once if the result has `optbrewHint`.

NEVER:
- Reuse an approval after a recompile or edit. The hash no longer matches.
- Retry an unclear `sitebrew_deploy_execute`. The approval is spent first. Use the recovery steps.
- Publish with `production` or `shared-preview` while real photos or facts are missing. Sample content would pass as real.
- Leave `visibility` out. The default may be public.
- Ask for tokens in chat (they stay in chat history), or edit `.sitebrew/project.json` (it guards against deploying twice).
