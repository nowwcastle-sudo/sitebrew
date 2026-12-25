# Building each page

Read `agent-design.md` first: it is the exact interface, the markup and CSS rules, the font list and every blocker. This file is the craft around it.

## Order of work

1. Decide the route set once, from the facts (see "Pages"). Every concept has the same routes: `index.html` is `/`, `menu.html` is `/menu`, `visit/index.html` is `/visit`. Link between pages with plain paths (`/menu`).
2. Put the owner's facts in `brief` (`brief-fields.md`) and type them as plain text in the pages: phone, hours, address, email and name are bound for you, so a later fact edit reaches all three concepts. For one row per weekday use the `hours-week` piece; keep `facts.hours` one string with days joined by ` / ` (`평일 8시–19시 / 토요일 9시–17시 / 일요일 휴무`).
3. Before concept a, make the dry run once with no `designFolder`. If `data.bindable.openingIdeas` or `data.bindable.craftKit` are in the answer, use them: give each concept a different opening idea and a different `sectionOrders` entry (bend them to this business, keep every sentence to the owner's facts), and use the kit's `--step-N` / `--space-N` variables and `data-sb-craft` devices where they help. Write one concept at a time into `design/a`, `design/b`, `design/c` (`agent-design.md`, "Write ordinary files"): the HTML pages, one `style.css`, drawings as `.svg`. After each concept call `sitebrew_compose_candidates` with `dryRun: true` and `designFolder: "design"`: it checks the folders that exist and lists what it could not take in. Fix the files before starting the next concept. Then make the real call once; compose runs once per folder.
4. Read `data.qaReport.blockingReasons` and `blockers`. They hold real defects only; sentences waiting for the owner are in `data.awaitingOwner` and `qaReport.awaitingOwner` (the same list, each entry with its `candidateId`; `nextAction: confirm_with_owner`), and a draft with proposals waiting is finished. Fix the defects in the files and call `sitebrew_revise` with `payload: { designFolder: "design" }`. Repeat at most three times, then tell the owner what is left and why.

## First screen

At 375 and 1440 px the first screen shows the page's one `h1` and the main action the owner named. The h1 answers the moment's question in the owner's words. Contact links bind a fact: `href="tel:{{facts.phone}}"`.

Every page: the `h1` is inside the first screen at 375 x 812 and 1440 x 900. The home page also has one real action in that first screen (a link or button in `main`, a form button, or a `tel:` or `mailto:` link). A subpage may open with reading, but keep its title high. Measure each route, not just `/`. If a route still fails after three rounds, tell the owner and do not publish it.

## Type and space

Body text 1rem or more. Line length about 60 to 75 characters. A visible scale between heading levels. Touch targets at least 24 px high, preferably 44. Korean text uses a Korean family; Sitebrew already sets `word-break: keep-all`.

## Colour

Text against its real background at 4.5:1, large text 3:1. Pick the pair by measuring, not by feel. A decorative word or number is measured too (`aria-hidden` does not exempt it): keep it at 3:1 against its background, or draw it as an SVG shape.

Keep each concept's main colours as CSS variables on `body` (`--accent`, `--ink`, `--paper`) and read them with `var(--accent)` everywhere. One revise call can then recolour all three concepts (revise skill, L1 patches: a shared colour); a hard-coded hex cannot be reached.

## Phone width

At 375 px pad the page: `padding-inline: 20px` on `main` and the header (`TEXT_AT_EDGE` fires under 6 px). Give text a column of at least about 8 characters: stack rows, wrap labels, never squeeze a paragraph beside a fixed-width block (`TEXT_CRUSHED`). Check these in the 375 screenshot before you send.

## Fill the desktop width

At 1440 px the page uses the screen. Content sits in a frame of about 1100 to 1280 px; text and a visual sit side by side, cards run in rows of three or four, and a band of colour may run edge to edge. A single column of 350 to 420 px centred on a wide screen is the lowest-ranked layout in blind tests. Look at the 1440 screenshot: if more than a third of each side is empty and nothing sits there, redesign the layout. Line length rules still hold for paragraphs, so put the second column next to the text instead of widening it.

Every page carries the business's name (`{{brand.name}}`, linked to `/`), links to the other routes or sections, and a footer with the contact facts that were given.

## Pictures and depth

Without photos the page is carried by drawing, so draw generously, from this business's own things.

- A hero scene in the first screen or a full-width band: a scene, an object or a pattern built from its tools, goods, street or name. At least a third of the first-screen width at 1440 px; it scales down at 375 px without clipping. It differs in subject and composition from the other two concepts.
- Every offered thing (each menu item, service, work, product, plan) gets its own small drawing or composition, drawn from that thing (a salt bread, not a generic loaf; a harbour, not a stock wave). A list of bare text rows is a weak page.
- The first screen is loud, not quiet: a display-size headline (`clamp(2.4rem, 6vw, 5rem)` at least; a short phrase or figure can run to 10vw or more) and a large hero scene, full-bleed or at least half the width, not a small boxed picture beside a small headline. Alternate section backgrounds (paper, a strong colour band, dark) so the page has rhythm.
- Cards fit their content: no tall box holding one short line, no gap under a short card in a grid. Show every item when there are few (up to about six); use `tabs` only for long parallel content such as a menu in categories, never to hide a short list.
- Sections differ in composition: a band, a split, a grid, a timeline, a price board. The same card row repeated reads as a template.
- Icons sit beside their text at the same size as the text block. No small icon table beside a big picture, and no description squeezed into a narrow strip: a description gets a column of about 45 characters or more, at 375 and at 1440 px.
- The home page carries the whole story in brief. Look at it as a visitor with one question: does it show what they can get, what it costs when the owner gave prices, how to do the one thing they came for, and where and when? If a part of that is on another page only, bring a short version home.

Build what the visitor does, completely, where they start. If the owner takes orders, show the items with quantity buttons and a total (`order-total` inside the contact form adds the picks to the message) with the fields an order needs (name, phone, pickup date and time). For bookings: a form with date, time and the choice of service. For inquiries: the form with a short choice list. A business with a price list shows every price on the home page. Say honestly what pressing send does (`inputReport.forms.status`). Rules for roles, labels and what must not be drawn are in "Without photos" and "What reviewers mark down". A drawing shows the business; it never shows a fact the owner did not give.

## Trades where trust decides

Tax, law, clinics and money: a worried visitor needs three things on the home page or one click away. (1) What the business will not do, in the owner's words ("We do not promise refunds or specific savings" when they said so; a limit the owner gave is theirs to state, plainly, as trust content, never hidden). (2) A caution beside the form about sensitive data (no Social Security, card or health details in the form; call instead). (3) How first contact works: what happens after the call or the form, and what to have ready (for tax, the IRS letter or notice). What the owner said is fact. What they did not (reply time, what to bring, who answers, the caution itself) is a proposal: draft it and let the owner settle it. (4) The headline says what the business does and for whom, in plain words, using a service the owner listed ("Wills, trusts and probate for families in Austin"); never a fee sentence, a slogan or "Call or visit". (5) Do not hand over a bare document: the concept's world (see `concepts.md`) is drawn or written large on the first screen from the owner's own work, and it continues into the form and the inner pages; a stock symbol (a ship, scales, a graph, a leaf) says nothing about the work. The first phone screen holds the headline, the way to reach them, today's hours and the place. Calm and exact still beats clever here, and the concept shapes how it is said, not what is said; the form, phone, hours and address appear once each, not twice.

## Pages

Count what the owner gave and give each real group its own route: events or news, services or menu with prices, how to find us with hours, about, special orders or FAQ. A shop with events, hours and orders is home plus two to four routes. One page is right only when the brief holds little. The home page holds every offer, the main visitor task and the facts a visitor needs; other routes go deeper (the full menu, the map, the story). A short version of a block on the home with a link to the full one is right. Every concept gets the same routes; each designs them differently.

Explicit routes: `contentCore.pages` replaces the brief's `services` list, and then every id in `sectionIds` needs a full entry in `contentCore.sections`: `"sections": { "services": { "id": "services", "kind": "block", "componentId": "features/cards-grid", "props": {…}, "assetIds": [], "factRefs": [] } }`. `sections` is an object keyed by id, not an array; `pages` is the array. A contact section uses `"componentId": "contact/split-form"` and lists the facts it shows in `factRefs`. The dry run accepts partial entries, the real compose throws `INVALID_SITE_IR`, so send the full shape in the dry run too. Suggested page titles in `suggestedPages` come in Korean or English whatever the site language: write your own titles in the owner's language.

## Fuller copy and the owner's yes

Write fuller copy than the owner did: warm, specific sentences that describe what they gave. A thin page is marked down; an empty one is worse. Keep two lists as you write.

- Facts: stated by the owner. Type them as plain text; they are bound.
- Proposals: every sentence that states a promise, procedure, number, policy, credential or fact the owner did not give. Plain description (taste, mood, how it looks) is a proposal of low risk and the owner accepts those together ("we order it in a week", "no need to book", a founding year). Put each in its own element so removing it leaves no hole.

Waiting proposals are not blockers and the draft is not unfinished because of them. Never delete a proposal to get a clean report; only the owner removes one. Before the owner picks a candidate, show them the full list once (important first, the plain ones as one group), in their language, with each sentence and its page. The owner settles each one: accept, edit or remove. In Studio they press the buttons; in chat you relay their decision as `review` in a design patch, with their own words as `ownerQuote` (`agent-design.md`, "Draft richly"). Never accept for them, never invent the quote, never treat silence as yes. If they confirm nothing, `remove-all` quoting the owner who said so, then check the page still holds together.

Write the warm and explanatory parts even when the owner did not say them. Each is plain description or a proposal the owner settles in one step, and a page without them reads thin and loses to a plain page: a first-time line ("nothing is sent until you press send"), the steps of how it works from the facts you have, one line under each service, three to five questions a visitor would ask with answers that follow from the facts, what pressing send does, what not to put in the form, and the phone, hours and place on the home page itself. Never add a number, price, credential, promise, deadline or guarantee. A line about how the owner works ("we look at it up close", "the younger ones learn alongside the older ones") is a claim the owner must confirm: write it as what the visitor gets, from a fact, or leave it out; do not invent a working method. Show the two or three most asked answers of an FAQ open (`<details open>`) and fold the rest, so the page reads full and not as a list of questions. Never write how the site is built ("no server", "static page") on the page; say what happens when the visitor presses send.

## Designing as a plain website

Optional. If you design better as ordinary HTML, give `adopt: { concept, pages: { route: "<!doctype html>…" } }` instead of `design`, for every candidate and every route (`agent-design.md`, "Another way in"). Sitebrew imports it and lists what it could not take in `data.adoptionReport.<id>.notTakenIn`: read that list, rebuild each item CSS-only, and tell the owner when something was dropped. Adopted pages carry more text, so expect more proposals. `design` stays the default; use `adopt` only when the dialect holds the design back.

## Without photos

An empty photo slot is never drawn and `<img>` needs a filled asset. Use inline SVG with `role="img"` and an `aria-label` when it means something, `aria-hidden="true"` when it decorates. Draw from the business's own things. Do not caption an illustration as if it were a photo. SVG may use `pattern`, `mask`, `symbol`, `use` and filters (blur, grain, shadow). Three or four digit numbers drawn inside an `aria-hidden` drawing (a scale, seat numbers) are decoration; prices, times and years stay audited. A label that only names the drawing is not a proposal.

## Words

Write like someone who knows and likes this business. A line or two for each item about its taste, look, materials, mood or how it is used, and for how a page works, is welcome and low risk: it adds the depth a thin page lacks. Only promises, figures, credentials, policies and procedures must come from the owner. Anything with a figure (time, price, count, year) or a promise (payment, refund, delivery, pickup, free, parking, awards) must come from the owner's facts, or the audit blocks it (`DESIGN_FIGURE_NOT_IN_BRIEF`, `DESIGN_PROMISE_NOT_IN_BRIEF`). Turnaround ("done today", "when it is ready") is a promise: use it only if the owner said it, otherwise "call to ask". A sentence that states a procedure, policy or promise the owner did not give, even in ordinary words ("call first", "walk-ins welcome"), is a proposal, never a fact: the audit cannot see all of them, you must (see "Fuller copy"). A sample value in the brief (`example.com`, `000` numbers) is the owner's to replace: say so, never invent a real one. Bound text followed by a Korean particle (`{{brand.name}}은`) reads wrong when the ending changes: reword around it. Plain description of the business is fine. No editor wording, no filler (`STUDIO_HINT_LEAK`, `PLACEHOLDER_TEXT`, `SLOP_PHRASES`).

## Forms

`<form data-sb-form="contact">` with labelled fields and a button. If `inputReport.forms.status` is `not-connected` or `mail-app`, the form opens the visitor's mail app: tell the owner so, and never write "we will reply in a day".

## Other languages and small snags

- The legal warnings and the privacy-page publish block cite Korean law whatever the site language. For a German or English site, tell the owner it needs its own legal review (Impressum, Datenschutz) and do not claim a German page is compliant.
- The `open-now` piece reads Korean hour strings only. For other languages type the hours as the owner gave them.
- Built-in pieces, set by an attribute (`agent-design.md`, pieces): `hours-week` (`ul`/`ol`, one row per weekday, today marked `data-today`), `tabs` (a `div` holding 2 to 6 boxes that each start with an `h2`-`h4`), `menu` (a `nav` of three or more links that folds behind one Menu button on a phone, so a phone header never piles its links into rows), `checklist` (a `ul`/`ol` of 2 to 30 items: a tickable, printable list, such as what to bring), `order-total` (a `div` with `data-sb-from=<section id>`, for a section with priced `items` or `plans`). Check `dryRun` `bindable.pieces` first: it says which can work for this project. A piece placed where it cannot work is `DESIGN_PIECE_INVALID` and blocks publishing: fix the markup or remove it.
- A link inside running text under 44 px high raises `TAP_TARGET_TOO_SMALL`: give it `display:inline-flex; min-height:44px`.
- An inline SVG whose `aria-label` holds words counts as added text. Use `aria-hidden="true"` for decoration.
- Every family in `fonts` and in the CSS fallback stack must be on the font list in `agent-design.md` (`DESIGN_FONT_UNKNOWN` for "Impact").
- A `.example` address or a 000 phone number is a sample value: the owner replaces it before publishing.

## What reviewers mark down

Blind judges repeat these. Each one is yours to prevent; no gate sees most of them.

- A graphic that implies a fact. A growth chart on a clinic page, a rising arrow on a repair shop, a star row, a map pin on a business with no address: all say something the owner never did. Draw the owner's own things, or draw nothing.
- Generic clip-art: a gear, a handshake, a lightbulb, a stock leaf. If the picture would fit any business, cut it or replace it with something only this business has.
- The same block twice. One bio, one price list, one list of services per page; a later section links to it, it does not copy it.
- A contact fact the owner gave and the page never shows. Phone, email, address and hours each appear on the page, in the first screen or a plain contact block, bound to the fact.
- An empty box. A map panel (a grid of grey tiles or a drawn pin is not a map: link the address), a photo frame or a card with nothing in it, a block of blank space under a short card. Draw something in it, size it to its content, or leave it out.
- Text that describes the page itself ("the left side shows the contact details", "we laid this out like a field notebook"). It is wrong on a phone and says nothing about the business.
- A first screen that asks for a form before saying who the business is and what it does. Name the business and what it offers first; the form comes after.
- Small or grey body text. Body copy at 1rem or more, dark enough to read in daylight; keep grey for captions only.
- A slogan that promises a mechanism the page lacks: "pick your bike", "get a quote in a minute", "choose your plan". If there is no selector, calculator or process behind it, do not say it. Never put a price next to a job the owner did not price together.

## Before you send

Look at your own draft once. After the first compose, open `data.screenshots.files` (Read shows images: desktop 1280x900, phone 375x1000 slices) for all three candidates. For each candidate write down the two or three weakest things on desktop and on phone, fix them in one design revise per candidate, look at the new pictures once, then stop. Before you fix anything, put the three candidates side by side and score each 0 to 3 on five questions: (1) in five seconds, what is this and for whom; (2) does the first phone screen hold the headline, the way to reach them and the hours or place; (3) is there one thing here no other business of this kind would have; (4) is density, colour and drawing in balance, with no bare document; (5) is anything broken or empty. Rebuild the lowest-scoring candidate on its lowest question first, then the next weakest. Keep every fact binding and everything the owner said; improve the look, not the claims. `status: skipped` means no browser: rely on the checks. The gates do not see crowding, a title pushed under a card, or a decorative rule or shape (a `::before` line, a margin stripe) that crosses text on the phone because its desktop padding is gone; you do.

For each candidate: one `h1` per page, `lang` handled by Sitebrew, every field labelled, every `img` with alt, no `style` attribute, no script, fonts named in `design.fonts` and in the allowed list.

## Practical notes

- `projectDir` is a plain folder name such as `./shop`; `../x` gives `UNSAFE_PATH`. CLI `new` exits 1 whenever `ok` is false, even when the drafts are saved.
- The pages live in `.sitebrew/snapshots`; open them through Studio or compile, not as files.
- A service area ("Leeds, Harrogate and Wetherby") has no brief field and is not an `address`: write it in the page as the owner said it.
- A sample value in the brief (`example.com`, any `….example` address such as `hello@bakery.example`, `TBD`, a `000` phone) blocks publishing, not preview. Keep it in `verifiedFacts` exactly as given, tell the owner it is a stand-in to replace before publishing (one `verifiedFacts` revise reaches every candidate), and never invent a real value or delete the fact to clear the blocker.
- If Studio cannot open, describe each concept in words and say how to open it later.
