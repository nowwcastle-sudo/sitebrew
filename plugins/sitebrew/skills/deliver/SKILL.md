---
name: deliver
description: Compile owned Sitebrew output, get explicit approval and deploy or export it.
---

Use plain, non-technical words in user-facing chat. Never mention IR, VDOM, recipe codes such as r11-nocturne, token names, hex codes, or CSS internals.

1. Call `sitebrew_compile` at the current revision. Choose `static` for a static site and `server` for a project that needs a Launch Add-on. Resolve blockers and let the user review the result.
2. If required real photos are still missing, name the affected sections in plain words. Keep them empty. Ask for genuine photos, import them, and compile again before public delivery. Leave the project in private review while those photos are missing.
3. Call `sitebrew_deploy_prepare` with the compiled revision, target, and visibility. Show the exact target, visibility, and artifact hash. Get explicit confirmation of all three in chat or through Studio.
4. After approval, call `sitebrew_deploy_execute` with the returned approval ID. For chat approval, also pass the confirmed target, visibility, and artifact hash. If any of those values change, prepare a fresh approval.
5. Report the live URL or exported paths and any temporary-share expiry. Offer an optional `optbrew` SEO/GEO audit in one line, described as a check for search and AI discovery.
