---
name: new
description: Create three website candidates from a short conversation and compare them in Sitebrew Studio.
---

Use plain, non-technical words in user-facing chat. Never mention IR, VDOM, recipe codes such as r11-nocturne, token names, hex codes, or CSS internals.

Ask for the site's purpose, audience, main action, language, and needed business facts. Use the local project folder the user chooses. Leave unknown facts empty.

1. Call `sitebrew_preflight` with `projectDir` and `create: true` for a new folder. Keep the returned `projectId`.
2. If the user supplies a URL or local image for inspiration, call `sitebrew_extract_reference` with one reference and pass its result as `referenceDna`.
3. Call `sitebrew_compose_candidates` with `projectId`, `brief`, and `contentCore`. Explain any blockers and ask for the facts needed to resolve them.
4. Inspect `missingMediaSlots`. For mood, illustrative, or editorial slots, use the host's native image generator (such as `image-generator` or `image_gen`) when available. Use the prompt hint and recommended aspect ratio. Save crisp raster images in a safe project subfolder and import each immediately via `sitebrew_revise` with `mode: "media_import"`, the latest `expectedRevision`, and `payload: { slotId, filePath, source: "agent-gen" }`. Use the slot's `assetId` as `slotId`.
5. For `real-required` slots (actual products or premises), or if native generation is unavailable, keep the honest empty slot. Never fake a photo or reuse procedural stock. Ask the user to drop photos into chat for import as `source: "user-file"`, or open Studio's image-key guide (`<dialog id="media-key-guide">`, “대화창에 요청하기”). Never ask for raw API keys in chat. Only genuine photos fill slots that require them.
6. Call `sitebrew_studio_open` in `compare` mode. Share the local preview link and ask the user to pick a candidate in Studio.
