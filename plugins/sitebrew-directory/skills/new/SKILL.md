---
name: new
description: Use when someone wants a new website, landing page, homepage, shop or portfolio ("make me a site", "홈페이지 만들어줘"). Builds three candidates from a short chat and opens Studio to compare. Not for editing an existing project (revise) or going live (deliver).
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

Ask once, in one round, skipping what the user said: purpose, audience, the one action a visitor should take, language, the business facts the site will state (name, address, phone, hours, prices, licence numbers), and a reference site or image if they like one. Use only facts the user gives; leave the rest empty so the site shows an honest gap. Agree on a new, empty folder.

Before composing, settle three things. Which facts did the owner really give? Only those go in. Is one page enough? Several pages or a special layout need an explicit layout (`references/brief-shapes.md`); otherwise pass plain owner fields. Was a reference named? Then step 2, and candidate `b` follows it.

1. `sitebrew_preflight` with `projectDir` and `create: true`. Keep `projectId`. Blockers: `NODE_VERSION_UNSUPPORTED` (user installs the `minimum` Node), `UNSAFE_PATH` (other folder).
2. Optional: `sitebrew_extract_reference` with `url` or `imagePath`. Keep `referenceDna`. Borrow mood, rhythm and colour feel only, never text, logo or photos. If it fails, go on without it.
3. Read `references/brief-fields.md`. `sitebrew_compose_candidates` with `projectId`, `brief` = the owner's facts under their plain names (no renaming, no invented values), `contentCore: {}`, `referenceDna`. Keep `data.revision`.
4. Read `data.inputReport`. Tell the owner what is in `ignored` and `warnings`. Compare `pages` in `.sitebrew/site.ir.json` with your plan. A missing section cannot be added by revising and compose runs once per folder, so redo it in a new empty folder. Clear `TRUTH_PLACEHOLDER_TEXT` and `TRUTH_FACT_REF_MISSING` with `sitebrew:revise` before Studio; they block the preview. Missing photos do not: revision 1 is saved with them as `blockers`. A thrown error saves nothing; fix and retry.
5. `data.missingMediaSlots` not empty: follow `references/media-slots.md`, otherwise do not load it. Load `references/brief-shapes.md` only for an explicit layout, an unknown blocker, or to weigh the candidates.
6. `sitebrew_studio_open` with `mode: "compare"`; share the link. Describe all three by feel, then say which you prefer and why (brief-shapes, "Choosing"). Studio records the pick; in chat use `sitebrew_revise`, `mode: "L1"`, `expectedRevision` = latest, `payload: { selectedCandidate: "a" }`.
7. Offer `sitebrew:revise` or `sitebrew:deliver`.

NEVER:
- Say a field is on the site while `inputReport.ignored` lists it. The owner would find it missing.
- Invent a price, review, address, hour or licence number to clear a blocker. A made-up fact misleads customers.
- Fill a real-photo slot with a generated or stock image. Visitors would take it for the real place.
- Ask for API keys in chat. Keys belong in the user's own environment; Studio's image-setup guide shows the safe way.
- Call `sitebrew_compose_candidates` on a project that has a revision (`REVISION_CONFLICT`). Use a new empty folder.
