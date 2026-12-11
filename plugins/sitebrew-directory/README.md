# Sitebrew

Sitebrew turns a short conversation into three website candidates that you can inspect side by side in your local browser. It ships as Markdown skill instructions and metadata that guide Claude through your local `sitebrew` workspace with zero accounts, zero external tokens, and zero bundled scripts inside this plugin.

## Capabilities

- **new**: Gather site purpose, audience, core copy, and optional inspiration, compose three distinct candidates, and open local Sitebrew Studio (`127.0.0.1`) in compare mode.
- **revise**: Read open Studio pins, apply copy, theme, or media updates (`L1`), stage verified custom code edits (`L2`), or restore an earlier revision (`undo`).
- **deliver**: Compile owned static or server Next.js output, verify missing real-photo gaps stay marked, and require explicit confirmation of target, visibility, and artifact hash before exporting or deploying.

## Tooling & Boundaries

- When `sitebrew_*` tools are connected in your session, Claude calls them directly; otherwise it invokes the matching `sitebrew` local CLI subcommands (`preflight`, `new`, `revise`, `media-import`, `studio`, `deliver`, `deploy`) with JSON options.
- Local Studio runs strictly on `127.0.0.1`. Missing business facts or real product photos stay explicitly marked rather than fabricated.
- No deployment or external hosting action runs without explicit confirmation of the exact target, visibility scope, and compiled hash.

## Links

- **Documentation:** [https://github.com/nowwcastle-sudo/sitebrew#readme](https://github.com/nowwcastle-sudo/sitebrew#readme)
- **Support & Issues:** [https://github.com/nowwcastle-sudo/sitebrew/issues](https://github.com/nowwcastle-sudo/sitebrew/issues)
- **Privacy Policy:** [https://github.com/nowwcastle-sudo/sitebrew/blob/main/PRIVACY.md](https://github.com/nowwcastle-sudo/sitebrew/blob/main/PRIVACY.md)
- **Terms of Service:** [https://github.com/nowwcastle-sudo/sitebrew/blob/main/TERMS.md](https://github.com/nowwcastle-sudo/sitebrew/blob/main/TERMS.md)
