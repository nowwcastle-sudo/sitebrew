[English](README.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [日本語](README.ja.md)

# Sitebrew

**Answer a few questions. Get three finished websites. Keep the one you like.**

Sitebrew is an AI-native website studio plugin for Claude Code, Codex, and Antigravity. You describe your site in plain words. It builds three distinct candidates, self-heals layout and heading defects in `<100ms`, lets you compare and pin edits in Sitebrew Studio, and compiles clean Next.js + shadcn/ui code into your own folder (including a sub-100ms static export `out/` fast-path). You do not need to write code, and you do not need an API key to start. Choose from eight deployment targets — including `$0` Cloudflare Workers Static Assets (`wrangler.jsonc`) — and hand the site off directly to `optbrew` for Google, Naver, and AI discovery audits.

Current version `v2.2.1` · MIT-NC license · Windows, macOS, and Linux

## Recipe showcase

| Civic services | Evidence notebook | Illustrated brand |
| --- | --- | --- |
| ![Civic services](docs/assets/showcase-1.png) | ![Evidence notebook](docs/assets/showcase-2.png) | ![Illustrated brand](docs/assets/showcase-3.png) |

The three samples above use fictional Korean-language content. Sitebrew builds sites in Korean or English.

## Why Sitebrew

- **Three real options, not one guess.** You compare three finished candidates side by side instead of rewriting one prompt again and again.
- **Code you own.** The result is a Next.js and shadcn/ui project in your folder. There is no hosted builder and no lock-in.
- **Nothing made up.** A fact you did not give, such as a phone number, stays a marked blank. Legal pages stay marked until they are checked.
- **Works without keys.** Without keys the site is made in preview mode. Optional keys add real photos, checked legal pages and preview links.
- **10 kinds of sites.** Brand, local business, online store, product detail, event or waitlist page, portfolio, public office, SaaS, mobile app (PWA) and admin dashboard, in Korean or English.
- **Motion and 3D.** Heroes can move, and the 3D object hero starts from one image (image → 3D model). Without the tools it falls back to a 2.5D image, then to a poster.
- **Launch Add-on ready.** When you need sign-up, payments, email, or analytics, `compile` can attach Launch Add-on scaffolding on Node.js `>=24.13.0`.
- **Closed-loop craft healing & 3-host hooks.** Candidate QA auto-repairs layout/H1 defects in `<100ms` while recording recurring fixes in `.sitebrew/qa-lessons.jsonl`, and built-in hooks across Claude Code, Codex (including Windows PowerShell), and Antigravity guard `.sitebrew/` approvals and pending deployments.

## How it works

1. **Ask.** `/sitebrew:new` asks for the name, the audience, the contact details and the mood. You can skip what you do not know.
2. **Stamp.** The factory combines tested parts (blocks, style axes, recipes and archetypes) into three candidates. Each candidate goes through quality gates for layout, accessibility and copy.
3. **Pick.** The board shows the three candidates side by side, and you choose one.
4. **Revise.** `/sitebrew:revise` changes one section, the colors, the type, the motion or one piece of copy.
5. **Deliver.** `/sitebrew:deliver` copies the chosen site into your folder with a list of what to fill in before you publish.

## Install

### What you need

The shortest path is the plugin (way 1 below). It needs Claude Code or Codex and Node >=22.12.0, and it needs no API key. The installers also run on Node >=22.12.0. The table lists what the full kit and the Windows installers need.

| Item | Version | Required | Install on Windows |
|---|---|---|---|
| Claude Code or Codex | Latest | One of the two | `winget install Anthropic.ClaudeCode` / `winget install OpenAI.Codex` |
| Node | >=24.13.0 recommended, >=22.12.0 minimum | Yes | `winget install OpenJS.NodeJS.LTS` |
| npm | >=11.6.2 | Yes | Comes with Node |
| Git | Latest | Yes | `winget install Git.Git` |
| Chrome | Latest | No | `winget install Google.Chrome` |

The plugin starts the `sitebrew@2.2.1` MCP runtime without cloning this repository. Node >=24.13.0 is recommended for the full kit, and it is required for server output and the Launch Add-on. Run the PowerShell installer as a regular user.

### Pick one of five ways

| Way | Use it when |
|---|---|
| 1. Plugin | Recommended. You want to try Sitebrew in Claude Code or Codex |
| 2. Your AI agent | You want Claude Code or Codex to do the install for you |
| 3. npm | You already have Node |
| 4. npx | You already have Node and prefer npx |
| 5. PowerShell | You want one line that also checks Node and Git |

The plugin option starts the runtime from npm. The npm, npx, and PowerShell installers also fetch the full kit into a `sitebrew` folder. Your agent can follow either path.

#### 1. Plugin

In Claude Code:

```text
/plugin marketplace add nowwcastle-sudo/sitebrew#v2.2.1
/plugin install sitebrew@sitebrew
```

In Codex:

```powershell
codex plugin marketplace add nowwcastle-sudo/sitebrew --ref v2.2.1
codex plugin add sitebrew@sitebrew
```

#### 2. Your AI agent

Paste this into Claude Code or Codex. The agent follows [AGENT_INSTALL.md](AGENT_INSTALL.md), a step-by-step guide written for agents.

```text
Install Sitebrew for me. Read https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/main/AGENT_INSTALL.md and follow it step by step. Ask me before you install any program, and ask me which agent to use. At the end, show me the last lines of the installer output.
```

If an install stops, its exit code and what to do are in [AGENT_INSTALL.md](AGENT_INSTALL.md).

#### 3. npm

```powershell
npm create sitebrew@2.2.1 sitebrew
```

#### 4. npx

```powershell
npx create-sitebrew@2.2.1 sitebrew
```

Both take the same options: `--dry-run` shows the plan and changes nothing, `--yes` answers yes to every question, and `--tool` chooses `claude`, `codex` or `both`.

#### 5. PowerShell

```powershell
$env:SITEBREW_COMMIT = '86a9320a5bc9eb7043ce079629f945b8cc0d6b8c'; irm https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/86a9320a5bc9eb7043ce079629f945b8cc0d6b8c/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT
```

To see what it would do without installing anything:

```powershell
$env:SITEBREW_WHATIF = '1'
$env:SITEBREW_COMMIT = '86a9320a5bc9eb7043ce079629f945b8cc0d6b8c'; irm https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/86a9320a5bc9eb7043ce079629f945b8cc0d6b8c/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT
Remove-Item Env:SITEBREW_WHATIF
```

## Make your first site

Open Claude Code in an empty folder and run:

```text
/sitebrew:new
```

`/sitebrew:new` checks the runtime and opens Studio when the candidates are ready. Use `/sitebrew:revise` to make changes and `/sitebrew:deliver` to compile and deploy. In Codex, ask for the sitebrew new skill. See the [plugin guide](plugins/sitebrew/README.md).

## For developers

The repository has three active areas: the MCP runtime and compiler in `packages/sitebrew/`, the installer in `packages/create-sitebrew/`, and the Claude Code & Codex plugin in `plugins/sitebrew/`. Design and recipe sources live in `registry/factory/` and `references/` and are bundled into `packages/sitebrew/assets/` via `npm run sync:assets`.

```bash
git clone https://github.com/nowwcastle-sudo/sitebrew.git
cd sitebrew
npm test
```

Run the repository checks before opening a pull request:

```bash
npm run check:assets
npm run plugin:test
npm run version:check
node --test ci/*.test.mjs
```

See [CLAUDE.md](CLAUDE.md) for the repository map and [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.

## Contributing

Contributions are welcome: bug reports, ideas, new recipes or blocks, and translations. Read [CONTRIBUTING.md](CONTRIBUTING.md) to start. It is short.

## License

MIT Non-Commercial License (`MIT-NC`). Free for personal, educational, research, and non-commercial use; commercial use, paid hosting, or commercial redistribution of Sitebrew requires prior written permission. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Release history

| Tag | Date | Changes | Record |
|---|---|---|---|
| `v2.2.1` | 2027-01-01 | Sub-100ms static export fast-path (`out/`), Cloudflare Workers Static Assets deploy target (`wrangler.jsonc`), `<100ms` design candidate self-healing with corrupt-resilient `.sitebrew/qa-lessons.jsonl` closed-loop feedback and 2-line `craft_remediation`, 3-host lifecycle hooks (Antigravity, Claude Code, Codex Windows PowerShell), and high-density AI-native reference guides. | — |
| `v2.1.0` | 2026-12-28 | Agents now design whole pages as ordinary files, or hand over an ordinary website for Sitebrew to adopt. Sitebrew binds the facts you gave, checks the pages in a real browser, and waits for you to settle the sentences the designer added. New publish checks: the home page carries your contact details and hours; care and professional contact forms need a consent box and a not-a-booking note; connected forms need a privacy page. `compile` now asks which candidate you picked. Also new: KakaoTalk and Naver buttons, map links and business information; LocalBusiness data and ownership tags from your facts; location data removed from photos; fonts served from your own site. The installer, plugin and static sites run on Node.js 22.12 (server output and the Launch Add-on need 24.13). In a blind comparison of 72 pairs judged by AI against Claude with its frontend-design skill, Sitebrew designs had 7 risky invented claims against 120 (build before the last fixes); looks did not clearly beat it. | — |
| `v2.0.1` | 2026-12-27 | Sitebrew starts MCP directly with Node after one npm installation per release. Each host controls its own session. | — |
| `v2.0.0` | 2026-12-09 | 22 layouts built as pure ASTs across six hero families. Each recipe has WCAG AA light and dark palettes with instant switching. Studio has five controls and editing popovers anchored to the selected element. Missing images stay visibly empty, and the key setup dialog keeps secrets out of chat. Expanded QA checks the DOM in a real browser and tests Korean typography. Updated compact skills and support for Gemini, OpenAI, and xAI keys. | — |
| `v1.0.0` | 2026-12-08 | Zero-clone `sitebrew` MCP runtime for Windows, macOS, and Linux, Sitebrew Studio, seven deployment targets, three skills, and `optbrew` handoff. Installers use an immutable commit and verify kit digests. Credentials stay scoped. Three recipe screenshots added. | — |
| `v0.2.9` | 2026-11-27 | Test-only Toss Payments subscription assembly and mock billing flows; production payments and official test-store verification are not supported yet. | — |
| `v0.2.8` | 2026-11-24 | Maintenance release. Dependencies: next 16.4.6 (security fix) in the repository root, the launch kit, the template and generated sites, plus seven npm minor and patch updates · web-factory: price lists (grid cards, ranked list) follow the locale of the page · palette-lib function tests added · CI fixes: the e2e-admin seed preload works on Windows and the gitleaks tree check keeps LF · the v0.2.7 behaviour-change wording now states the real condition | — |
| `v0.2.7` | 2026-11-13 | Security release (daybreak review). web-factory: child processes no longer receive secret environment variables · npm, npx and vercel run from trusted absolute paths without a shell · local file paths are checked (network paths, links, escapes) · registry dependencies pinned to the exact lock versions · external downloads limited by host, size and redirects · preview tunnel start race fixed and QA servers bound to this computer · logo and favicon SVGs pass an allow list · form idempotency keys reach the ports · the logo gate rejects a hidden or transparent logo and the brand-colour check no longer counts colour covered by images. Launch kit: newsletter confirmation by POST · refund and shipping race · a retention offer is used once · upload addresses cannot be reused · request bodies are read only up to a limit · push subscriptions capped per account · sign-up no longer reveals whether an email is registered — **behaviour change: when both the `verifyEmail` and `existingAccount` mailers are set, sign-up defaults to conceal and a new account cannot sign in before the email is verified (turn it off with `signUpEnumeration: "reveal"`)**. Install: the PowerShell line can pin the release commit, and a moved tag is refused. Dependencies: next 16.4.5, hono 4.13.16 | — |
| `v0.2.6` | 2026-11-06 | Feature release: compare the three candidates as real sites side by side (`npm run board:direction -- <run> --serve`) · the logo from the brief sits in the header of all three candidates, and six logo drafts are offered when there is none · optional sample details (`--sample-facts`) with a sample band on every page, and `deliver` stops until real answers replace them · the first brand colour becomes the main colour · candidates are set apart by material family, a distance rule and an optional positioning question · finish-review loop · new checks for the header logo and brand-colour exposure · plugin skills `new`, `deliver` and `revise` updated · web-factory v0.0.16 + launch-factory v0.2.2 (internal versions) | — |
| `v0.2.5` | 2026-11-02 | Patch release: admin tables follow the screen language and time zone (dates, numbers, sorting and filter options in the `data-table` blocks) · the launch kit template copy follows · dependency updates (@hono/node-server 2.1.3, systeminformation 5.33.16, posthog-js 1.438.21, posthog-node 5.57.2, lucide-react 1.59.0, react-resizable-panels 4.14.8, playwright 1.64.1 and @axe-core/playwright 4.14.0, pglite 0.5.11 and pglite-tools 0.4.11, typescript-eslint 8.72.0) · the rest of the kit and the plugin skills are unchanged · web-factory v0.0.16 + launch-factory v0.2.2 (internal versions) | — |
| `v0.2.4` | 2026-10-26 | Patch release: dependency updates only · react and react-dom 19.3.1 · @base-ui/react 1.9.0 · @tabler/icons-react 3.49.0 · react-resizable-panels 4.14.6 · drizzle-orm 0.45.4 · posthog-js 1.438.12 and posthog-node 5.55.2 · resend 6.32.1 · react-day-picker 10.0.2 · the kit and the plugin skills are unchanged · web-factory v0.0.16 + launch-factory v0.2.2 (internal versions) | — |
| `v0.2.3` | 2026-10-26 | Patch release: the eight plugin skills were reworked, with clearer routing and exit-code tables · one home per rule · a Node.js-missing path in setup · an exact release-tag check and Windows-safe npm in the install guide · browser checks that match the places the kit reads · safer handover in new · more skip reasons in deliver · web-factory v0.0.16 + launch-factory v0.2.2 (internal versions) | — |
| `v0.2.2` | 2026-10-25 | Skill audit fixes: the doctor skill no longer installs anything itself and hands over to the setup skill · deliver tells the Vercel preview link and the temporary public address apart · revise gets one exit-code table, runbook reads its chapter files by section, new marks the build time as a single measurement · the plugin guide lists the setup and runbook skills · the QA page no longer shows a real person's name · web-factory v0.0.16 + launch-factory v0.2.2 (internal versions) | — |
| `v0.2.1` | 2026-10-25 | Patch release: shadcn 4.22.1 pinned in one place (clears the nested zod advisory) · campaign pages are noindex by default · product lists carry ItemList and event landings carry Event structured data · the share card shows the brand logo · event landing briefs ask for date and venue · the add-recipe check follows the guide · web-factory v0.0.16 + launch-factory v0.2.2 (internal versions) | — |
| `v0.2.0` | 2026-10-24 | Back-end modules that run in mock mode without keys (shop and Korean payments, booking, notifications and push, reviews, search, storage, newsletter, my requests, admin) · shareable preview links through a Cloudflare quick tunnel · owner guides and a runbook shown once you decide to use the site · the skill now detects chatbot or agent mode, and a new setup skill installs what is missing · web-factory v0.0.14 + launch-factory v0.2.0 (internal versions) | — |
| `v0.1.2` | 2026-10-16 | Plugin directory review: the doctor reads the clone address from compat.json, the plugin README lists its network calls, the release guide adds the GitHub release step; lucide-react 1.53.0 in the launch kit | — |
| `v0.1.1` | 2026-10-15 | Ready for the Claude plugin directory: line-ending rules no longer touch `plugins/sitebrew`, plugin icon, clearer doctor note, five install methods, AGENT_INSTALL.md and CONTRIBUTING.md | — |
| `v0.1.0` | 2026-10-15 | First public release · web-factory v0.0.13 + launch-factory v0.1.2 (internal versions) | — |
