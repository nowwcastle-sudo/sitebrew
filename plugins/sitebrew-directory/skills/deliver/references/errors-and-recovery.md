# Errors and recovery

Read this when a tool returns an error code or a deploy outcome is unclear. The code is `blockers[0].code`. "Retry" always means a fresh `sitebrew_deploy_prepare`, a new yes, then `sitebrew_deploy_execute`, never a repeat of the old execute (this covers every "retry" in the table below too).

## Failure table

| Code | Meaning | Do |
|---|---|---|
| `COMPILED_OUTPUT_REQUIRED`, `REVISION_CONFLICT` | project changed since compile | recompile at the latest revision, prepare again |
| `TRUTH_GATE_BLOCKED`, `TRUTH_*` | missing photos, sample or placeholder text, unlinked facts | list the sections, ask the user for real input, apply it with `sitebrew_revise`, recompile. `local` preview only meanwhile |
| `INVALID_DEPLOY_TARGET`, `TARGET_UNSUPPORTED_FOR_SERVER`, `INVALID_VISIBILITY` | wrong target or visibility for this output | choose another row of the target table |
| `INVALID_SITE_URL` | `siteUrl` is not a plain http(s) address | ask for the real address, pass it to `sitebrew_compile` |
| `NODE_VERSION_UNSUPPORTED`, `LAUNCH_ADDON_*` | tooling for the server build is missing | `NODE_VERSION_UNSUPPORTED`: the user installs the Node version named in `minimum`. `LAUNCH_ADDON_*`: the message names what is missing. Stay on static meanwhile |
| `DEPLOY_CLI_MISSING` | the provider's command line tool is not installed (also `cloudflared` for `instant-share`) | the user installs it from the provider's own site (`vercel`, `wrangler`, `cloudflared`), then restarts the session |
| `VERCEL_LOGIN_REQUIRED`, `VERCEL_PROJECT_REQUIRED`, `CLOUDFLARE_PROJECT_REQUIRED` | login or environment names missing | give the step (names in `targets.md`), wait, have the session restarted |
| `NETLIFY_SITE_REQUIRED` | no Netlify site is linked | the user creates or links one in Netlify first |
| `INSTANT_SHARE_SESSION_REQUIRED`, `INSTANT_SHARE_START_FAILED` | the share tunnel could not start | keep the session open; check `cloudflared` is installed; then retry (fresh prepare and yes) once |
| `APPROVAL_HASH_MISMATCH` | files changed after approval | prepare again, show the new version check code, ask again |
| `APPROVAL_NOT_FOUND` | the ID is wrong | copy `approvalId` again from the prepare result |
| `APPROVAL_ALREADY_USED` | spent by an earlier execute | run "After an unclear deploy" |
| `APPROVAL_CONFIRMATION_REQUIRED`, `APPROVAL_CONFIRMATION_MISMATCH` | chat yes missing or for other values | confirm target, visibility and hash again |
| `DEPLOY_IN_PROGRESS` | another deploy runs | wait and check again; never start a second |
| `DEPLOY_RECOVERY_REQUIRED`, `DEPLOY_FAILED`, `DEPLOY_ADAPTER_MISSING` | outcome unclear | run "After an unclear deploy" |
| `FILE_OWNERSHIP_CONFLICT` | compiled files were edited by hand, or an export would overwrite a local file | ask the user to keep or discard the hand edits, then recompile |

## After an unclear deploy

Sitebrew spends the approval and writes a pending record (`lastDeploy` in `.sitebrew/project.json`) before the provider starts. Never edit that file.

1. **Did anything start?** The tool result carries a receipt `status`; `lastDeploy.status` in `.sitebrew/project.json` shows the same (read only). `failed` with an error at once means nothing reached the provider: fix the cause from the table, then retry. Stop here.
2. **Otherwise check what is live.** Hosted targets: the provider's dashboard shows a deployment from the last minutes (Vercel: `vercel list`). `instant-share`: open the link from the earlier result if you have it; the link is gone once the session closed, and if there was no result, nothing can be checked, so treat it as not live. Exported targets: look for the result's files in the project folder.
3. **Found and complete:** tell the owner the address, or for exported targets the files and what to do with them. Stop. Do not deploy again.
4. **Not found yet, `vercel`:** retry (fresh prepare, new yes, execute) with the same target, visibility and unchanged files. If Vercel shows that deploy as ready, sitebrew returns its address (`recovered: true`) and deploys nothing twice. If the error stays, the deploy may still be building: wait a few minutes and try once more.
5. **Not found, or any other target:** first confirm at the provider that the earlier deploy really failed or never ran, so a hand deploy cannot duplicate it. Sitebrew cannot clear a pending record for these targets from chat, and later deploys of this project stay blocked until it is resolved. Say so plainly. The way forward: the compiled Next.js code is in the project folder, so the owner can deploy it by hand with the host's own tools. Offer that and tell the Sitebrew maintainers about the stuck record.
