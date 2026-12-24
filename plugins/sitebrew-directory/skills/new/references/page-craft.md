# Building each page

Read `agent-design.md` first: it is the exact interface, the markup and CSS rules, the font list and every blocker. This file is the craft around it.

## Order of work

1. Decide the route set once. One page (`/`) is enough unless the owner has content for more. Extra routes come from the brief's `pages` and `sections` or from L1 `addPages` and `addSections`; each concept then needs an HTML page for every route (`DESIGN_PAGE_MISSING`).
2. Put owner facts in `verifiedFacts` (the brief fields do this) and any section copy you want to bind in `contentCore.sections`. Write `{{facts.phone}}`, `{{facts.address}}`, `{{facts.email}}`, `{{facts.hours}}`, `{{sections.<id>.props.<name>}}`, `{{brand.name}}` in the HTML instead of typing the value, so a later fact edit reaches all three concepts. `facts.hours` is one string, days joined by ` / ` (`평일 8시–19시 / 토요일 9시–17시 / 일요일 휴무`). For one row per day, type the days and times exactly as the owner gave them; the audit accepts a figure that matches the brief. Say a closed day in the owner's word.
3. Write `fonts`, `css`, `pages` for `a`, `b`, `c`. Start with `dryRun: true` in `sitebrew_compose_candidates`: it lists what a page can bind (`bindable`) and checks the designs (`designBlockers`) without saving. Then send the real call once; compose runs once per folder.
4. Read `data.qaReport.blockingReasons` and `blockers`. Fix with one `sitebrew_revise` L1 call that carries `design` patches for the candidates that need it. Repeat at most three times, then tell the owner what is left and why.

## First screen

At 375 and 1440 px the first screen shows the page's one `h1` and the main action the owner named. The h1 answers the moment's question in the owner's words. Contact links bind a fact: `href="tel:{{facts.phone}}"`.

## Type and space

Body text 1rem or more. Line length about 60 to 75 characters. A visible scale between heading levels. Touch targets at least 24 px high, preferably 44. Korean text uses a Korean family; Sitebrew already sets `word-break: keep-all`.

## Colour

Text against its real background at 4.5:1, large text 3:1. Pick the pair by measuring, not by feel. A decoration that fails contrast gets `aria-hidden="true"`.

## Without photos

An empty photo slot is never drawn and `<img>` needs a filled asset. Use inline SVG with `role="img"` and an `aria-label` when it means something, `aria-hidden="true"` when it decorates. Draw from the business's own things. Do not caption an illustration as if it were a photo.

## Words

Short sentences, owner's wording. Anything with a figure (time, price, count, year) or a promise (payment, refund, delivery, pickup, free, parking, awards) must come from the owner's facts, or the audit blocks it (`DESIGN_FIGURE_NOT_IN_BRIEF`, `DESIGN_PROMISE_NOT_IN_BRIEF`). Turnaround ("done today", "when it is ready") is a promise: use it only if the owner said it, otherwise "call to ask". No sentence may state a procedure, policy or promise the owner did not give, even in ordinary words ("call first", "walk-ins welcome"); the audit cannot see those, you must. A sample value in the brief (`example.com`, `000` numbers) is the owner's to replace: say so, never invent a real one. Bound text followed by a Korean particle (`{{brand.name}}은`) reads wrong when the ending changes: reword around it. Plain description of the business is fine. No editor wording, no filler (`STUDIO_HINT_LEAK`, `PLACEHOLDER_TEXT`, `SLOP_PHRASES`).

## Forms

`<form data-sb-form="contact">` with labelled fields and a button. If `inputReport.forms.status` is `not-connected`, the form opens the visitor's mail app: tell the owner so, and never write "we will reply in a day".

## What reviewers mark down

Blind judges repeat these. Each one is yours to prevent; no gate sees most of them.

- A graphic that implies a fact. A growth chart on a clinic page, a rising arrow on a repair shop, a star row, a map pin on a business with no address: all say something the owner never did. Draw the owner's own things, or draw nothing.
- Generic clip-art: a gear, a handshake, a lightbulb, a stock leaf. If the picture would fit any business, cut it or replace it with something only this business has.
- The same block twice. One bio, one price list, one list of services per page; a later section links to it, it does not copy it.
- A contact fact the owner gave and the page never shows. Phone, email, address and hours each appear on the page, in the first screen or a plain contact block, bound to the fact.
- Small or grey body text. Body copy at 1rem or more, dark enough to read in daylight; keep grey for captions only.
- A slogan that promises a mechanism the page lacks: "pick your bike", "get a quote in a minute", "choose your plan". If there is no selector, calculator or process behind it, do not say it. Never put a price next to a job the owner did not price together.

## Before you send

Look at a screenshot of every candidate at 375 px: the gates do not see crowding or a title pushed under a card.

For each candidate: one `h1` per page, `lang` handled by Sitebrew, every field labelled, every `img` with alt, no `style` attribute, no script, fonts named in `design.fonts` and in the allowed list.

## Practical notes

- `projectDir` is a plain folder name such as `./shop`; `../x` gives `UNSAFE_PATH`. CLI `new` exits 1 whenever `ok` is false, even when the drafts are saved.
- The pages live in `.sitebrew/snapshots`; open them through Studio or compile, not as files.
- A service area ("Leeds, Harrogate and Wetherby") has no brief field and is not an `address`: write it in the page as the owner said it.
- A sample `example.com` email or `000` phone in the brief blocks publishing. Leave it out, tell the owner it is a stand-in and ask for the real one; add it later with an L1 `verifiedFacts` patch and `design` patches for the links.
- If Studio cannot open, describe each concept in words and say how to open it later.
