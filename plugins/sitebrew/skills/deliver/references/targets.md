# Choosing a target

Match the owner's answers (who sees it, permanent or not, host account or not) to a row. Rules of thumb: showing it for a while needs no account, so `instant-share`; a permanent address with no preference means `vercel` (the one row that also runs server output); a host the owner already pays for decides the row (`netlify`, `cloudflare-pages`); their own server or a Git repository means files only.

| The user wants | `target` | `visibility` | Needs |
|---|---|---|---|
| A private check on their own computer | `docker` | `local` | Docker, to run the exported `Dockerfile`. Without Docker use the Studio preview. |
| To show it for a while, no account | `instant-share` | `shared-preview` | `cloudflared` installed. The link works only while this Sitebrew session stays open (`lifetime`), so tell the user not to close it. |
| A permanent address (default when they have no preference: `vercel`, `production`) | `vercel` | `production` or `shared-preview` | `vercel` CLI logged in, env `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`. A generated site's first `npm install` takes 1 to 2 minutes on Windows (63 to 85 seconds measured) |
| The same on Netlify (static only) | `netlify` | `production` or `shared-preview` | a Netlify site the user created or linked |
| The same on Cloudflare (static only) | `cloudflare-pages` | `production` or `shared-preview` | `wrangler`, env `SITEBREW_CLOUDFLARE_PROJECT` and `SITEBREW_CLOUDFLARE_PRODUCTION_BRANCH` |
| Free hosting from a Git repository | `github-pages` | `production` | static only. Sitebrew writes files; the user pushes them. |
| Their own cloud or server | `aws` or `docker` | `production` | files only: `deploy/aws-s3-cloudfront.json` (static) or `amplify.yml` (server); `Dockerfile` (static nginx, server node) |
| A copy of the finished site | none | | `sitebrew_compile` alone writes the Next.js code into the project folder (`writtenFiles`), also while photos are still empty. Stop after step 2 and point to the folder. No deploy is needed. |

- Env names go in the user's own terminal before starting. The names are not secrets, values are. Never ask for tokens or keys in chat. The tool reads them at start, so restart the session after setting them.
- `visibility`: `production` is the main public address. `shared-preview` is a separate preview address at the host, not the main one; who can open it is the host's setting (some hosts protect previews with a login), so tell the user to check. For `instant-share` the link opens for anyone who has it, until the session ends. `local` is private to their computer. `visibility` left out means the first choice of the row, which is `production` for `vercel`. Always send it.
- `local` exists only on `docker`. While real photos or facts are missing, `local` and the Studio preview are the only options.
- Exported targets end with status `exported` and a `files` list. Nothing is live until the user runs or pushes those files.

## Static or server (`outputMode`)

Use `static`. `server` is needed only when `forms.submitForm.provider` is `launch-addon` or the user wants Launch Add-ons. A mailto or tel link and external form services (`formspree`, `web3forms`, `cf-worker`) work on static. Server output runs on `vercel`, `aws`, `docker`, `instant-share`. Other targets fail with `TARGET_UNSUPPORTED_FOR_SERVER`.

## Forms and address, before compile

- A contact form needs a way to deliver messages: `forms.contactLink` (`{ "type": "mailto" or "tel", "value": "..." }`) or `forms.submitForm` (`{ "provider": ..., "endpoint": "https://...", "enabled": true }`). Without one, visitors get `FORM_UNCONFIGURED`. Set it with `sitebrew_revise`, `mode: "L1"`, `payload: { "forms": { ... } }`, then compile.
- If the user already has a domain, pass it as `siteUrl` (plain https address, no login, query or `#`) to `sitebrew_compile`. It only tells the site its own address. Connecting the domain, including DNS, is done at the host by the user.
- No account yet and no wish to make one: offer `instant-share` first to show the site, and set up a host later.
