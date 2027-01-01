# Installed Design Skill Arbitration

Optional pre-step before `concepts.md`. Never scan user disk, install/download skills, add connectors, or execute external skill scripts/hooks.

## Installed Skill Role Matrix

| Skill Name | Permitted Role | Hard Constraint |
|---|---|---|
| `frontend-design` | Lead visual shaper (default on Sonnet/smaller; Sitebrew method leads on Opus unless user asks) | Shapes visual execution per concept; `concepts.md` still derives the 3 owner-fact promises |
| `web-design-guidelines`, `design-critique`, `web-review`, `ui-review` | Post-compose screenshot reviewer (only if owner asks) | One pass, `<= 5` findings on `data.screenshots.files`, zero owner questions |
| `ui-ux-pro-max` | UX/touch/form/a11y lookup only | NEVER use its trade color/font defaults (prevents generic navy/gold clones) |
| `design-taste-frontend`, `taste-skill`, `impeccable`, `design-mirror`, SEO/Figma-write skills | Excluded | Skip external scripts, hooks, `PRODUCT.md`/`DESIGN.md` writes, and style-cloning |

## Arbitration Rules (`❌ -> ✅`)

- Owner instruction always wins (`"no skills"` or `"use <name>"`). If an unlisted web-design skill is visible, offer once in one line (default: no) and warn that external skill hooks follow host settings.
- State active choice in one line before drafting; if on Claude Code with no skill used, mention `frontend-design` at most once at session end.
- ❌ Letting an external skill invent copy, fetch CDN fonts/images, run servers, or write `DESIGN.md` -> ✅ Enforce Sitebrew contract: owner facts only, catalog fonts only, empty `real-required` photo slots, ordinary `design/<a|b|c>/` files.
- ❌ Querying Mobbin/Canva/Figma without consent or with private owner facts -> ✅ Read user's Figma/Canva kit only after explicit yes; send only generic trade/mood terms to reference tools.
