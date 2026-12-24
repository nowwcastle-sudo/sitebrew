# Agent-designed pages · 에이전트가 설계하는 페이지

You design each candidate page yourself. Sitebrew keeps the facts true, checks the result, and publishes. A candidate with a `design` is drawn from your HTML and CSS instead of a recipe.
후보마다 에이전트가 HTML과 CSS로 페이지를 직접 설계한다. Sitebrew는 사실을 지키고, 결과를 검사하고, 공개 단계를 맡는다.

This guide is the interface. How to come up with three different concepts is in the `new` skill. Nothing here is an example to copy.

## Look first (dry run)

Send the same `brief` to `sitebrew_compose_candidates` with `dryRun: true` (in a CLI input file: `{ "dryRun": true, "brief": { … }, "contentCore": {} }`). Nothing is saved. The answer's `data.bindable` lists what a page can bind to: `facts`, `brand`, `locale`, `sections` (every section id with its props, for example `menu.props.items.0.title`), `pages`, and `assets`. Write the design against these names. `bindable.pieces` says whether a safe piece such as `open-now` can be used for this owner and, if not, why. Put designs in `contentCore.candidates` of the same dry run and `data.designBlockers` returns the static problems of each (markup, CSS, bindings, claims, fonts, images) before anything is saved. Browser measurements need a real compose.

## Hand over (compose)

`sitebrew_compose_candidates` as usual, with a `design` on each candidate inside `contentCore.candidates`:

```
contentCore.candidates.a.design = {
  concept: "one sentence: what this design is about",
  fonts:   ["Family from the list below", "..."],
  css:     "scoped stylesheet text",
  pages:   { "/": "<main>…</main>", "/menu": "<main>…</main>" }   // one entry for every page in contentCore.pages
}
```

`concept`, `fonts`, `css` and `pages` go inside a `design` object; the same fields at the top of the candidate are refused (`INVALID_INPUT`). Send `a`, `b` and `c`. Compose runs once per project folder; if it answers with blockers the drafts are still saved, so fix them with a revise (the answer has `ok: false` only when the draft cannot even be previewed; the revision to use next is `data.revision`). Candidates that are copies in new colours are refused (`DESIGN_CLONED`). `pages` must hold every route the site has (`DESIGN_PAGE_MISSING`).

## Facts come from one record

Write text as `{{path}}` and Sitebrew fills it from the project:

- `{{facts.<key>}}` — owner facts (`verifiedFacts`): `hours`, `phone`, `address`, …
- `{{sections.<id>.props.<name>}}` — section copy you gave in `contentCore.sections`
- `{{brand.name}}`, `{{locale}}`

Lists are reached by index: `{{sections.menu.props.items.0.title}}`, `{{sections.faq.props.faqs.1.answer}}`. Section props use the names `dryRun` shows (an owner's `q`/`a` becomes `question`/`answer`, a menu `price` becomes `meta`). A path that is empty is `DESIGN_BINDING_MISSING`. A later fact edit (`sitebrew_revise` `verifiedFacts`) reaches every candidate with no page edit.

Literal text you type is audited. A figure (a time such as 7시 or 07:30, a number with a unit such as 5,000원 · 20% · 3명 · 30분, or any number of three digits or more) or a risky promise (payment, refund, delivery, pickup, free, award, parking …) that the owner never gave is `DESIGN_FIGURE_NOT_IN_BRIEF` or `DESIGN_PROMISE_NOT_IN_BRIEF`. Figures must match number and unit; 18:00 may be written 6시. To clear one: ask the owner, add the answer to `verifiedFacts`, or remove the sentence. Plain description of the business is not flagged.

## HTML

Static, semantic markup only. No script, no `style` attribute, no `on…` handlers, no iframe, video, audio, object, canvas, no external resources.

- Tags: `div span section article header footer main nav aside h1–h6 p a ul ol li dl dt dd figure figcaption blockquote cite q strong em b i small mark s time address br hr table caption thead tbody tfoot tr th td details summary button label input textarea select option fieldset legend output img`.
- SVG for illustration: `svg g path circle ellipse rect line polygon polyline defs linearGradient radialGradient stop clipPath text tspan`. Colours are `none`, `currentColor`, `#hex`, `rgb()`, `hsl()`, `var(--x)` or `url(#id)`.
- Exactly one `h1` per page. Give an `svg` that carries meaning a `role="img"` and an `aria-label`; hide decoration with `aria-hidden="true"`.
- Links: `#anchor`, `/route`, `mailto:`, `tel:`, `https://`. Bind contact links: `href="tel:{{facts.phone}}"` (spaces and dashes in the number are removed for you). Anything else is `DESIGN_LINK_UNSAFE`.
- Attribute values: `aria-*` and `data-*` take any plain text, Korean included. Numbers are `0.5`, `.5`, `12`, `50%`. A rejected attribute is reported with the pattern it expected.
- Bound text is inserted as it is. Do not write a Korean particle right after a binding (`{{brand.name}}은`): it will be wrong for half the names. Put the name in its own element or reword.
- Images: `<img src="/media/<path>" alt="…">` only for an asset that exists and is filled. An empty photo slot is never drawn. Unknown source: `DESIGN_IMAGE_UNKNOWN`.
- Contact form: `<form data-sb-form="contact">` with labelled fields and a submit button. Sitebrew owns the script: it posts to the form service when one is connected, otherwise it opens the visitor's mail app and says so. Do not promise "we will reply in a day".
- Safe pieces you may place (Sitebrew writes and drives them): `<p data-sb-piece="open-now"></p>` shows open or closed from `facts.hours` when they read as a weekly schedule (`평일 09:00 – 18:00, 토요일 09:00 – 13:00, 일요일 휴무`, `Tue – Sat 10:00 – 18:00`). With breaks, lunch, a range past midnight or words it cannot read, it hides itself; `dryRun` tells you in advance (`bindable.pieces`). Place it only when it is available.
- Rejected markup is dropped and reported as `DESIGN_TAG_BLOCKED`, `DESIGN_ATTR_BLOCKED` or `DESIGN_ATTR_REJECTED`.

## CSS

Written as if for a normal page. Sitebrew scopes every rule to the candidate, and `html`, `body`, `:root` mean the page root.

- Allowed: normal properties, custom properties, `@media`, `@keyframes`. Not allowed: `@import`, `@font-face`, `url()` except `url(#id)`, `expression`, `behavior`, backslashes, selectors with `sb-` or `data-sb`.
- Fonts: only families in the list below, each named in `design.fonts`. An unlisted family falls back to a system font, so it is `DESIGN_FONT_UNKNOWN` or `DESIGN_FONT_NOT_LISTED`.
- Sitebrew adds a floor under every page: visible focus ring, no motion when the visitor turns it off, no sideways scroll, images never wider than the screen, `word-break: keep-all` for Korean. Do not remove them.
- Rejected CSS is reported as `DESIGN_SELECTOR_REJECTED`, `DESIGN_DECLARATION_REJECTED`, `DESIGN_AT_RULE_REJECTED`, `DESIGN_CSS_TOO_LARGE`, `DESIGN_CSS_INCOMPLETE`.

### Font families

Korean: BM Euljiro, Bagel Fat One, Black Han Sans, Diphylleia, Do Hyeon, Dongle, Galmuri11, Gasoek One, Gothic A1, Gowun Batang, Hahmlet, IBM Plex Sans KR, MaruBuri, Moirai One, Nanum Brush Script, Nanum Gothic, Nanum Gothic Coding, Nanum Myeongjo, NanumSquareRound, NaturalSans, Noto Sans KR, Noto Serif KR, Orbit, Pretendard, Pretendard GOV, Pretendard Variable, PyeojinGothic, SUIT, SUIT Variable, SeochoBatang, Song Myung, yangjin

Latin only: Alegreya, Antonio, Archivo, Azeret Mono, Besley, Big Shoulders, Bodoni Moda, Boogaloo, Bricolage Grotesque, Cherry Bomb One, Dela Gothic One, Fragment Mono, Grandstander, IBM Plex Mono, IBM Plex Sans, Jost, Libre Caslon Display, Libre Caslon Text, Londrina Solid, Martian Mono, Newsreader, Sacramento, Shrikhand, Sirin Stencil, Sora, Spectral, Tektur, Tenor Sans, Titan One, Unbounded, Young Serif

A Korean site needs a Korean family for its text. A Latin-only family draws Korean in the system fallback.

## What the checks return

Compose and a design revise answer with `data.qaReport` (`status`, `blockingReasons[]`, `hardGates`) and `blockers[]`. Chrome measures the real page at 1440, 768 and 375 px, so contrast and size are what a visitor sees. Nothing is fixed for you: read the reason, change the design, send it again.

| Code | Meaning | Fix |
|---|---|---|
| `LOW_CONTRAST` (`samples` name the text and ratio) | Text under 4.5:1 (3:1 for large text) against its real background | Change the colour pair. Hide decorative figures with `aria-hidden="true"` |
| `BODY_TEXT_SMALL` | Median body paragraph under 16px | Set the paragraph size to 1rem or more |
| `HORIZONTAL_OVERFLOW` | Text or a control reaches past the screen edge | Fix widths, wrap text, use `max-width: 100%` |
| `TAP_TARGET_TOO_SMALL` | A button or lone link smaller than 24 px | Add padding or `min-height` |
| `CONTROL_COVERED` (`samples` name the control and what sits on it) | Something else (often a decorative SVG) lies over a button or link, so it cannot be pressed | Move or shrink the overlay, or give it `pointer-events: none` |
| `H1_BELOW_FOLD`, `CTA_BELOW_FOLD`, `H1_TOO_MANY_LINES` | First screen loses the title or the main action | Shorten the hero or move the action up |
| `H1_COUNT`, `IMAGE_ALT`, `FORM_LABEL`, `HTML_LANG` | Page structure and labels | Exactly one `h1`; alt on every image; every field has a label or `aria-label` |
| `DESIGN_CLONED` | Two candidates share fonts and most of their CSS, or the same markup shape | Make a different design, not a recolour |
| `DESIGN_*_NOT_IN_BRIEF` | A figure or promise the owner never gave | See "Facts come from one record" |
| `STUDIO_HINT_LEAK`, `PLACEHOLDER_TEXT`, `SLOP_PHRASES` | Editor text or filler on the page | Remove it |

**The owner must read what you added.** `DESIGN_ADDED_TEXT_UNREVIEWED { route, sentences[] }` lists sentences you wrote that share little with anything the owner said. Description is fine. A policy, procedure, promise or price pairing in ordinary words ("call first", "send us a photo and we do the rest", "pick yours and see the cost") is not. For each sentence: find it in the owner's words, remove it, or keep it. Show the owner the sentences that remain, in chat, before they choose a candidate. When the owner accepts, send `payload: { design: { a: { acknowledgeAddedText: true } } }` (revise); that stores the sentences standing now as accepted. A sentence you add or change later asks again. A design cannot arrive pre-accepted. Studio shows the same list under the candidate.

`DESIGN_FACT_NOT_SHOWN { fact }`: the owner gave a phone, email, address or hours and no page of this candidate shows it. Show each at least once (text or a `tel:`/`mailto:` link; `open-now` counts for hours).

Warnings: `truthByCandidate.<id>.warnings` may hold `DESIGN_REPEATED_TEXT { route, texts[] }` (the same paragraph twice on one page).

`DESIGN_` blockers and `TRUTH_PLACEHOLDER_TEXT` stop publishing, not preview. `TRUTH_PLACEHOLDER_TEXT` lists `found: [{ path, text }]`: a value like `example.com`, `TBD` or `010-0000-0000` in the owner's facts or your copy. If it is the owner's own sample value, tell the owner to replace it; do not remove the fact or invent a real one.

## Revise

`sitebrew_revise` with `mode: "L1"` and `expectedRevision` set to the current revision (`data.revision` of the last answer; after compose it is 1):

- Edit one page: `payload: { design: { a: { pages: { "/menu": "<main>…</main>" } } } }`. Pages merge by route; `css`, `fonts`, `concept` replace when sent.
- Change a fact: `payload: { verifiedFacts: { … } }` (full replacement object, as for recipe sites).
- Choose the candidate: `payload: { selectedCandidate: "a" }`, then `sitebrew_compile`.
- A design patch needs a candidate that already has a design (`INVALID_INPUT` otherwise). Send designs with the first compose.

## Compile

`sitebrew_compile` (CLI `deliver`; needs `expectedRevision` and `outputMode: "static"`) writes the same Next.js project. The page carries only your scoped CSS, the font links and Sitebrew's one script. Photo files used by `<img>` are copied. Studio editing text never appears in compiled output. It writes into the project folder, builds the selected candidate only (`selectedCandidate`, default `a`), and does not run `npm install` or `next build`. It answers `data.outputDir` and `data.builtCandidate`, and `ok` even when publish blockers remain; read `blockers` and `nextAction`.
