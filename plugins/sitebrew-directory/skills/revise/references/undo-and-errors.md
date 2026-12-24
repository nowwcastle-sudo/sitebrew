# Undo and errors

## Undo

`sitebrew_revise`, `mode: "undo"`, `expectedRevision` = the latest, `targetRevision` = the revision to go back to. It must be lower than `expectedRevision`. If you leave it out, it goes back one.

1. Find the target. `<project>/.sitebrew/snapshots/N/ir.json` is the site as it was at revision `N`. A snapshot is saved when its revision is replaced, so the latest revision exists only in `.sitebrew/site.ir.json`. `meta.json` holds only a generic summary ("Apply L1 patch"); it does not say what changed. Compare `ir.json` of the target with `.sitebrew/site.ir.json` to see, in plain words, what the user would lose.
2. Say which later edits are lost and get a clear yes.
3. Undo saves a new revision (latest + 1) with the target's content and the target's pins. Older snapshots stay, so the undo itself can be undone. Pins you acked after the target open again.
4. `SNAPSHOT_NOT_FOUND`: that revision does not exist, or it is not earlier than the latest. List `.sitebrew/snapshots` and choose again.

## Errors

The code is `blockers[0].code` of the result. Details sit in `data` (`data.currentRevision`, `data.errors`).

| Code | Do |
|---|---|
| `REVISION_CONFLICT` | something else changed the project. `data.currentRevision` is the latest. Re-read `.sitebrew/site.ir.json`, check the request still applies, retry once. If it conflicts again, tell the user someone is editing in Studio, and ask them to finish or close it. |
| `PIN_CONFLICT` | a locked pin guards that section (`data.pinIds`). Show the pin to the user and get a yes, because acknowledging marks it done. L1: resend with `"ackPinIds": [<those ids>]` in the same payload. Photo import or custom code cannot carry `ackPinIds`: tell the user a locked pin guards the section and ask them to acknowledge or unlock it in Studio, then retry. |
| `INVALID_INPUT` | the patch key, section ID or value is wrong, or (for a photo) the slot, file type or path. Fix it from `l1-patches.md`, `media-and-l2.md` or the file; never guess a new key. |
| `INVALID_SITE_IR` | the patch made the site invalid (for example a page lists a section that does not exist). `data.errors` lists the bad paths such as `ir.pages.0.sectionIds`. Fix the patch. |
| `PROJECT_BUSY` | another change is saving. Wait a moment and retry once. If it stays busy, ask the user to close other Sitebrew windows. |
| `TRUTH_*` | placeholder or sample text, or unlinked facts. Ask the user for real input. |
