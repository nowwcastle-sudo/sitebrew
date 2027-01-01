# Post-Compose Missing Media Slots

Inspect `data.missingMediaSlots` (`assetId`, `slotType`, `alt`, `sectionIds`, `recommendedAspect`, `promptHint`).

## Slot Resolution Table

| `slotType` | Visual Role | Action | `media_import` `source` |
|---|---|---|---|
| `decorative` | Mood, editorial art, texture, scene | Generate raster/SVG in project subfolder from `promptHint` + `recommendedAspect`, then import | `"agent-gen"` (licensed free stock: `"stock-free"`) |
| `real-required` | Real product, premises, staff, credential | Leave empty until owner provides real photo in chat, then import | `"user-file"` |

## Import Invariants (`❌ -> ✅`)

- Import one slot per call: `sitebrew_revise` (`mode: "media_import"`, `expectedRevision`, `payload: { slotId, filePath, source, alt? }`), chaining the returned `data.revision`.
- ❌ Putting generated/stock media in `real-required` or labeling it `"user-file"` -> ✅ Leave `real-required` empty (compiled site omits empty slots cleanly; fake media triggers `TRUTH_UNVERIFIED_REAL_MEDIA`).
- ❌ Passing absolute paths outside project root (`UNSAFE_PATH`) -> ✅ Copy PNG/JPEG/WebP/plain-SVG inside project folder first and pass project-relative `filePath`.
- ❌ Asking for image API keys in chat -> ✅ Point user to Studio's image-setup guide for optional environment variables.
