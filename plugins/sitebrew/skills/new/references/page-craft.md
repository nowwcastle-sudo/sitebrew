# Perceptual Page Craft & Pre-Send Audit

Read `agent-design.md` alongside this guide for exact dialect, bindings, fonts, and blocker codes.

## Quantitative Perceptual Invariants

| Surface | Hard Bound | Counter-Slop Requirement |
|---|---|---|
| **First Screen (`1440x900` & `375x812`)** | Single `<h1>` (`<= 4` lines at 375px) visible in fold on every route; `/` includes primary action in fold | Loud display focal scale (`clamp(2.4rem, 6vw, 5rem)` up to `10vw+`) + hero visual `>= 33%` width |
| **Desktop Frame (`1440px`)** | Content spans `>= 60%` viewport width (`1100–1280px` frame; `DESKTOP_EMPTY_SIDES` below `0.60`) | Pair `60–75ch` prose columns with side visuals, asymmetric splits, or full-bleed bands (NEVER `350–420px` single centered strip) |
| **Phone Layout (`375px`)** | `padding-inline: 20px` on `main`/`header` (`>= 6px` edge clearance); prose columns `>= 8ch`; `scrollWidth <= clientWidth` | Stack multi-column rows, wrap labels, use `<nav data-sb-piece="menu">` for `>= 3` nav links (`NAV_STACKED`) |
| **Typography & Targets** | Body median `>= 1rem` (`16px`); description columns `>= 45ch`; tap targets `>= 24x24px` (`>= 44px` inline links) | Visible heading hierarchy; use Korean catalog family for Korean copy (`word-break: keep-all`) |
| **Contrast & Color Variables** | Body text `>= 4.5:1`, large/decorative text `>= 3.0:1` (`aria-hidden` text is still measured) | Define `--accent`, `--ink`, `--paper` on `body` and reference via `var(--*)` so `design.all.vars` recolors all candidates |
| **Home Depth (`THIN_PAGE`)** | Visible home text `>= 350` Korean chars (`>= 700` Latin chars) at `1440px` | Surface all offers, public prices, hours, contact facts, open top 2–3 `<details open>` FAQs, and main task on `/` |

## Anti-Attractor Visual & Copy Bounds (`❌ -> ✅`)

- ❌ Generic clip-art (gears, handshakes, lightbulbs) or implied stats graphics (charts, star rows, fake grey map tiles) -> ✅ Draw bespoke SVGs of owner goods/tools (`role="img"` + `aria-label`, or `aria-hidden="true"`) and link real maps.
- ❌ Repeating the same bio, service list, or contact block twice on one route (`DESIGN_REPEATED_TEXT`) -> ✅ State each block once per page and anchor-link to it.
- ❌ Meta-layout narration ("on the left you see...", "no backend server") -> ✅ Speak directly to visitor tasks and state what pressing send actually does (`mail-app` vs `connected`).
- ❌ Promising unbuilt mechanics ("get a quote in 60s", "reply within 24h") or ungiven numbers -> ✅ Bind owner facts (`tel:{{facts.phone}}`) and keep ungiven figures/promises out (`DESIGN_FIGURE_NOT_IN_BRIEF`, `DESIGN_PROMISE_NOT_IN_BRIEF`).
- ❌ Appending Korean particles directly to bindings (`{{brand.name}}은`) -> ✅ Isolate `{{brand.name}}` in its own element or reword without particle collision.
- ❌ Hiding 3–6 items inside `tabs` or stretching empty fixed-height cards -> ✅ Show `<= 6` items in full with item-specific SVG drawings; reserve `data-sb-piece="tabs"` for long multi-category lists.

## High-Trust Trades (`tax`, `law`, `clinic`, `finance`)

1. **Explicit Non-Promises (`DESIGN_LIMIT_NOT_SHOWN`)**: Render owner limits ("We do not promise refunds") prominently in business voice on the page.
2. **Form Safeguards (`DESIGN_FORM_NO_CONSENT`, `DESIGN_FORM_NO_NOTE`)**: Add required purpose-labelled consent checkbox, sensitive-data caution (no SSN/card/medical IDs), and inquiry-not-booking disclaimer.
3. **Emergency Routing (`DESIGN_CARE_NO_EMERGENCY_NOTE`)**: Any clinic page mentioning urgent symptoms MUST direct emergencies to `119`/`911` or nearest emergency room (animal clinics: 동물 응급실).
4. **Plain Service Headline**: Name concrete listed services and audience on first phone screen alongside phone, hours, and address.

## Facts vs Proposals (`awaitingOwner`) & Surgical Post-Compose Repair

- **Facts vs Proposals**: Facts auto-bind from `brief`; helpful added copy becomes `data.awaitingOwner` (`nextAction: "confirm_with_owner"`) settled by owner `review` (`ownerQuote` required).
- NEVER delete useful proposals to clear `DESIGN_ADDED_TEXT_UNREVIEWED`, and NEVER delete sample owner stand-ins (`hello@bakery.example`, `000` phone in `qaReport.standIns`).
- Inspect `data.screenshots.sheet` + `files` after compose and repair ONLY `qaReport.fixFirst` via minimal `sitebrew_revise` (`designFolder: "design"`, max 3 rounds); undo any edit causing overlap.
