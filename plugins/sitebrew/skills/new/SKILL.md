---
name: new
description: Use when someone wants a new website, landing page, homepage, shop or portfolio ("make me a site", "홈페이지 만들어줘"). Designs three different site concepts from a short chat and opens Studio to compare. Not for editing an existing project (revise) or going live (deliver).
---

Use plain words in chat; never IR, VDOM, recipe codes, token names, hex codes or CSS.

Ask once, skipping what the user said: purpose, audience, the one action a visitor should take, language, a reference site or image. Before step 3 `references/concepts.md` has you ask once for the few facts that help most; carry on if unanswered. Use only facts the user gives; leave the rest empty so the site shows an honest gap. Use a new empty folder.

1. `sitebrew_preflight` with `projectDir` and `create: true`; keep `projectId`. Blockers: `NODE_VERSION_UNSUPPORTED` (user installs the `minimum` Node), `UNSAFE_PATH` (other folder).
2. Optional: `sitebrew_extract_reference` with `url` or `imagePath`. Keep `referenceDna`. Borrow mood and rhythm only, never text, logo or photos. If it fails, go on.
3. Read `references/concepts.md` and find three concepts from this owner's facts, name and customers. Do not start HTML until its tests pass.
4. Read `references/page-craft.md` and `references/agent-design.md`, then write one concept at a time as an ordinary website in the project folder: `design/a/index.html`, more pages (`menu.html`, `visit/index.html`), a `style.css` they link to, drawings as `.svg`, a `concept.txt` line. Type the owner's phone, hours, address, email and name as plain text; Sitebrew binds them. After each concept call `sitebrew_compose_candidates` with `dryRun: true`, `designFolder: "design"`, `brief` (`references/brief-fields.md`), `contentCore: {}`: it checks the folders that exist and lists what it could not take in. Fix, then the next concept. With a, b and c, call again without `dryRun`.
5. Read `qaReport.blockingReasons`, `blockers`, `adoptionReport`, `screenshots` (`page-craft.md`, "Before you send"). Fix defects by editing the files, then `sitebrew_revise`, `mode: "L1"`, `expectedRevision` from the last result, `payload: { designFolder: "design" }`, up to three times. `awaitingOwner` sentences are not defects: keep them. Tell the owner what `ignored`, `warnings` and `inputReport.forms` say (`not-connected`: nothing is collected). `qaReport` blockers are saved: fix them by revise, not compose.
6. `data.missingMediaSlots` not empty: `references/media-slots.md`, else do not load it. `references/brief-shapes.md` only if the owner wants a quick plain draft without designs.
7. `sitebrew_studio_open` with `mode: "compare"`; share the link. List the owner's proposals (`page-craft.md`). Say each concept in one plain sentence in the owner's language, then which you prefer and why. In chat the pick is `sitebrew_revise`, `mode: "L1"`, `expectedRevision` = latest, `payload: { selectedCandidate: "a" }`. Offer `sitebrew:revise` or `:deliver`.

NEVER:
- Reuse one concept in three colours.
- Type a price, hour, promise or review the owner did not give. The audit blocks it.
- Draw a photo or fill a photo slot with a stock or generated image: visitors take it for the real place.
- Say a field is on the site while `inputReport.ignored` lists it.
- Ask for API keys in chat.
- Compose twice in one folder (`REVISION_CONFLICT`).
