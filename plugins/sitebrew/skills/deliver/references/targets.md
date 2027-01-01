# Delivery Targets & Output Modes

## Target Selection Matrix

| User Intent | `target` | `visibility` | `outputMode` | Host Prerequisites |
|---|---|---|---|---|
| Temporary link, zero account | `instant-share` | `shared-preview` | `static` / `server` | `cloudflared` installed; link lives while session stays open |
| Permanent default (static or server) | `vercel` | `production` / `shared-preview` | `static` / `server` | `vercel` logged in; `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` set |
| Cloudflare recommended static edge | `cloudflare-workers` | `production` / `shared-preview` | `static` | `wrangler` logged in; `SITEBREW_CLOUDFLARE_WORKER` set; writes `wrangler.jsonc` |
| Cloudflare legacy Pages project | `cloudflare-pages` | `production` / `shared-preview` | `static` | `wrangler` logged in; `SITEBREW_CLOUDFLARE_PROJECT`, `SITEBREW_CLOUDFLARE_PRODUCTION_BRANCH` |
| Netlify static site | `netlify` | `production` / `shared-preview` | `static` | `netlify` logged in; `NETLIFY_SITE_ID` set (or exports `netlify.toml`) |
| GitHub repository static workflow | `github-pages` | `production` | `static` | Exports `.github/workflows/deploy-pages.yml`; user pushes repo |
| Self-managed AWS or container | `aws` / `docker` | `production` (`docker`: `local`) | `static` / `server` | Exports `deploy/aws-s3-cloudfront.json`, `amplify.yml`, or `Dockerfile` |
| Owned Next.js codebase only | *(none)* | *(none)* | `static` / `server` | Run `sitebrew_compile` only and point user to `writtenFiles` |

## Anti-Attractor Bounds

| NEVER Default | Counter-Structure |
|---|---|
| Defaulting brochure sites to `outputMode: "server"` | Use `outputMode: "static"` (`<100ms` native `out/` build) unless `launchAddons` or `launch-addon` forms require `server` |
| Omitting `visibility` in `sitebrew_deploy_prepare` | Always send explicit `visibility` (`local`, `shared-preview`, or `production`) |
| Asking for provider tokens in chat | Give env var names only (`VERCEL_ORG_ID`, `SITEBREW_CLOUDFLARE_WORKER`, `NETLIFY_SITE_ID`); user sets them in terminal |

## Pre-Compile Invariants (`❌ -> ✅`)

- ❌ Compiling connected form without `/privacy` -> ✅ Add `legal: true` `/privacy` page with owner text before external publish (`TRUTH_PRIVACY_POLICY_MISSING`).
- ❌ Leaving `forms` unset when visitors submit messages -> ✅ Set `forms.contactLink` (`mailto`/`tel`) or `forms.submitForm` (`formspree`, `web3forms`, `cf-worker`, `launch-addon`) via `sitebrew_revise`.
- ❌ Passing query/hash/credentials in `siteUrl` -> ✅ Pass clean origin/path HTTPS URL to `sitebrew_compile`; user configures DNS at host.
- ❌ Treating `status: "exported"` as live -> ✅ State clearly that exported files (`wrangler.jsonc`, `Dockerfile`, `amplify.yml`, workflow) go live only after user deploys/pushes.
- ❌ Publishing externally while `TRUTH_*` blocks -> ✅ Only `docker` with `visibility: "local"` or Studio preview is permitted until `TRUTH_*` clears.
