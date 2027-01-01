# Media Import & Isolated L2 Custom Code

## Media Slot Import (`mode: "media_import"`)

- Call `sitebrew_revise` with `mode: "media_import"`, `expectedRevision`, `payload: { slotId, filePath, source, alt? }`.
- `slotId` MUST exist in `.sitebrew/site.ir.json` `assets` or `data.missingMediaSlots` (one file per call; chain `data.revision`).
- `filePath` MUST be inside the project directory (PNG, JPEG, WebP, or script-free SVG; copy external files in first to avoid `UNSAFE_PATH`).

| `slotType` | Allowed `source` | Publish Rule |
|---|---|---|
| `real-required` | `"user-file"` only | Real owner photos only; empty slots omit cleanly at compile, fake/stock triggers `TRUTH_UNVERIFIED_REAL_MEDIA` |
| `decorative` | `"agent-gen"`, `"stock-free"`, `"user-file"` | Mood/illustration only; `"stock-free"` requires stock caption + photographer credit |

## Isolated L2 Custom Section (`mode: "L2_prepare"` -> `"L2_verify"`)

Use L2 only when L1 cannot express the section. Max 20 `.tsx`/`.jsx` files under `components/custom/**`, `<= 256 KiB` each.

1. Prepare: `sitebrew_revise` (`mode: "L2_prepare"`, `expectedRevision`, `payload: { targetSectionId, files?: ["components/custom/<name>.tsx"] }`). Retain `l2SessionId`, `workspaceRelDir`, `allowedPaths` (no revision increment yet).
2. Stage: write valid TSX/JSX into `workspaceRelDir/<allowedPath>` (entry `allowedPaths[0]` MUST have exactly one component `export default`).
3. Verify & promote: call `sitebrew_revise` (`mode: "L2_verify"`, same `expectedRevision`, `payload: { l2SessionId, stagedFiles? }`); stop and report plainly after 3 failed rounds.

## L2 Mode & Security Bounds (`❌ -> ✅`)

| L2 Mode | Allowed Imports & Syntax | Blocked (`L2_UNSAFE_CODE` / `TRUTH_PLACEHOLDER_TEXT`) |
|---|---|---|
| `static-jsx` | Zero imports, zero hooks, zero `'use client'`, semantic tags + static inline SVG | Event handlers, `<script>`, `<style>`, `style` object, `mailto:` forms |
| `react-client` | `'use client'`, `react`, `@/components/ui/*`, `@/lib/*`, `@/icons/*`, staged `./helper` exports | `fetch`, `window`, `document`, `process`, `eval`, `dangerouslySetInnerHTML`, `'use server'`, duplicate JSX props, broken TS/JS syntax |

- ❌ Importing unexported symbol from `./helper` or `export default 123` -> ✅ Match named exports across staged files and export a default function component.
- ❌ Leaving `TODO`, `TBD`, or `lorem ipsum` in JSX -> ✅ Use verified owner copy only (`TRUTH_PLACEHOLDER_TEXT`).
- ❌ Reusing another section's custom file path -> ✅ Pick a unique `components/custom/<section>.tsx` path (`FILE_OWNERSHIP_CONFLICT`).
