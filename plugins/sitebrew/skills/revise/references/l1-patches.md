# L1 patches

Call: `sitebrew_revise`, `mode: "L1"`, `expectedRevision`, `payload` = the patch (or `{ patch: {...} }`). The patch must not be empty. Any key not listed here fails with `INVALID_INPUT` ("Invalid L1 patch field").

## Read first

Open `<project>/.sitebrew/site.ir.json` (read only, never write into `.sitebrew/`). It holds:
- `revision`, `selectedCandidate`
- `sections.<id>.props`: current text and values. Use these exact prop names.
- `pages[]`: `id`, `route`, `title`, `sectionIds` (the order on the page)
- `brand`, `verifiedFacts`, `assets`, `forms`
- `candidates.<a|b|c>`: each can carry its own `copyDelta`, `sectionOverrides` and `brandOverrides`. For that candidate they win over the shared values. If a patch seems to have no effect on the picked candidate, look there.

## Merge keys (give only what changes)

| Request | Payload |
|---|---|
| Change a section's text or settings | `{ "sectionOverrides": { "<sectionId>": { "props": { "<prop>": "<value>" } } } }`. Other props of that section stay. The section must already exist. |
| Hero headline, subheadline or button text | `{ "copyDelta": { "headline": "...", "subheadline": "...", "ctaLabel": "..." } }`. Applies to the picked candidate only. Only hero (`headline`, `subheadline`, `ctaLabel`) and call-to-action (`ctaLabel`) sections take it. |
| Colours | `{ "brand": { "colors": { "light": { "primary": "#b45309" }, "dark": { "primary": "#f59e0b" } } } }`. Names: `primary`, `secondary`, `accent`, `ink`, `surface` (`primary-foreground` is chosen for readability by itself; set it only to override). Value: hex (`#b45309`), `rgb()`, `hsl()`, `oklch()` or a plain CSS colour name (not "warm orange"). L1 refuses anything else and names the field. Change light and dark together. Turn plain words ("warmer green") into a concrete value yourself; never ask the user for a colour code. |
| Fonts | `{ "brand": { "fonts": { "display": "<family name>", "body": "<family name>" } } }`. Keep the current names from the file unless the user asked. An unknown family still compiles but renders in a fallback font, so prefer the families already in the file or well-known ones, and a Korean-capable one for Korean text. |
| Look and feel | `{ "brand": { "radius": "none\|sm\|md\|lg\|full", "density": "compact\|balanced\|airy", "mode": "light\|dark\|system" } }` |
| Hide or show a section | `{ "sectionOverrides": { "<sectionId>": { "hidden": true } } }`, `false` shows it again |

`sections` works like `sectionOverrides`. Both throw `INVALID_INPUT` for an ID that does not exist.

## Designed candidates

A candidate with `design` in `.sitebrew/site.ir.json` (`candidates.<id>.design`: `concept`, `fonts`, `css`, `pages`) is the agent's own HTML and CSS. Full rules, markup limits and blocker codes: the `new` skill's `agent-design.md`.

- Change one page: `{ "design": { "a": { "pages": { "/menu": "<main>...</main>" } } } }`. Pages merge by route, so send the whole page you change and leave the other routes out.
- `css`, `fonts` and `concept` replace when sent. To change one colour, read the current `css`, edit it, send all of it.
- Colours, fonts and layout of a designed candidate are in its `css`, not in `brand`. A `brand` patch changes recipe candidates only.
- Facts: `{ "verifiedFacts": { ...all existing facts, plus the change } }` reaches every candidate that binds `{{facts.<key>}}`, with no page edit. Text typed literally into a page does not move; find and change it in each candidate.
- The result carries `data.qaReport`. Read `blockingReasons` and fix them in the same way; do not report done while a reason you caused is open.
- A design patch needs a candidate that already has a design (`INVALID_INPUT` otherwise).
- Each candidate has its own `css` and `pages`. A colour or font change the owner wants on every candidate is sent once per candidate that should change; a patch to `a` leaves `b` and `c` as they were.
- A sentence you add or rewrite that states a promise, procedure, number or fact the owner did not give is a proposal (`DESIGN_ADDED_TEXT_UNREVIEWED`). Publishing waits; the draft does not: it sits in `data.awaitingOwner`, not in `blockers`, so never delete it to clear a report. The owner settles it in Studio, or in chat you send `{ "design": { "a": { "review": { "action": "accept|edit|remove|accept-all|remove-all", "sentence": "...", "text": "owner's wording (edit only)", "ownerQuote": "the owner's own words, 3+ characters" } } } }`. Never settle for the owner; the call is refused without the quote. A changed sentence is a new proposal. `remove` and `remove-all` cut the sentence even when it holds the owner's name or another binding, drop a box or heading left empty, and turn a removed page title into the business name; the removed text is gone from the compiled site, while the stored draft keeps it so an undo restores it. For a picture without the yellow proposal marks, open the Studio preview address with `?clean=1`; `data.screenshots` never shows marks.
- A colour or font request goes to all three candidates, one patch each. Keep each design's colours as CSS custom properties at the top of its `css`, so one line changes it.
- A shared colour ("make the accent green"): `{ "design": { "all": { "vars": { "accent": "#0b6e4f" } } } }` sets `--accent` on `body` in every designed candidate, one call. It reaches only CSS that reads `var(--accent)`; a hard-coded hex stays, so edit that candidate's `css` too. Names: letters, digits, `-`. Values: plain CSS colours or lengths. Check contrast again after the change.
- New TEXT_CRUSHED or TEXT_AT_EDGE after a patch: pad `main` and the header with `padding-inline: 20px` at 375 px and widen the squeezed text column (`agent-design.md` table).

## Replace keys (the whole value is replaced, so send the complete value)

`locale`, `locales`, `archetypePreset`, `verifiedFacts`, `sampleFactPaths`, `globals`, `pages`, `assets`, `candidates`, `selectedCandidate`, `forms`.

**Sending part of a value deletes the rest**: a `pages` array with one page removes the other pages, a `verifiedFacts` with one fact removes the other facts. Read the current value, change only what the user asked, send all of it.

- **A fact the user confirmed** (`verifiedFacts`): values are plain text, a number, true/false or null, never nested. Send every existing fact plus the change, with the key names already in the file. A fact reaches the page only through a section's `factRefs` (set it with `sectionOverrides: { "<id>": { "factRefs": ["hours"] } }`, which replaces the list). Text typed into `sections.<id>.props` is not linked: search the props for the old value and change it too.
- **Reorder, move or remove a section on a page**: send the full `pages` array. Edit only `sectionIds` of the page concerned and copy every page's `id`, `route`, `title`, `description` and `legal` as read. Every ID must exist in `sections`. Example, moving `faq` above `services`:
  `{ "pages": [ { "id": "home", "route": "/", "title": "...", "sectionIds": ["hero", "faq", "services", "contact"] }, <every other page exactly as read> ] }`
  To keep the section but not show it, hide it instead (merge table). It is reversible.
- **Settings of one candidate**: `candidates` replaces all of it. Send `a`, `b` and `c`, copying the two you do not change.
- **Forms**: `forms.contactLink` is `{ "type": "mailto" or "tel", "value": "..." }`. `forms.submitForm` is `{ "provider": "cf-worker\|formspree\|web3forms\|launch-addon", "endpoint": "...", "enabled": true }`.

## A pin on another candidate

Pins name a `candidateId`. Studio and `copyDelta` follow `selectedCandidate`. Shared edits (`sectionOverrides`, `brand`) reach every candidate that has no override of its own for that value. For a pin on a candidate that is not selected, ask the user: switch to it, or change that one only.
- Switch and edit together: `{ "selectedCandidate": "b", "copyDelta": { "headline": "..." } }`. The copy applies to `b`.
- Change one candidate only: send the whole `candidates` object, all of `a`, `b` and `c` as read, with only that candidate's `sectionOverrides`, `brandOverrides` or `copyDelta` edited. Example for `b`: copy `candidates` from the file, and inside `b.brandOverrides.colors` change `light.primary` and `dark.primary` while keeping every other value that was there: `{ "candidates": { "a": <as read>, "b": <b as read, with brandOverrides.colors.light.primary and .dark.primary changed>, "c": <as read> } }`.

## Vague requests

For taste words, pull one lever, show it, and offer one alternative if the user hesitates. Do not change several levers at once.

| The user says | First lever |
|---|---|
| warmer, friendlier | `brand.colors` toward orange or red hues, light and dark together |
| calmer, more premium | `brand.density: "airy"`, then quieter colours; fonts only if asked |
| bolder, louder | stronger `primary`, then `brand.radius`; headline text through `copyDelta` |
| more modern, softer | `brand.radius: "lg"` or `"full"` |
| shorter, less text | the section's `props`, one section at a time |
| darker, lighter | ask first: the whole site (`brand.mode`) or one colour? |

`primary-foreground` follows `primary` by itself. Check `ink` against `surface` when you change either: keep dark text on light surfaces and light text on dark ones.

## Add a page or a section

`{ "addPages": [ { "id": "privacy", "route": "/privacy", "title": "Privacy", "legal": true } ] }` adds an empty page; fill it with `addSections` (`pageId`). A connected form needs a `legal: true` page at `/privacy`; Sitebrew does not write the policy text.

`{ "addSections": [ { "section": { "id": "story", "componentId": "content/about", "props": { "title": "...", "body": "..." } }, "pageId": "home", "afterSectionId": "menu" } ] }`. `id` must be new, `props` and `componentId` are required (`componentId` picks the layout: `features/cards-grid` with `items`, `pricing/tier-matrix` with `plans`, `faq/split-accordion` with `faqs`, `stats/metric-strip` with `metrics`, `social-proof/editorial-quote` with `testimonials`, a name with `contact` for contact, any other name for plain text; props that show: `title`, `eyebrow`, `lead`, `body`, `ctaLabel` with `ctaHref`, and the list fields; other prop names are saved but never shown), `pageId` defaults to the first page and `afterSectionId` to the end. It adds the section to that page only. To show facts in it, add `"factRefs": ["hours"]` inside `section` (keys of `verifiedFacts`).

## Checking colours

Studio's theme button switches light and dark, but it saves a new revision that sets the site's default mode. After checking, set it back to the mode the file showed in `brand.mode`. The button's revision makes the number you hold stale: re-read `revision` from the file before the next call.

## Pins in the same revision

A `locked` pin guards its section: changing it fails with `PIN_CONFLICT` unless the pin's ID is in `ackPinIds` of the same L1 call (`"ackPinIds": ["<pinId>"]` next to the patch keys). Show the pin to the user and get a yes first, because this also marks it done. That call needs no later `sitebrew_pins_ack`. Photo imports and custom code cannot carry `ackPinIds`; see `undo-and-errors.md`.
- A design revise answers with new pictures in `data.screenshots.files` for the candidates it changed. Open them once to be sure nothing broke; do not start another round unless something is broken. If a built-in piece (`hours-week`, `tabs`, `order-total`) reports `DESIGN_PIECE_INVALID`, fix its markup or section or remove it: it blocks publishing.
