---
name: new
description: Create three website candidates from a short conversation and compare them in Sitebrew Studio.
---

Ask for the site's purpose, audience, main action, language and any verified business facts you need. Use the local project folder the user chooses. Leave unknown facts empty and surface any assets the user needs to supply.

1. Call `sitebrew_preflight` with `projectDir` and `create: true` for a new folder. Keep the returned `projectId`.
2. If the user supplies a URL or local image for inspiration, call `sitebrew_extract_reference` with one reference. Use the returned design DNA as input to candidate composition.
3. Call `sitebrew_compose_candidates` with `projectId`, the short `brief`, and `contentCore`. Show any blockers and ask for missing facts where needed.
4. Call `sitebrew_studio_open` in `compare` mode. Give the user the loopback launch URL. Ask them to compare and pick a candidate in Studio.
