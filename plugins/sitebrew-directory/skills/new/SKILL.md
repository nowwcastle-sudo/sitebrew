---
name: new
description: Use when someone wants a new website, landing page, homepage, shop or portfolio ("make me a site", "홈페이지 만들어줘"). Designs three different site concepts from a short chat and opens Studio to compare. Not for editing an existing project (revise) or going live (deliver).
---

Use plain words in chat. Never mention IR, VDOM, recipe codes, token names, hex codes or CSS.

Use connected `sitebrew_*` tools when available; otherwise run the matching local `sitebrew` CLI subcommand with `--json` and `--project <dir>`, passing structured arguments with `--input <jsonFile>`.

| Step | Tool | Local CLI equivalent |
| --- | --- | --- |
| Preflight alone | `sitebrew_preflight` | `sitebrew preflight --project <dir> --create true --json` |
| Reference | `sitebrew_extract_reference` | no subcommand; skip this step |
| Preflight and compose | `sitebrew_preflight`, `sitebrew_compose_candidates` | `sitebrew new --project <dir> --input <jsonFile> --json` (the file holds `brief` and `contentCore`; it creates the folder) |
| Import image | `sitebrew_revise` (`media_import`) | `sitebrew media-import --project <dir> --slot <id> --file <path> --json` |
| Open Studio | `sitebrew_studio_open` | `sitebrew studio --project <dir> --mode compare --json` (keeps running until stopped; start it in the background and stop it when done) |

Ask once, in one round, skipping what the user said: purpose, audience, the one action a visitor should take, language, a reference site or image if they like one, the facts the site will state, and what customers ask first and worry about. Facts by kind: shop or clinic, address, phone, hours, offers, public prices; portfolio, 3 to 6 works, about, contact; pitch, one-sentence what, 3 benefits, prices only if given; event, what, when, where, how to reply. Use only facts the user gives; leave the rest empty so the site shows an honest gap. Agree on a new empty folder.

1. `sitebrew_preflight` with `projectDir` and `create: true`. Keep `projectId`. Blockers: `NODE_VERSION_UNSUPPORTED` (user installs the `minimum` Node), `UNSAFE_PATH` (other folder).
2. Optional: `sitebrew_extract_reference` with `url` or `imagePath`. Keep `referenceDna`. Borrow mood, rhythm and colour feel only, never text, logo or photos. If it fails, go on without it.
3. Read `references/concepts.md` and find three concepts from this owner's facts, name and customers. Do not start HTML until its tests pass.
4. Read `references/page-craft.md` and `references/agent-design.md`, then design every page of each concept. First `sitebrew_compose_candidates` with `dryRun: true`, then one real call with `projectId`, `brief` (owner facts under plain names, `references/brief-fields.md`), `contentCore.candidates.a|b|c.design`, `referenceDna`. Compose runs once per folder.
5. Read `data.qaReport.blockingReasons`, `blockers` and `inputReport`. Fix with `sitebrew_revise`, `mode: "L1"`, `expectedRevision` from the last result, `payload: { design: ... }`, up to three rounds; `DESIGN_` blockers stop publishing, not preview. Tell the owner what is in `ignored` and `warnings`, and, if `inputReport.forms.status` is `not-connected`, that nothing is collected. A thrown error saves nothing; blockers in `qaReport` are saved, so fix them by revise, not compose.
6. `data.missingMediaSlots` not empty: `references/media-slots.md`, else do not load it. `references/brief-shapes.md` only if the owner wants a quick plain draft without designs.
7. `sitebrew_studio_open` with `mode: "compare"`; share the link. Say each concept in one plain sentence in the owner's language, then which you prefer and why. Studio records the pick; in chat use `sitebrew_revise`, `mode: "L1"`, `expectedRevision` = latest, `payload: { selectedCandidate: "a" }`. Offer `sitebrew:revise` or `sitebrew:deliver`.

NEVER:
- Reuse one concept in three colours. The owner asked for three choices.
- Type a price, hour, promise or review the owner did not give. The audit blocks it and it misleads customers.
- Draw a photo or fill a photo slot with a stock or generated image. Visitors would take it for the real place.
- Say a field is on the site while `inputReport.ignored` lists it.
- Ask for API keys in chat. They belong in the user's own environment.
- Compose twice in one folder (`REVISION_CONFLICT`).
