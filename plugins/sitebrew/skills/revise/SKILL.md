---
name: revise
description: Use when a user wants to modify an existing Sitebrew site, apply Studio pins ("이 문구 바꿔줘"), update copy/colors/fonts/facts, import photos, stage custom L2 sections, or undo a revision ("되돌려줘"). Not for creating a brand-new site (new) or deploying/exporting (deliver).
---

Speak plain user language in chat; never expose IR, VDOM, recipe IDs, token names, hex codes, or CSS selectors.

## Reference Routing

| Mode / Situation | Load On-Demand | Scope |
|---|---|---|
| `mode: "L1"` | `references/l1-patches.md` | Merge/replace keys, `design` patches, owner proposal `review`, `addPages`/`addSections` |
| `mode: "media_import"` or `L2_*` | `references/media-and-l2.md` | Slot photo imports and isolated `components/custom/*.tsx` workflow |
| `mode: "undo"` or blocker error | `references/undo-and-errors.md` | Snapshot diffing, rollback confirmation, `PIN_CONFLICT` / `REVISION_CONFLICT` |

## Execution Loop

1. Locate `projectId` (or run `sitebrew_preflight` on the project folder). Call `sitebrew_pins_list` (`status: "open"`) and read `<project>/.sitebrew/site.ir.json` read-only for `revision`, `selectedCandidate`, `pages`, `sections`, and `candidates.<id>.design`.
2. Settle scope before patching: candidates with `design` change via `design` patches (`css`, `fonts`, `pages`, `design.all.vars`), whereas `brand`/`sectionOverrides` affect recipe candidates. Prefer `hidden: true` over deleting sections; ask before destructive edits.
3. Load only the active mode reference and execute one logical change per `sitebrew_revise` call with `expectedRevision` equal to the latest `revision`. If `qaReport.fixFirst` reports new defects on a designed candidate, resolve them before stopping.
4. Open `sitebrew_studio_open` (`mode: "revise"`), share the link, and verify the change appears on the active candidate.
5. Call `sitebrew_pins_ack` (`pinIds`, `appliedRevision`) only after the revision succeeds and hard QA blockers are clear (pins passed via `ackPinIds` inside L1 are already acknowledged).

## Hard Boundaries (NEVER)

- NEVER send partial values for replace keys (`pages`, `candidates`, `verifiedFacts`, `forms`, `design.<id>.css`, `design.<id>.fonts`).
- NEVER call `sitebrew_pins_ack` before its revision succeeds or while hard QA blockers remain (`QA_BLOCKERS_UNRESOLVED`).
- NEVER bump `expectedRevision` blindly on `REVISION_CONFLICT` without re-reading `.sitebrew/site.ir.json`.
- NEVER import `agent-gen` or stock media as `user-file` or into a `real-required` slot, invent owner facts, or settle `review.ownerQuote` without the owner's actual words.
