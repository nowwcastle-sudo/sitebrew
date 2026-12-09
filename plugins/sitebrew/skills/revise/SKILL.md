---
name: revise
description: Apply Studio feedback, import images, verify custom edits, or restore a prior Sitebrew revision.
---

Use plain, non-technical words in user-facing chat. Never mention IR, VDOM, recipe codes such as r11-nocturne, token names, hex codes, or CSS internals.

Get the project ID and latest revision. Call `sitebrew_pins_list` for open Studio pins. Match each request to its page, section, and candidate. Use the user's chosen candidate and preserve their saved edits.

- For copy and styling changes, call `sitebrew_revise` with `mode: "L1"`, the current `expectedRevision`, and the overlay patch in `payload`. Check the result in light and dark themes. Keep content, controls, and legibility consistent across both.
- If `sitebrew_compose_candidates` reports `missingMediaSlots`, inspect each slot. For mood, illustrative, and editorial slots, use the host's native image generator (such as `image-generator` or `image_gen`) when available. Match the prompt hint and aspect ratio. Save crisp raster files in a safe local project subfolder and import them immediately before review. For `real-required` slots, or if native generation is unavailable, keep the honest empty slot. Never fake a photo or reuse procedural stock. Ask the user to drop photos into chat or open Studio's image-key guide (`<dialog id="media-key-guide">`, “대화창에 요청하기”). Never ask for raw API keys in chat. Use genuine user photos for actual products or premises.
- For generated or user-supplied images, call `sitebrew_revise` with `mode: "media_import"`, the latest `expectedRevision`, and `payload: { slotId, filePath, source }`. Use the slot's `assetId` as `slotId`, `"agent-gen"` for generated images, and `"user-file"` for photos the user supplies.
- For user-owned custom code, call `sitebrew_revise` with `mode: "L2_prepare"` and the current revision. Edit in the returned workspace. Call `sitebrew_revise` with `mode: "L2_verify"` to check and promote the staged edit. Fix reported blockers there before retrying.
- For a rollback, call `sitebrew_revise` with `mode: "undo"`, the latest `expectedRevision`, and the requested `targetRevision`.

After success, use the returned revision for the next edit. Call `sitebrew_pins_ack` with only the applied pin IDs and their applied revision. Open Studio with `sitebrew_studio_open` in `revise` mode and share the local review link.
