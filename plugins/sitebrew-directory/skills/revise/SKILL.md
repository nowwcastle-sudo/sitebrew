---
name: revise
description: Apply Studio feedback, import images, verify custom edits, or restore a prior Sitebrew revision.
---

Use plain, non-technical words in user-facing chat. Never mention internal IR, VDOM, recipe codes such as r11-nocturne, design variable names, hex codes, or CSS internals.

Use connected `sitebrew_*` tools when available; otherwise run the matching local `sitebrew` CLI subcommand (`revise`, `media-import`, `studio`) with `--json`, `--project <dir>`, and `--input <jsonFile>`.

## Modes

| Action | Tool | Purpose |
| --- | --- | --- |
| Read Studio pins | `sitebrew_pins_list` | List open user feedback pins |
| Copy or styling edit | `sitebrew_revise` (`mode: "L1"`) | Apply overlay patch at `expectedRevision` |
| Media import | `sitebrew_revise` (`mode: "media_import"`) | Fill `slotId` (`assetId`) with `"agent-gen"` or `"user-file"` |
| Custom code stage | `sitebrew_revise` (`mode: "L2_prepare"` / `"L2_verify"`) | Prepare staged workspace and promote after checks |
| Rollback | `sitebrew_revise` (`mode: "undo"`) | Restore `targetRevision` cleanly |
| Acknowledge pins | `sitebrew_pins_ack` | Close only the applied pin IDs |
| Open Studio | `sitebrew_studio_open` (`mode: "revise"`) | Share the updated local Studio preview |

## Workflow

1. Get the project ID and latest revision, then read open Studio pins. Match each request to its page, section, and candidate, preserving saved edits on the chosen candidate.
2. For copy and styling changes (`mode: "L1"`), check both light and dark themes so content, controls, and legibility stay consistent.
3. If `missingMediaSlots` are reported, generate mood/illustrative/editorial assets natively when available and import via `mode: "media_import"` (`source: "agent-gen"`). For `real-required` slots or when generation is unavailable, keep the honest empty slot, never fake photos, and ask the user for genuine photos (`source: "user-file"`) or point to Studio's media guide dialog. Never request private secrets or personal account access in chat.
4. For user-owned custom code, prepare an isolated workspace with `mode: "L2_prepare"`, make the edit inside that workspace, and validate/promote with `mode: "L2_verify"` (fixing any reported blockers before retrying).
5. After success, advance to the returned revision, acknowledge only applied pin IDs with their applied revision, and open Studio in `revise` mode.
