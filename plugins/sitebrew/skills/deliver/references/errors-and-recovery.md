# Delivery Blockers & Unclear Deploy Recovery

## Blocker Remediation Table

| Blocker Code (`blockers[0].code`) | Cause | Required Action |
|---|---|---|
| `COMPILED_OUTPUT_REQUIRED`, `REVISION_CONFLICT` | Project changed after compile | Re-run `sitebrew_compile` at latest revision, then fresh `sitebrew_deploy_prepare` |
| `CANDIDATE_NOT_CHOSEN` | No `selectedCandidate` set | Owner picks in Studio or `sitebrew_revise` L1 `selectedCandidate` (`acceptDefaultCandidate: true` only if asked) |
| `TRUTH_GATE_BLOCKED`, `TRUTH_*` | Placeholders, unverified claims, or stock in real slot | Replace with owner facts/photos via `sitebrew_revise`, then recompile (`local` Docker only meanwhile) |
| `TRUTH_PRIVACY_POLICY_MISSING` | Connected `submitForm` lacks `/privacy` | Add `legal: true` `/privacy` page (`addPages` + `addSections`) with owner-provided policy text |
| `TRUTH_MEDICAL_AD_RISK` | Clinic site has reviews, before/after, or superlatives | Remove flagged claims/sections via `sitebrew_revise`, recompile, and advise clinic review |
| `DESIGN_*` | Picked design fails static/claim/piece check | Fix via `sitebrew_revise` `design` patch (`DESIGN_ADDED_TEXT_UNREVIEWED` requires owner `review`) |
| `INVALID_DEPLOY_TARGET`, `INVALID_VISIBILITY`, `TARGET_UNSUPPORTED_FOR_SERVER` | Incompatible target/visibility/mode | Pick valid row from `targets.md` (`server` supports `vercel`, `aws`, `docker`, `instant-share`) |
| `INVALID_SITE_URL` | Non-http(s) or malformed `siteUrl` | Ask owner for clean `https://` URL and pass to `sitebrew_compile` |
| `NODE_VERSION_UNSUPPORTED`, `LAUNCH_ADDON_*` | Missing Node `>=24.13` or add-on prereq | User upgrades Node to `minimum` or satisfies named add-on requirement; stay `static` meanwhile |
| `DEPLOY_CLI_MISSING` | Missing `vercel`, `wrangler`, `netlify`, or `cloudflared` | User installs provider CLI locally, logs in, and restarts session |
| `VERCEL_LOGIN_REQUIRED`, `VERCEL_PROJECT_REQUIRED` | Missing login or `VERCEL_ORG_ID`/`VERCEL_PROJECT_ID` | User runs `vercel login` / `vercel link`, exports IDs in terminal, restarts session |
| `CLOUDFLARE_WORKER_REQUIRED`, `CLOUDFLARE_PROJECT_REQUIRED` | Missing Worker name or Pages project/branch env | Set `SITEBREW_CLOUDFLARE_WORKER` (Workers) or `SITEBREW_CLOUDFLARE_PROJECT` + branch (Pages) |
| `NETLIFY_SITE_REQUIRED` | Missing `NETLIFY_SITE_ID` on preview | User links site in Netlify and sets `NETLIFY_SITE_ID` in terminal |
| `INSTANT_SHARE_SESSION_REQUIRED`, `INSTANT_SHARE_START_FAILED` | Tunnel unavailable or failed | Keep MCP/CLI session open, verify `cloudflared` + network, prepare fresh approval once |
| `APPROVAL_HASH_MISMATCH`, `APPROVAL_NOT_FOUND`, `APPROVAL_EXPIRED` | Stale, wrong, or expired approval | Call `sitebrew_deploy_prepare` again, show new `artifactHash`, get fresh owner yes |
| `APPROVAL_CONFIRMATION_REQUIRED`, `APPROVAL_CONFIRMATION_MISMATCH` | Missing/mismatched `target`/`visibility`/`artifactHash` | Re-confirm exact `target`, `visibility`, and `artifactHash` with owner |
| `APPROVAL_ALREADY_USED`, `DEPLOY_RECOVERY_REQUIRED`, `DEPLOY_FAILED` | Approval spent or prior upload outcome unknown | Follow Unclear Deploy Protocol below; never blind-retry `sitebrew_deploy_execute` |
| `DEPLOY_IN_PROGRESS` | Active deployment PID holds lock | Wait for completion; never launch concurrent deploy |
| `FILE_OWNERSHIP_CONFLICT` | Manual edits outside Sitebrew | Ask owner whether to keep or discard manual edits, then recompile |
| `DEPLOY_BUILD_FAILED` | Local `install` or `build` failed (`published: "no"`) | Nothing uploaded; fix `step` cause (network vs build error), recompile, fresh prepare |
| `DEPLOY_AUTH_FAILED` | Expired/rejected provider login | User re-authenticates in terminal (`vercel login`, `wrangler login`) and restarts session |
| `DEPLOY_NETWORK_FAILED`, `DEPLOY_LIMIT_REACHED`, `DEPLOY_COMMAND_TIMEOUT`, `DEPLOY_COMMAND_FAILED` | Network, quota, or provider CLI failure | Check `blockers[0].published`: `"no"` -> fix & fresh prepare; `"unknown"` -> Unclear Deploy Protocol |

## Font Fallback Note

- `data.fonts.fellBack` on `sitebrew_compile` is non-blocking: report fallback families to the owner, recompile online later, or pass `selfHostFonts: false`.

## Unclear Deploy Protocol (`published: "unknown"` / `DEPLOY_RECOVERY_REQUIRED`)

1. Check `blockers[0].published` and `.sitebrew/project.json` `lastDeploy` read-only (NEVER edit it). If `"no"` or `"failed"`, nothing is live: fix cause and prepare again.
2. If `published === "unknown"` or `status === "pending"`, check provider dashboard for `deployId` (`vercel list` for Vercel; exported files on disk for `exported`; session URL for `instant-share`).
3. If deployment is live on provider: report live URL to owner and STOP.
4. If still building on provider: wait and re-check before retrying so nothing double-publishes.
5. If absent on provider: `cloudflare-workers`, `cloudflare-pages`, and `netlify` retry via fresh prepare + yes + execute; for `vercel`, pass `retryUnresolved: true` after dashboard check.
