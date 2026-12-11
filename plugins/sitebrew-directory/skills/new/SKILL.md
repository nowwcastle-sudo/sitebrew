---
name: new
description: Create three website candidates from a short conversation and compare them in Sitebrew Studio.
---

Use plain, non-technical words in user-facing chat. Never mention internal IR, VDOM, recipe codes such as r11-nocturne, design variable names, hex codes, or CSS internals.

Use connected `sitebrew_*` tools when available; otherwise run the matching local `sitebrew` CLI subcommand with `--json` and `--project <dir>` (passing structured arguments via `--input <jsonFile>`).

| Step | Tool | Local CLI equivalent |
| --- | --- | --- |
| Preflight folder | `sitebrew_preflight` | `sitebrew preflight --project <dir> --create true --json` |
| Extract reference | `sitebrew_extract_reference` | `sitebrew new --input <jsonFile> --json` |
| Compose three candidates | `sitebrew_compose_candidates` | `sitebrew new --project <dir> --input <jsonFile> --json` |
| Import image slot | `sitebrew_revise` (`media_import`) | `sitebrew media-import --project <dir> --slot <id> --file <path> --json` |
| Open compare Studio | `sitebrew_studio_open` (`compare`) | `sitebrew studio --project <dir> --mode compare --json` |

## Workflow

1. Ask for the site's purpose, audience, main action, language, and needed business facts. Use the local project folder chosen by the user. Leave unknown facts empty.
2. Run preflight with `projectDir` and `create: true` for a new folder, keeping the returned `projectId`.
3. If the user supplies a URL or local image for inspiration, extract one reference and pass its result as `referenceDna`.
4. Compose the three candidates with `projectId`, `brief`, and `contentCore`. Explain any blockers and ask for missing facts.
5. Inspect `missingMediaSlots`. For mood, illustrative, or editorial slots, use the host's native image generator when available with the prompt hint and recommended aspect ratio, save crisp raster images in a safe project subfolder, and import each immediately with `mode: "media_import"`, the latest `expectedRevision`, and `payload: { slotId, filePath, source: "agent-gen" }` (using `assetId` as `slotId`).
6. For `real-required` slots (actual products or premises), or if native generation is unavailable, keep the honest empty slot. Never fake a photo or reuse procedural stock. Ask the user to drop photos into chat for import as `source: "user-file"`, or guide them to Studio's local media guide dialog. Never request private secrets or external tokens in chat. Only genuine photos fill slots that require them.
7. Open Studio in `compare` mode, share the local `127.0.0.1` preview link, and ask the user to pick a candidate.
