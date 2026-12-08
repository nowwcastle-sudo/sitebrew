---
name: revise
description: Revise a Sitebrew project from Studio pins, stage a custom edit, or restore a prior revision.
---

Get the project ID and current revision. Call `sitebrew_pins_list` for open pins and match each request to the relevant page and section.

- For copy, content and design-token changes, call `sitebrew_revise` with `mode: "L1"`, `expectedRevision` and the patch.
- For a custom component, call `sitebrew_revise` with `mode: "L2_prepare"`. Edit the staged workspace the tool returns. Call `sitebrew_revise` with `mode: "L2_verify"` to check and promote it. Read the blockers before retrying.
- For rollback, call `sitebrew_revise` with `mode: "undo"`, `expectedRevision` and the requested `targetRevision`.

After a successful edit, call `sitebrew_pins_ack` with the applied pin IDs and the returned revision. Open the result with `sitebrew_studio_open` in `revise` mode. Give the user the loopback launch URL for review.
