# Photos and custom code

## Importing a photo

`sitebrew_revise`, `mode: "media_import"`, `expectedRevision` = latest, `payload: { "slotId": "<asset id>", "filePath": "<path inside the project folder>", "source": "user-file" or "agent-gen", "alt": "<optional>" }`.

- `slotId` must be an existing slot: a key of `assets` in `.sitebrew/site.ir.json`, or an entry of `data.missingMediaSlots` after compose. Do not invent IDs. Importing again into a slot that already has a picture replaces it.
- `filePath` is relative to the project folder. Copy a file from elsewhere into the project first. Accepted: PNG, JPEG, WebP, and plain SVG without scripts.
- `user-file`: a photo the user supplied. `agent-gen`: a picture you generated. Only `decorative` slots may take `agent-gen`. A `real-required` slot (real product, premises, people) takes only the user's own photo.
- The user's photo replaces a stand-in. After import, mention that the section is no longer a preview.
- Errors: `INVALID_INPUT` (wrong slot, file type or path), `UNSAFE_PATH` (outside the project).

## Custom code (L2)

Use only when L1 cannot do it. It replaces how one existing section looks and behaves. Code lives in `components/custom/**` as `.tsx` or `.jsx` files, at most 20 files and 256 KiB each.

**Fill every real-photo slot first.** While a `real-required` slot is empty, verification fails (`truthGate` and `realRequiredMedia` in `data.hardGates`). If the owner has no photo yet, custom code has to wait: say so plainly and offer an L1 change instead.

1. `sitebrew_revise`, `mode: "L2_prepare"`, `expectedRevision` = latest, `payload: { "targetSectionId": "<existing section>", "files": ["components/custom/<name>.tsx"] }` (`files` is optional). Keep `l2SessionId`, `workspaceRelDir` and `allowedPaths` from the result.
2. Write the code only inside `workspaceRelDir`, only the allowed paths. The first allowed path is the main module and must exist. It must `export default` a component.
   - Static section (text, lists, layout): no imports, no hooks, no `'use client'`. Example: `export default function Menu() { return (<section><h2>Today</h2><p>Salt bread</p></section>) }`
   - Interactive section (state, events): start with `'use client'`. Import only from `react` and from other files you stage next to it (`./helper`). No network calls, `eval`, or `use server`.
   - Use real text from the user. Placeholder wording fails with `TRUTH_PLACEHOLDER_TEXT`.
3. `sitebrew_revise`, `mode: "L2_verify"`, the same `expectedRevision` as the prepare (prepare saves no revision), `payload: { "l2SessionId": "<id>" }` (add `"stagedFiles": { "<path>": "<file text>" }` if you did not write the files to disk). It runs the code in an isolated preview with safety checks.
4. On success a new revision is saved and the section's `kind` becomes `l2-custom`. On `L2_VERIFICATION_FAILED` read `data.hardGates`: each gate has a `status`; fix the ones that are `fail`. Stop after three failed rounds and tell the user plainly what does not work.

Errors: `FILE_OWNERSHIP_CONFLICT` (that file belongs to another section; choose another name), `L2_UNSAFE_CODE` (remove network calls, eval, or imports outside the list above), `INVALID_INPUT` about the session or the primary module (wrong session ID, or the first allowed file is missing: write or stage it), `REVISION_CONFLICT` (the project changed since prepare: prepare again), `TRUTH_PLACEHOLDER_TEXT` (replace placeholder wording with real text).
