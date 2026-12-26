# Errors and recovery

Read this when a tool returns an error code or a deploy outcome is unclear. The code is `blockers[0].code`. "Retry" always means a fresh `sitebrew_deploy_prepare`, a new yes, then `sitebrew_deploy_execute`, never a repeat of the old execute (this covers every "retry" in the table below too).

## Failure table

| Code | Meaning | Do |
|---|---|---|
| `COMPILED_OUTPUT_REQUIRED`, `REVISION_CONFLICT` | project changed since compile | recompile at the latest revision, prepare again |
| `TRUTH_GATE_BLOCKED`, `TRUTH_*` | missing photos, sample or placeholder text, unlinked facts | list the sections, ask the user for real input, apply it with `sitebrew_revise`, recompile. `local` preview only meanwhile |
| `INVALID_DEPLOY_TARGET`, `TARGET_UNSUPPORTED_FOR_SERVER`, `INVALID_VISIBILITY` | wrong target or visibility for this output | choose another row of the target table |
| `INVALID_SITE_URL` | `siteUrl` is not a plain http(s) address | ask for the real address, pass it to `sitebrew_compile` |
| `data.fonts.fellBack` (a compile result, not an error) | the compile could not copy a font into the site (no connection, font server down, one big font file); that family still loads from its font server | say which family and that visitors' browsers contact that host until it is copied. Recompile with a connection; `selfHostFonts: false` keeps all fonts on their servers |
| `NODE_VERSION_UNSUPPORTED`, `LAUNCH_ADDON_*` | tooling for the server build is missing | `NODE_VERSION_UNSUPPORTED`: the user installs the Node version named in `minimum`. `LAUNCH_ADDON_*`: the message names what is missing. Stay on static meanwhile |
| `DEPLOY_CLI_MISSING` | the provider's command line tool is not installed (also `cloudflared` for `instant-share`) | the user installs it from the provider's own site (`vercel`, `wrangler`, `cloudflared`), then restarts the session |
| `VERCEL_LOGIN_REQUIRED`, `VERCEL_PROJECT_REQUIRED`, `CLOUDFLARE_PROJECT_REQUIRED` | login or environment names missing | give the step (names in `targets.md`), wait, have the session restarted |
| `NETLIFY_SITE_REQUIRED` | no Netlify site is linked | the user creates or links one in Netlify first |
| `INSTANT_SHARE_SESSION_REQUIRED`, `INSTANT_SHARE_START_FAILED` | the share tunnel could not start | keep the session open; check `cloudflared` is installed; then retry (fresh prepare and yes) once |
| `CANDIDATE_NOT_CHOSEN` | the owner has not picked a candidate | have them pick in Studio, or set `selectedCandidate` with `sitebrew_revise` L1; `acceptDefaultCandidate: true` only if they say to build the first |
| `TRUTH_PRIVACY_POLICY_MISSING` | a connected form needs a `legal: true` page at `/privacy` | add it with `sitebrew_revise` (`addPages`, `addSections`); the owner supplies the policy text |
| `TRUTH_MEDICAL_AD_RISK` | a clinic site shows testimonials, before and after, comparisons or superlatives | remove those sections or words, then recompile. The check is not a legal review; the clinic reads the site before publishing |
| `DESIGN_*` (from `qaReport`) | the picked candidate's HTML or CSS fails a check (contrast, figures the owner never gave, fonts, links) | they stop publishing, not preview. Fix with `sitebrew_revise` `design` patches, then recompile. The codes and fixes are in the `new` skill's `agent-design.md`. `DESIGN_ADDED_TEXT_UNREVIEWED` means the owner has not settled added sentences: send them to Studio or relay their decision with `revise`; never settle it yourself |
| `APPROVAL_HASH_MISMATCH` | files changed after approval | prepare again, show the new version check code, ask again |
| `APPROVAL_NOT_FOUND` | the ID is wrong | copy `approvalId` again from the prepare result |
| `APPROVAL_ALREADY_USED` | spent by an earlier execute | run "After an unclear deploy" |
| `APPROVAL_CONFIRMATION_REQUIRED`, `APPROVAL_CONFIRMATION_MISMATCH` | chat yes missing or for other values | confirm target, visibility and hash again |
| `DEPLOY_IN_PROGRESS` | another deploy runs | wait and check again; never start a second |
| `DEPLOY_RECOVERY_REQUIRED`, `DEPLOY_FAILED`, `DEPLOY_ADAPTER_MISSING` | outcome unclear. The message names the deploy id and the steps | run "After an unclear deploy" |
| `FILE_OWNERSHIP_CONFLICT` | compiled files were edited by hand, or an export would overwrite a local file | ask the user to keep or discard the hand edits, then recompile |
| `DEPLOY_BUILD_FAILED` | the site's install or build failed on this computer (`step` says which); nothing was uploaded | nothing is live. Read `step`: `install` usually means no network or a blocked registry, `build` means the compiled site has a defect. Tell the owner, fix or recompile, then prepare again |
| `DEPLOY_AUTH_FAILED` | the provider refused the login or token (wrong, expired, or not allowed for this project) | the user logs in again in their own terminal (`vercel login`, `wrangler login`) or fixes the token; never ask for the token in chat. Then restart the session and prepare again |
| `DEPLOY_NETWORK_FAILED`, `DEPLOY_LIMIT_REACHED`, `DEPLOY_COMMAND_TIMEOUT`, `DEPLOY_COMMAND_FAILED` | the command could not reach the provider, hit a limit or quota, ran out of time, or failed for a reason Sitebrew does not repeat (provider output can hold secrets) | read `published` and `next` in the blocker first: `no` means nothing is live, retry after the cause is gone. `unknown` means the upload had started: run "After an unclear deploy" |

Every failed `sitebrew_deploy_execute` carries `published` (`no` or `unknown`), `deployId` and `next` in `blockers[0]`. `no`: nothing reached the provider. `unknown`: the upload had started, the site may be live, check the provider dashboard for `deployId` before you do anything else. Say this to the owner in plain words: what is live, and what you do next.

## After an unclear deploy

Sitebrew spends the approval and writes a pending record (`lastDeploy` in `.sitebrew/project.json`) before the provider starts. Never edit that file. `DEPLOY_RECOVERY_REQUIRED` says what it found and what to do.

1. **Did anything start?** The tool result carries a receipt `status`; `lastDeploy.status` in `.sitebrew/project.json` shows the same (read only). `failed` with an error at once means nothing reached the provider: fix the cause from the table, then retry. Stop here.
2. **Otherwise check what is live.** Hosted targets: the provider's dashboard shows a deployment from the last minutes, and its id is the record's `deployId` (Vercel: `vercel list`). `instant-share`: open the link from the earlier result; it is gone once the session closed, and with no result treat it as not live. Exported targets: look for the result's files in the project folder.
3. **Found and complete:** tell the owner the address, or for exported targets the files and what to do with them. Stop. Do not deploy again.
4. **Not found:** retry (fresh prepare, new yes, execute). `netlify` and `cloudflare-pages` retry freely: one upload is one deployment. `vercel` first looks the deploy up by id and returns it (`recovered: true`) if it is ready. If Vercel shows no deployment with that id, pass `retryUnresolved: true` to `sitebrew_deploy_execute`, only after you checked the dashboard. A different target or version can follow an unfinished deploy the same way.
5. **Still building:** wait a few minutes, then check again before `retryUnresolved`, so you never publish twice.
