---
name: deliver
description: Use when someone wants to publish, go live, launch, share a link, host on Vercel, Netlify, Cloudflare Pages, GitHub Pages, AWS or Docker, or download the finished site ("배포해줘", "공개해줘"). Compiles, gets approval, then deploys or exports. Not for edits (revise) or a new site (new).
---

Use plain words in chat. Never mention IR, VDOM, recipe codes, token names, hex codes or CSS. The version check code below is the one hash you may show.

Use connected `sitebrew_*` tools when available; otherwise run the matching local `sitebrew` CLI subcommand with `--json` and `--project <dir>`, passing structured arguments with `--input <jsonFile>`.

| Step | Tool | Local CLI equivalent |
| --- | --- | --- |
| Compile | `sitebrew_compile` | `sitebrew deliver --project <dir> --output-mode <static\|server> --json` |
| Prepare approval | `sitebrew_deploy_prepare` | `sitebrew deploy --project <dir> --target <name> --visibility <scope> --json` |
| Execute | `sitebrew_deploy_execute` | `sitebrew deploy --project <dir> --approval-id <id> --target <name> --visibility <scope> --artifact-hash <hash> --json` |

Read `references/targets.md` before step 1. Read `references/errors-and-recovery.md` only for an error code, a compile blocker you cannot read, or an unclear deploy; skip it on a clean run.

1. Settle three questions with the owner, pick `target`, `visibility` and `outputMode` from the targets file, and say the pick in one sentence. Who may see it: only them, a few people for a while, or everyone? Does it need a permanent address, and do they already have a host account? Do visitors send messages (set up a form path first)? A request for a copy of the site needs no target: compile and stop after step 2.
2. Confirm which candidate the owner picked (`selectedCandidate` in `.sitebrew/site.ir.json`); if none, ask, because compile otherwise takes `a`. `sitebrew_compile` at the latest revision. On Windows the first build takes 1 to 2 minutes; say so. On blockers, fix what you can and recompile. Ask for facts you lack.
3. Real photos or facts still missing: name the affected sections plainly and offer only a private preview (`local`, or the Studio preview). Import photos with `sitebrew_revise`, then recompile.
4. `sitebrew_deploy_prepare` with `target`, `visibility`, `expectedRevision`. Tell the user the target, who can see it, and the version check code (the artifact hash).
5. Get a clear yes to those three things, in chat or in Studio. "Looks good" about the design is not that yes.
6. `sitebrew_deploy_execute` with `approvalId`. For a chat yes also pass `target`, `visibility`, `artifactHash`.
7. Report `url` (live), `files` (export folder, not live yet) or `lifetime` (share expiry). Ask the user to open it, and to send a test message if the site has a form. Offer an `optbrew` audit once if the result has `optbrewHint`.

NEVER:
- Reuse an approval after a recompile or edit. The hash no longer matches.
- Retry an unclear `sitebrew_deploy_execute`. The approval is spent first. Use the recovery steps.
- Publish with `production` or `shared-preview` while real photos or facts are missing. Sample content would pass as real.
- Leave `visibility` out. The default may be public.
- Call an exported target live. Nothing runs until the owner uploads or pushes the files.
- Ask for tokens in chat (they stay in history), or edit `.sitebrew/project.json` (it guards against double deploys).
