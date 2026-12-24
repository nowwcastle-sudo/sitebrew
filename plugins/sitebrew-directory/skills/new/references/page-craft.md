# Building each page

Read `agent-design.md` first: it is the exact interface, the markup and CSS rules, the font list and every blocker. This file is the craft around it.

## Order of work

1. Decide the route set once (`contentCore.pages`). One page is enough unless the owner has content for more. Every route needs a page in each concept.
2. Put owner facts in `verifiedFacts` (the brief fields do this) and any section copy you want to bind in `contentCore.sections`. Write `{{facts.hours}}`, `{{sections.<id>.props.<name>}}`, `{{brand.name}}` in the HTML instead of typing the value, so a later fact edit reaches all three concepts.
3. Write `fonts`, `css`, `pages` for `a`, `b`, `c` in one `sitebrew_compose_candidates` call. Compose runs once per folder, so send designs with it.
4. Read `data.qaReport.blockingReasons` and `blockers`. Fix with one `sitebrew_revise` L1 call that carries `design` patches for the candidates that need it. Repeat at most three times, then tell the owner what is left and why.

## First screen

At 375 and 1440 px the first screen shows the page's one `h1` and the main action the owner named. The h1 answers the moment's question in the owner's words. Contact links bind a fact: `href="tel:{{facts.phone}}"`.

## Type and space

Body text 1rem or more. Line length about 60 to 75 characters. A visible scale between heading levels. Touch targets at least 24 px high, preferably 44. Korean text uses a Korean family; Sitebrew already sets `word-break: keep-all`.

## Colour

Text against its real background at 4.5:1, large text 3:1. Pick the pair by measuring, not by feel. A decoration that fails contrast gets `aria-hidden="true"`.

## Without photos

An empty photo slot is never drawn and `<img>` needs a filled asset. Use inline SVG with a `role="img"` and an `aria-label` when it carries meaning. Draw from the business's own things. Do not caption an illustration as if it were a photo.

## Words

Short sentences, owner's wording. Anything with a figure (time, price, count, year) or a promise (payment, refund, delivery, pickup, free, parking, awards) must come from the owner's facts, or the audit blocks it (`DESIGN_FIGURE_NOT_IN_BRIEF`, `DESIGN_PROMISE_NOT_IN_BRIEF`). Plain description of the business is fine. No editor wording, no filler (`STUDIO_HINT_LEAK`, `PLACEHOLDER_TEXT`, `SLOP_PHRASES`).

## Forms

`<form data-sb-form="contact">` with labelled fields and a button. If `inputReport.forms.status` is `not-connected`, the form opens the visitor's mail app: tell the owner so, and never write "we will reply in a day".

## Before you send

For each candidate: one `h1` per page, `lang` handled by Sitebrew, every field labelled, every `img` with alt, no `style` attribute, no script, fonts named in `design.fonts` and in the allowed list.
