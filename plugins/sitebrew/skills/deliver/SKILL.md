---
name: deliver
description: Use when a user wants to compile, preview-share, export, or publish a Sitebrew site to Cloudflare Workers, Cloudflare Pages, Vercel, Netlify, GitHub Pages, AWS, Docker, or local code ("배포해줘", "공개해줘"). Not for creating a new site (new) or editing content (revise).
---

Speak plain user language in chat; never expose IR, VDOM, recipe IDs, token names, or CSS (only the deployment `artifactHash` check code may be shown).

## Reference Routing

| Trigger | Load On-Demand | Scope |
|---|---|---|
| Before step 1 (always) | `references/targets.md` | Target selection, `visibility`, `outputMode`, forms, and `siteUrl` |
| Any blocker or unclear deploy | `references/errors-and-recovery.md` | Blocker remediation table and `DEPLOY_RECOVERY_REQUIRED` protocol |

## Execution Loop

1. Read `references/targets.md`. Confirm audience (`local`, `shared-preview`, `production`), permanence/host account, and form delivery with the owner; state chosen `target`, `visibility`, and `outputMode` in one sentence (if the owner only wants exported Next.js source, stop after step 2).
2. Call `sitebrew_compile` (`expectedRevision`, `outputMode`, optional `siteUrl`). On `CANDIDATE_NOT_CHOSEN`, have the owner pick in Studio or via `sitebrew_revise` (`selectedCandidate`); pass `acceptDefaultCandidate: true` only when explicitly requested.
3. Report any omitted empty photo slots (`missingMediaSlots`) and resolve `TRUTH_*` or `DESIGN_*` publish blockers via `sitebrew_revise` + recompile. Optional pre-publish check: `optbrew preview --dir <project>`.
4. Call `sitebrew_deploy_prepare` (`target`, `visibility`, `expectedRevision`) and display `target`, `visibility`, and `artifactHash` to the owner.
5. Obtain explicit confirmation of those exact three values in chat or Studio ("looks good" on visual design is not deploy approval).
6. Call `sitebrew_deploy_execute` (`approvalId`, `target`, `visibility`, `artifactHash`). Report `url` (live), `files` (exported config, not live until pushed), or `lifetime` (`instant-share`), and mention `optbrewHint` once if present.

## Hard Boundaries (NEVER)

- NEVER reuse an `approvalId` after recompiling/editing or retry an interrupted `sitebrew_deploy_execute` without checking remote status (`references/errors-and-recovery.md`).
- NEVER omit `visibility`, bypass `TRUTH_*` blockers, or describe an `exported` target as already live.
- NEVER request provider API tokens in chat or manually edit `.sitebrew/project.json` or `.sitebrew/approvals.json`.
