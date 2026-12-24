---
name: revise
description: Use when someone wants to change a site Sitebrew already built, such as text, colours, fonts or photos, acting on Studio pins ("이 문구 바꿔줘"), custom code, hiding or reordering sections, or undo ("되돌려줘"). Not for a new site (new) or going live (deliver).
---

Use plain words in chat. Never mention IR, VDOM, recipe codes, token names, hex codes or CSS.

Use connected `sitebrew_*` tools when available; otherwise run the matching local `sitebrew` CLI subcommand with `--json` and `--project <dir>`, passing structured arguments with `--input <jsonFile>`.

| Step | Tool | Local CLI equivalent |
| --- | --- | --- |
| Read pins | `sitebrew_pins_list` | read `<dir>/.sitebrew/pins.json`, entries with `status` `open` |
| Change, undo, custom code | `sitebrew_revise` | `sitebrew revise --project <dir> --input <jsonFile> --json` (file holds `mode`, `expectedRevision`, `payload`) |
| Import image | `sitebrew_revise` (`media_import`) | `sitebrew media-import --project <dir> --slot <id> --file <path> --json` |
| Acknowledge pins | `sitebrew_pins_ack` | put `ackPinIds` in the L1 payload of the change, or use Studio's pin controls |
| Open Studio | `sitebrew_studio_open` | `sitebrew studio --project <dir> --mode revise --json` (keeps running until stopped; start it in the background and stop it when done) |

1. Read the state. `sitebrew_pins_list` with `status: "open"` lists pins (`pageId`, `sectionId`, `candidateId`, `note`, `locked`). Take `projectId` from earlier in the chat, or ask for the project folder and run `sitebrew_preflight`. Open `<project>/.sitebrew/site.ir.json` read-only. `revision` is the latest revision; it holds current text, `selectedCandidate` and page order. Never guess prop names.
2. Before you change anything, settle three things. Scope: edits to shared values (`sectionOverrides`, `brand`) reach every candidate that has no override of its own, while `copyDelta` and Studio follow the picked one, so ask whether the owner means the picked candidate or all. Reach: if the tools cannot do it (a brand-new section), say so and offer what is possible. Reversibility: prefer hiding a section to removing it, and ask before anything that deletes content. Vague wishes ("warmer"): the "Vague requests" table in the L1 file.
3. One change per `sitebrew_revise` call, `expectedRevision` = `data.revision` of the previous call. Load only the file for the mode in use, before the first call:
   - `L1` (text, colour, font, facts, hide or reorder sections, pins that are `locked`): `references/l1-patches.md`
   - `media_import` (photo), or `L2_prepare` then `L2_verify` (custom code): `references/media-and-l2.md`
   - `undo`: `references/undo-and-errors.md`
4. `sitebrew_studio_open`, `mode: "revise"`. Share the link and confirm the change shows on the picked candidate by re-reading the file or the preview (if not, L1 file, "Read first"). Say what changed.
5. `sitebrew_pins_ack` with only the pin IDs this revision solved and `appliedRevision`. A locked pin acknowledged inside the L1 call needs no second ack.

Errors: `references/undo-and-errors.md`, and `media-and-l2.md` for photos and code. One failing pin does not stop the rest.

NEVER:
- Send part of a replace key (`pages`, `candidates`, `verifiedFacts`, ...). It deletes the rest.
- Ack a pin before its revision succeeded. The user would think it was done.
- Retry with a higher `expectedRevision` without re-reading the file. A Studio edit may be lost.
- Put a generated picture in a `real-required` slot or label it `user-file`. The site would show invented photos as real.
- Change facts (prices, hours, addresses) without the user's value. A wrong fact misleads customers.
- Save a colour that is not a hex, `rgb()`, `hsl()` or `oklch()` value. Saving works, then compile and preview fail.
