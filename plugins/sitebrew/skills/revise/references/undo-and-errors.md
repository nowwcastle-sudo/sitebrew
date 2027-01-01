# Snapshot Undo & Revision Error Recovery

## Snapshot Undo (`mode: "undo"`)

1. Inspect `<project>/.sitebrew/snapshots/<N>/ir.json` against `.sitebrew/site.ir.json` (`N < expectedRevision`; `meta.json` holds only generic summaries).
2. Explain in plain words which later edits will be lost and obtain an explicit yes from the owner.
3. Call `sitebrew_revise` (`mode: "undo"`, `expectedRevision`: latest, `targetRevision`: `N` or omit for `expectedRevision - 1`).
4. Result commits a new monotonic revision (`expectedRevision + 1`) restoring snapshot `N`'s IR, owned files, and pin states (older snapshots remain undoable).

## Revision & Pin Blocker Table

| Blocker Code | Meaning | Deterministic Recovery |
|---|---|---|
| `REVISION_CONFLICT` | Project changed (`data.currentRevision`) | Re-read `.sitebrew/site.ir.json`, verify edit still applies, retry once; if repeated, ask user to finish Studio edits |
| `PIN_CONFLICT` | Locked open pin guards modified section (`data.pinIds`) | Show locked pin to user; after explicit yes, pass `ackPinIds: data.pinIds` in L1 payload (for `media_import`/L2, user unlocks in Studio) |
| `QA_BLOCKERS_UNRESOLVED` | `sitebrew_pins_ack` called while revision fails hard QA | Resolve `data.hardBlockers` via `sitebrew_revise` first, then call `sitebrew_pins_ack` on the clean revision |
| `SNAPSHOT_NOT_FOUND` | Missing or non-earlier `targetRevision` | List `.sitebrew/snapshots/` directories and pick `1 <= targetRevision < expectedRevision` |
| `INVALID_INPUT` | Unknown patch key, missing section/page ID, or bad media arg | Check exact schema in `l1-patches.md` or `media-and-l2.md` against `.sitebrew/site.ir.json` |
| `INVALID_SITE_IR` | Patch broke IR integrity (`data.errors` paths) | Ensure every `pages[].sectionIds` entry exists in `sections` and required fields are intact |
| `PROJECT_BUSY` | Concurrent writer holds `.sitebrew/write.lock` | Wait briefly and retry once; if persistent, ask user to close competing Sitebrew processes |
| `TRUTH_*` | Placeholder copy or unverified media/fact ref | Ask owner for real value or remove unverified reference via `sitebrew_revise` |
