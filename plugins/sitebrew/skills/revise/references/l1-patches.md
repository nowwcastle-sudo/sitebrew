# L1 Patch Reference (`sitebrew_revise`, `mode: "L1"`)

Read `<project>/.sitebrew/site.ir.json` read-only before every patch (`revision`, `selectedCandidate`, `pages`, `sections.<id>.props`, `brand`, `verifiedFacts`, `forms`, `candidates.<a|b|c>`). Candidate-level `sectionOverrides`, `brandOverrides`, `copyDelta`, and `design` win over shared top-level values.

## Merge Keys (Send Only Changed Fields)

| Key | Payload Shape | Behavioral Invariant |
|---|---|---|
| `sectionOverrides` / `sections` | `{ "<sectionId>": { "props": { "<k>": "<v>" }, "hidden"?: true, "factRefs"?: ["hours"] } }` | Merges into existing section ID (`INVALID_INPUT` if missing); `factRefs` replaces array |
| `copyDelta` | `{ "headline"?: "...", "subheadline"?: "...", "ctaLabel"?: "..." }` | Applies to `selectedCandidate` (default `a`) hero and CTA `ctaLabel` only |
| `brand` / `brandOverrides` | `{ "colors"?: { "light": {...}, "dark": {...} }, "fonts"?: { "display": "...", "body": "..." }, "radius"?: "none\|sm\|md\|lg\|full", "density"?: "compact\|balanced\|airy", "mode"?: "light\|dark\|system" }` |Recipe candidates only; update `light` + `dark` together using hex/`rgb()`/`hsl()`/`oklch()`/CSS names |
| `design` | `{ "a"?: { "pages"?: {...}, "css"?: "...", "fonts"?: [...], "review"?: {...} }, "all"?: { "vars": { "--accent": "#0b6e4f" } } }` | `pages` merges by route; `css`/`fonts`/`concept` replace per candidate; `all.vars` sets `body` CSS vars across designs |
| `designFolder` | `{ "designFolder": "design" }` | Re-adopts `design/<a\|b\|c>/*` files for designed candidates and adds new routes |
| `addPages` | `[{ "id": "privacy", "route": "/privacy", "title": "Privacy", "legal"?: true }]` | Appends empty page (`id` and `route` must be new); populate via `addSections` |
| `addSections` | `[{ "section": { "id": "story", "componentId": "content/about", "props": { "title": "...", "body": "..." }, "factRefs"?: [] }, "pageId"?: "home", "afterSectionId"?: "hero" }]` | Appends new section (`features/cards-grid`->`items`, `pricing/tier-matrix`->`plans`, `faq/split-accordion`->`faqs`, `stats/metric-strip`->`metrics`, `social-proof/editorial-quote`->`testimonials`, `*contact*`->contact) |
| `ackPinIds` | `["<pinId>"]` | Acknowledges locked/open pins modified in the same L1 revision (requires owner yes for locked pins) |

## Replace Keys (MUST Send Full Current Value + Edit)

`locale`, `locales`, `archetypePreset`, `verifiedFacts`, `sampleFactPaths`, `globals`, `pages`, `assets`, `candidates`, `selectedCandidate`, `forms`.

- ❌ Sending `{ "verifiedFacts": { "phone": "02-555-0199" } }` alone -> ✅ Copy all existing `verifiedFacts` keys plus the updated key (partial objects delete omitted facts).
- ❌ Sending `{ "pages": [editedPage] }` on multi-page site -> ✅ Send all `pages[]` entries in full when reordering `sectionIds`.
- ❌ Editing one candidate via `{ "candidates": { "b": ... } }` -> ✅ Include full `a`, `b`, and `c` objects when replacing `candidates`.
- ❌ Applying `brand.colors` to an agent-designed candidate -> ✅ Edit `design.<id>.css` (full stylesheet) or `design.all.vars` (`--var` tokens), then re-check `data.qaReport`.

## Owner Proposal Review (`design.<id>.review`)

- `DESIGN_ADDED_TEXT_UNREVIEWED` (`data.awaitingOwner`) blocks external compile/publish, NOT draft preview; never delete useful proposals just to silence it.
- Relay owner decisions via `{ "design": { "a": { "review": { "action": "accept|edit|remove|accept-low|accept-reason|remove-reason|accept-all|remove-all", "ownerQuote": "<>=3 chars>" } } } }` (`sentence`/`reason`/`text` as needed).
- NEVER invent `ownerQuote` or settle proposals without explicit owner wording.

## Vague Taste Request Mapping (One Lever Per Turn)

| User Phrase | Primary L1 Lever |
|---|---|
| "warmer / friendlier" | Shift `brand.colors` (`light` + `dark`) or `design` `--accent` toward warm amber/terracotta |
| "calmer / more premium" | Set `brand.density: "airy"` and mute high-chroma accents |
| "bolder / louder" | Increase `primary` contrast, tighten `radius`, sharpen `copyDelta.headline` |
| "softer / more modern" | Set `brand.radius: "lg"` or `"full"` |
| "darker / lighter" | Clarify whole-site `brand.mode` vs single surface/accent color before patching |
