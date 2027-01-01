---
name: new
description: Use when a user wants to create a new website, landing page, shop, clinic, or portfolio ("make me a site", "홈페이지 만들어줘") by drafting three distinct candidates and comparing them in local Sitebrew Studio. Not for editing an existing project (revise) or publishing/deploying (deliver).
---

Speak plain user language in chat; never expose IR, VDOM, recipe IDs, token names, or raw CSS.

## Reference Routing

| Phase | Load On-Demand | Purpose |
|---|---|---|
| Optional skill check | `references/design-skills.md` | Arbitrate installed frontend design skills before drafting |
| Pre-HTML ideation | `references/concepts.md` | Derive 3 distinct owner-fact concepts and pass pre-HTML tests |
| Brief normalization | `references/brief-fields.md` | Map raw owner facts, channels, forms, and context limits |
| Authoring & QA | `references/page-craft.md`, `references/agent-design.md` | HTML/CSS dialect, pieces, perceptual bounds, and blocker fixes |
| Empty media slots | `references/media-slots.md` | Load only when `data.missingMediaSlots` is non-empty |
| Plain recipe draft | `references/brief-shapes.md` | Load only when user requests fast recipe mode without custom HTML |

## Execution Loop

1. Ask at most once for missing essentials (purpose, audience, primary visitor action, language, reference URL/image, core business facts). Proceed with honest gaps if unanswered.
2. Call `sitebrew_preflight` (`projectDir`, `create: true`) and retain `projectId`. Optional: call `sitebrew_extract_reference` (`url` or `imagePath`) for mood `referenceDna`.
3. Follow `references/concepts.md`: optional `sitebrew_compose_candidates` (`dryRun: true`, `brief`, `contentCore: {}`) to inspect `bindable` and `qaLessonsWarning`, then build 3 distinct concepts as ordinary files in `design/a/`, `design/b/`, `design/c/` (`index.html`, subpages, `style.css`, `.svg`, `concept.txt`) with identical routes.
4. Validate via `sitebrew_compose_candidates` (`dryRun: true`, `designFolder: "design"`, `brief`, `contentCore: {}`). Fix `designBlockers` and `qaPreview.blockingReasons`, then call `sitebrew_compose_candidates` without `dryRun` once.
5. Inspect `qaReport.fixFirst`, `blockers`, `adoptionReport`, and `screenshots`. Repair defects in `design/*` and apply via `sitebrew_revise` (`mode: "L1"`, `expectedRevision`, `payload: { designFolder: "design" }`, max 3 passes). Keep `awaitingOwner` proposals intact and report `inputReport` (`ignored`, `warnings`, `forms.status`).
6. Open `sitebrew_studio_open` (`mode: "compare"`), share the loopback link, summarize each concept in one plain sentence, present `awaitingOwner` proposals, and record any chat pick via `sitebrew_revise` (`mode: "L1"`, `payload: { selectedCandidate: "a" }`).

## Hard Boundaries (NEVER)

- NEVER recolor one layout across three candidates (`DESIGN_CLONED`).
- NEVER invent prices, hours, promises, credentials, or reviews not in owner facts.
- NEVER place generated or stock images into `real-required` photo slots.
- NEVER claim an `inputReport.ignored` field is live on the site, ask for API keys in chat, or call `sitebrew_compose_candidates` twice on one project (`REVISION_CONFLICT`).
