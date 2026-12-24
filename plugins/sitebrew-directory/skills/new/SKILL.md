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

Ask once, in one round, skipping what the user said: purpose, audience, the one action a visitor should take, language, a reference site or image if they like one. Before step 3 `references/concepts.md` has you ask once for the few facts that help this business most; carry on if they do not answer. Use only facts the user gives; leave the rest empty so the site shows an honest gap. Agree on a new empty folder.

1. `sitebrew_preflight` with `projectDir` and `create: true`. Keep `projectId`. Blockers: `NODE_VERSION_UNSUPPORTED` (user installs the `minimum` Node), `UNSAFE_PATH` (other folder).
2. Optional: `sitebrew_extract_reference` with `url` or `imagePath`. Keep `referenceDna`. Borrow mood, rhythm and colour feel only, never text, logo or photos. If it fails, go on without it.
3. Read `references/concepts.md` and find three concepts from this owner's facts, name and customers. Do not start HTML until its tests pass.
4. Read `references/page-craft.md` (width, visuals, pages, proposals) and `references/agent-design.md`, then design every page of each concept. First `sitebrew_compose_candidates` with `dryRun: true` (`suggestedPages`), then one real call with `projectId`, `brief` (owner facts under plain names, `references/brief-fields.md`), `contentCore.candidates.a|b|c.design`, `referenceDna`. Compose runs once per folder.
5. Read `data.qaReport.blockingReasons`, `blockers` and `inputReport`. Fix real defects with `sitebrew_revise`, `mode: "L1"`, `expectedRevision` from the last result, `payload: { design: ... }`, up to three rounds. Sentences in `data.awaitingOwner` are not defects: keep them, never delete them for a clean report. Tell the owner what is in `ignored` and `warnings`, and, if `inputReport.forms.status` is `not-connected`, that nothing is collected. A thrown error saves nothing; blockers in `qaReport` are saved, so fix them by revise, not compose.
6. `data.missingMediaSlots` not empty: `references/media-slots.md`, else do not load it. `references/brief-shapes.md` only if the owner wants a quick plain draft without designs.
7. `sitebrew_studio_open` with `mode: "compare"`; share the link. List the owner's proposals (`page-craft.md`). Say each concept in one plain sentence in the owner's language, then which you prefer and why. Studio records the pick; in chat use `sitebrew_revise`, `mode: "L1"`, `expectedRevision` = latest, `payload: { selectedCandidate: "a" }`. Offer `sitebrew:revise` or `sitebrew:deliver`.

NEVER:
- Reuse one concept in three colours. The owner asked for three choices.
- Type a price, hour, promise or review the owner did not give. The audit blocks it and it misleads customers.
- Draw a photo or fill a photo slot with a stock or generated image. Visitors would take it for the real place.
- Say a field is on the site while `inputReport.ignored` lists it.
- Ask for API keys in chat. They belong in the user's own environment.
- Compose twice in one folder (`REVISION_CONFLICT`).
