---
name: deliver
description: Compile owned Sitebrew output, get explicit approval and deploy or export it.
---

1. Call `sitebrew_compile` at the current revision. Choose `static` for a static site and `server` when the project needs a Launch Add-on. Resolve compile blockers and give the user a chance to review.
2. Call `sitebrew_deploy_prepare` with the compiled revision, chosen target and visibility. Show the exact target, visibility and artifact hash. Ask the user to confirm those values for this deployment. If they use Studio, have them confirm this approval there.
3. Only after that confirmation, call `sitebrew_deploy_execute` with the returned approval ID. For approval in chat, also pass the confirmed target, visibility and artifact hash. If the artifact changes, prepare a fresh approval and ask again.
4. Report the live URL, expiration conditions for a temporary share, or exported file paths as applicable. Offer `optbrew` in one line if the user wants a search and AI discovery audit.
