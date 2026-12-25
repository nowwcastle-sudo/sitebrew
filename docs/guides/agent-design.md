# Agent-designed pages · 에이전트가 설계하는 페이지

You design each candidate page yourself. Sitebrew keeps the facts true, checks the result, and publishes. A candidate with a `design` is drawn from your HTML and CSS instead of a recipe.
후보마다 에이전트가 HTML과 CSS로 페이지를 직접 설계한다. Sitebrew는 사실을 지키고, 결과를 검사하고, 공개 단계를 맡는다.

This guide is the interface. How to come up with three different concepts is in the `new` skill. Nothing here is an example to copy.

## Look first (dry run)

Send the same `brief` to `sitebrew_compose_candidates` with `dryRun: true` (in a CLI input file: `{ "dryRun": true, "brief": { … }, "contentCore": {} }`). Nothing is saved. The answer's `data.bindable` lists what a page can bind to: `facts`, `brand`, `locale`, `sections` (every section id with its props, for example `menu.props.items.0.title`), `pages`, and `assets`. Write the design against these names. `bindable.pieces` says whether a safe piece such as `open-now` can be used for this owner and, if not, why. Put designs in `contentCore.candidates` of the same dry run and `data.designBlockers` returns the static problems of each (markup, CSS, bindings, claims, fonts, images) before anything is saved. Browser measurements need a real compose.

`bindable.suggestedPages` lists pages this owner's content could carry (for example `/menu`, `/visit`). Use more than one page when the brief supports it: add them to `contentCore.pages` (`{ id, route, title, sectionIds }`) and give every page a design.

## Write ordinary files (the way to hand over)

Write each concept as an ordinary website in the project folder, one concept at a time. No JSON, no escaping:

```
design/a/index.html          the home page: a full HTML document with <head>, <title>, <link> to style.css
design/a/menu.html           /menu          design/a/visit/index.html   /visit
design/a/style.css           the stylesheet the pages link to (or a <style> block)
design/a/loaf.svg            a drawing: <img src="loaf.svg" alt="…"> is inlined as an SVG (alt becomes its label; the img's class, id, width and height go with it, and `img` in your stylesheet also matches the drawing, so `.row img{width:72px}` still sizes it)
design/a/concept.txt         one sentence: what this design is about
design/b/…  design/c/…       the other concepts; every concept has the same routes
```

Type the owner's phone, hours, address, email and business name as plain text: Sitebrew replaces them with bindings (`{{facts.phone}}` …), so a later fact edit reaches every concept. Fonts: a Google Fonts `<link>` or `font-family` names from the font list below. Scripts, external stylesheets, other image files and event handlers are not taken in; each is listed in `data.adoptionReport.<id>.notTakenIn` with what to use instead (the built-in pieces, CSS `details`, `:target`, `:has`). Any form with fields and a button becomes the built-in contact form (class and id kept), including an order form with only a name, a phone and a pickup time; any labelled fields you like (date, time, a select) are sent with the message. Sitebrew's floor keeps fields inside their box (`max-width: 100%`) and gives the order list's numbers room.

Check as you go: `sitebrew_compose_candidates` with `dryRun: true`, `designFolder: "design"`, the same `brief` and `contentCore: {}` reads the concept folders that exist and answers with `data.qaPreview` (the browser-measured blockers a real compose would give, for the concepts that exist: overflow, thin page, contrast, tap targets, text overlap, form notes), `data.designBlockers`, `data.adoptionReport` and `data.designFolder` (`found` pages per concept, `notes`) and `data.screenshots` (the home page of each drawn concept, a few screens; a concept you did not change keeps its earlier pictures, so repeat checks stay fast; look at them before composing). Nothing is saved, so write `a`, check, fix the files, then write `b`. When `a`, `b` and `c` exist, make the same call without `dryRun`. After compose, edit the files and send `sitebrew_revise` with `mode: "L1"`, `payload: { designFolder: "design" }`: every concept that has a folder takes its files as they are now (new pages become pages of the site). Do not send a candidate both ways (files and `contentCore.candidates`).

## Hand over as JSON (alternative)

`sitebrew_compose_candidates` as usual, with a `design` on each candidate inside `contentCore.candidates`:

```
contentCore.candidates.a.design = {
  concept: "one sentence: what this design is about",
  fonts:   ["Family from the list below", "..."],
  css:     "scoped stylesheet text",
  pages:   { "/": "<main>…</main>", "/menu": "<main>…</main>" }   // one entry for every page in contentCore.pages
}
```

`concept`, `fonts`, `css` and `pages` go inside a `design` object; the same fields at the top of the candidate are refused (`INVALID_INPUT`). Send `a`, `b` and `c`. `data.inputReport.forms.status` is `mail-app` when a candidate's own contact form only opens the visitor's mail app (nothing is collected on the site), `connected` when a form service is set, `not-connected` when there is no form. Compose runs once per project folder; if it answers with blockers the drafts are still saved, so fix them with a revise (the answer has `ok: false` only when the draft cannot even be previewed; the revision to use next is `data.revision`). Candidates that are copies in new colours are refused (`DESIGN_CLONED`). `pages` must hold every route the site has (`DESIGN_PAGE_MISSING`).

## Look at your own draft once (the critique pass)

When Chrome is available, compose and every design revise answer with `data.screenshots`: `{ status, dir, files[] }` and one set of pictures per designed candidate under `<project>/.sitebrew/shots/`. Each file is `<candidate>-<page>-<desktop|phone>-<n>.png`: a desktop picture is 1280 x 900 and a phone picture is 375 x 1000, and `-1`, `-2`, … continue down the same page (`scrolledTo` says where). Open them (the Read tool shows images) after the first compose, before you show the owner anything.

Do this once, for the three candidates together:

1. For each candidate write down the weakest two or three things you see on the desktop pictures and on the phone pictures. Look for: a first screen that is mostly empty or has no clear main action; text too small or too pale to read; a band of the page that is dull or empty next to the rest; two sections that look the same; an illustration that does not read as what it should; cramped or oversized spacing; on the phone, text squeezed beside a picture, buttons that are hard to hit, a page that is very long before the point.
2. Fix them in one design revise per candidate (`payload: { design: { a: { css, pages } } }`, all fixes together) and stop. The revise answers with new pictures of the candidates you changed; look at them once to be sure nothing broke, and do not start a second round unless something is broken.
3. Keep every fact binding and everything the owner said. Improve the look, not the claims.

`data.screenshots.status` is `skipped` (with `reason`) when no browser can run; then rely on the checks below.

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
- SVG for illustration: `svg g path circle ellipse rect line polygon polyline defs linearGradient radialGradient stop clipPath text tspan pattern mask symbol use`, and filters: `filter feGaussianBlur feOffset feColorMatrix feTurbulence feDisplacementMap feBlend feFlood feComposite feMerge feMergeNode feDropShadow` (blur, shadow, grain, duotone). Colours are `none`, `currentColor`, `#hex`, `rgb()`, `hsl()`, `var(--x)` or `url(#id)`; `filter="url(#id)"` and `mask="url(#id)"` point at the drawing's own definitions. `use` repeats a shape of the same drawing (`href="#id"` only). A filter cannot load a picture (`feImage` is dropped) and nothing can point at another file.
- Exactly one `h1` per page. Give an `svg` that carries meaning a `role="img"` and an `aria-label`; hide decoration with `aria-hidden="true"`. A label that only names the drawing (`aria-label="Illustration of a potter at her wheel"`) is not a statement about the business and never becomes a proposal. Numbers of three or four digits drawn as text inside an `aria-hidden` drawing (a scale, a gauge, seat or step numbers) are decoration; prices, times, percentages, numbers with a unit and years (`EST. 2012`) are still audited wherever they are drawn.
- Links: `#anchor`, `/route`, `mailto:`, `tel:`, `https://`. Bind contact links: `href="tel:{{facts.phone}}"` (spaces and dashes in the number are removed for you). A map link may carry the address after the `?`: `href="https://www.google.com/maps/search/?api=1&query={{facts.address}}"` (the address is encoded for you). Anything else is `DESIGN_LINK_UNSAFE`.
- Attribute values: `aria-*` and `data-*` take any plain text, Korean included. Numbers are `0.5`, `.5`, `12`, `50%`. A rejected attribute is reported with the pattern it expected.
- Bound text is inserted as it is. Do not write a Korean particle right after a binding (`{{brand.name}}은`): it will be wrong for half the names. Put the name in its own element or reword.
- Images: `<img src="/media/<assetId>" alt="…">` names a picture by the asset id from the brief (or `/media/<path>`), only for an asset that exists and is filled. The id stays right after `media_import` moves the file to `sitebrew-media/<hash>`, so write the page first and import later. An empty photo slot is never drawn. Unknown source: `DESIGN_IMAGE_UNKNOWN`. To use a photo you hold (a licensed or free stock photo, a photo the owner sent): declare the asset in the brief, `assets: { "hero-photo": { id: "hero-photo", kind: "image", slotType: "decorative", source: "empty", alt: "…", sectionIds: [] } }`, then `sitebrew_revise` with `mode: "media_import"`, `payload: { slotId: "hero-photo", filePath: "<project-relative file>", source: "stock-free" | "agent-gen" | "user-file", alt }`. `stock-free` is the honest value for a free-licensed stock photo; show a short caption that it is a stock photo for mood ("Stock photo, for illustration") and the photographer's credit line in the footer, so nobody takes it for the owner's own shop. A real-required slot (the owner's premises, staff, results) takes only the owner's own file (`user-file`). Import returns no QA report: send one more compose or revise to re-run the checks and the screenshots.
- Contact form: `<form data-sb-form="contact">` with labelled fields and a submit button. Sitebrew owns the script: it posts to the form service when one is connected, otherwise it opens the visitor's mail app, says so, and under the form puts a box with the address and what they wrote, so a visitor whose mail app does not open can copy it and send it themselves. Do not promise "we will reply in a day".
- Safe pieces you may place (Sitebrew writes and drives them): `<p data-sb-piece="open-now"></p>` shows open or closed from `facts.hours` when they read as a weekly schedule (`평일 09:00 – 18:00, 토요일 09:00 – 13:00, 일요일 휴무`, `Tue – Sat 10:00 – 18:00`). Hours are read only when the text says one thing (days with times, sentences such as `Mon–Thu 9am–5pm. Closed Friday to Sunday.`, `9 a.m.` written as `9 am`, a closed day written as `월요일 휴무` / `closed Mondays`, parts separated by `,` `;` `/` `·` or new lines; `Monday to Friday, 9 am to 5 pm`, `매일 오전 7시부터 오후 7시까지`, `월요일–토요일 8시–18시` are read; a bare `7시` is not, because it does not say morning or evening). The time zone comes from the brief's `timezone` (an IANA name such as `America/Chicago`): the owner's own word, or one the owner's address settles (a country or state with a single zone), in which case Sitebrew lists it under `data.timezoneToConfirm` and you tell the owner it was inferred; never guess it from the trade or the region you imagine. Without one the pieces are refused. Korean sites default to Asia/Seoul. With breaks, lunch, a range past midnight, a closed day also given times, holidays with their own hours (`공휴일 10:00–14:00`) or any word it cannot read, `open-now` and `hours-week` show the owner's hours text exactly as written and claim no open or closed state. A day the hours never mention is shown as closed (as "Mon–Fri 9–5" says), unless another fact of the owner names that day ("Saturday inspections are by booking"): then the table shows a dash and "open now" says nothing on that day. A holiday note (`일요일·공휴일 휴무`, `평일 09:00–18:00 (공휴일 제외)`, `Sundays & public holidays closed`) does not stop the week: `hours-week` still draws the table and adds the owner's holiday words as a last row (`<li data-sb-holiday>`, no `data-day`; style it with `li[data-sb-holiday]`; the stylesheet may use `[data-sb-holiday]`, `[data-sb-piece]`, `[data-sb-form]`, `[data-sb-menu]`, `[data-sb-print]`, `[data-sb-checklist-bar]` and `[data-sb-wide]` as selectors, no other `data-sb` or `sb-` name); `open-now` cannot know a holiday, so with a holiday note it shows the owner's hours text only; `dryRun` tells you in advance (`bindable.pieces`). Place the pieces anyway if you want the hours shown; the owner's own line is always true.
- More pieces Sitebrew writes for you (each is placed as an empty host; `dryRun` `bindable.pieces` says whether it can work for this owner):
  - `<ul class="week" data-sb-piece="hours-week"></ul>` (`ul` or `ol`): one row per weekday from `facts.hours` (`<li data-day="1"><span>Monday</span><span>09:00 – 17:00</span></li>`, Sunday is `0`); the page script marks today's row with `data-today` and `aria-current="date"`. Style `[data-today]` and `li`/`span` inside your own class. Same hours rules as `open-now`.
  - `<div class="tabs" data-sb-piece="tabs">` holding two to six `section`, `div` or `article` boxes that each start with an `h2`–`h4` heading (at most 40 characters). Sitebrew builds the tab buttons from the headings (`role="tablist"`, `role="tab"`, `aria-selected`) and switches the panels (`role="tabpanel"`, `hidden` on the others) with arrow keys, Home and End. With no script all panels show one after another. Style `[role="tab"]`, `[role="tab"][aria-selected="true"]`, `[role="tabpanel"]`. Use tabs for long parallel content; a short list (up to about six items) is better shown in full.
  - `<div class="order" data-sb-piece="order-total" data-sb-from="menu"></div>` where `menu` is a section whose `items` have `title` and `meta` (a price such as `3,800원`, `$4.50`) or whose `plans` have `title` and `price`: the owner's priced list with quantity buttons and a running total. Every price is the owner's. A row with one plain price (`4,000원`, `$4.50`) gets quantity buttons; a row that says `from`, `extra`, `부터` or uses another currency is listed as written and not counted (at least two rows must be countable). The piece itself says "an estimate, this page does not take orders". Style `li`, `button`, `output` inside your class.
  - Korean channel pieces. Each is an empty `div` that Sitebrew fills only from facts the owner gave; with none it stays hidden, so never draw your own button for these:
    - `<div class="channels" data-sb-piece="channels"></div>`: buttons for the owner's KakaoTalk channel (a chat address gives "message on KakaoTalk", any other channel address gives "KakaoTalk channel"), Naver Booking and Naver Talk Talk. Plain links that open in a new tab; no script, no app key, no widget. Style the `a` elements inside your own class (selectors that name `data-sb` are not allowed).
    - `<div class="maps" data-sb-piece="map-links"></div>`: "View on Naver Map" when the owner gave a Naver Map place link; otherwise Naver Map and Kakao Map searches that use the owner's own address text as the query.
    - `<div class="biz" data-sb-piece="business-info"></div>` or a `footer`: a definition list of the business name, representative, address, phone, email, business registration number, mail-order sales registration number and hosting provider. Only the items the owner gave are drawn. The FTC "check business information" link is added beside the registration number only when the owner gave one.
    - The owner's facts (`verifiedFacts` or brief fields): `social-kakao` (or brief `kakao`: a Kakao Talk channel address `https://pf.kakao.com/_xxxx`, or `…/_xxxx/chat`; copy it in the channel admin centre under 홍보하기), `naver-booking` (`https://booking.naver.com/booking/<n>/bizes/<id>`, from Smart Place "예약 URL 복사"), `naver-talk` (`https://talk.naver.com/ct/<code>`), `naver-place` (a Naver Map share link, `https://naver.me/…`), `representative`, `business-number` (10 digits; the check digit is verified), `mail-order-number`, `hosting`, `sells-online` (`yes` when the site takes orders or payments). A value that does not fit is dropped with a reason in `inputReport.warnings`; ask the owner to copy it again. Never write these from memory or guess them from the name.
    - `dryRun` `bindable.pieces` says for each of the three whether it can show anything now, what it would show, and which given values were not usable (`notUsed`).
    - `DESIGN_BUSINESS_INFO_INCOMPLETE { missing }` and `DESIGN_BUSINESS_INFO_NOT_SHOWN`: only when `sells-online` is `yes`. A shop that takes orders on its site must show who runs it (Electronic Commerce Act art. 10: name and representative, address, phone and email, registration number, hosting provider; the notification number and the FTC link under art. 13): ask the owner for what is missing and place the business-info piece on the home page. A site that only informs is not stopped.
  - A piece placed where it cannot work (no readable hours, tabs without headings, a section without prices) is hidden or left plain and reported as `DESIGN_PIECE_INVALID { route, piece, detail }`, which blocks publishing: fix the markup or remove the piece.
  - `<ul class="checklist" data-sb-piece="checklist"><li>…</li>…</ul>` (`ul` or `ol`, two to thirty `li` items with plain text): Sitebrew puts a checkbox in front of each item, a counter ("2 / 7") and a print button after the last one (both appear only when the script runs). Use it for what to bring, what to prepare, a step-by-step list: it gives a visitor something to do with the page. The items are your words, so they wait for the owner like any other sentence; style `li`, `label` and `output` inside your own class.
  - `<nav data-sb-piece="menu">…three or more links…</nav>`: on a phone the links fold behind one "Menu" button (a `details` element, so it works with no script); from 720 px the script opens it and hides the button, so your links sit in the header as you drew them. Style `[data-sb-menu]` and the links inside it with your own classes; the nav keeps your class and the summary inherits your font.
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

## Search and AI readiness (written at compile)

Compile adds a LocalBusiness JSON-LD block to the home page and the search-console ownership tags to the head. You write nothing for it, and nothing in it comes from you: every value is an owner fact (`name`, `address`, `phone`, `email`, `hours`, social links, the Kakao channel and Naver place links, `siteUrl`). It is left out when the name or the address is missing, the hours are left out when they mention a holiday or cannot be read as one weekly schedule, and a rating, review, price range, coordinates or picture are never written. Google asks that marked-up facts are visible on the page, which the "owner facts must be shown" check already enforces.

The compile answer has `data.searchReady`: `jsonLd.properties` (what went in), `notIncluded` (what did not, and why), `verification` (which ownership codes were placed) and `ownerTodo`. Tell the owner the todo in plain words: register the site in Google Search Console and Naver Search Advisor, give the ownership codes (facts `google-verification`, `naver-verification`; paste the whole meta tag or only its `content`), and submit `/sitemap.xml` once a `siteUrl` is set. No `llms.txt` is written: Google says search does not use it and no AI vendor documents reading it.

## What the checks return

Compose and a design revise answer with `data.qaReport` (`status`, `blockingReasons[]`, `hardGates`) and `blockers[]`. Chrome measures the real page at 1440, 768 and 375 px, so contrast and size are what a visitor sees. Nothing is fixed for you: read the reason, change the design, send it again.

| Code | Meaning | Fix |
|---|---|---|
| `LOW_CONTRAST` (`samples` name the text and ratio) | Text under 4.5:1 (3:1 for large text) against its real background | Change the colour pair. Text hidden from readers with `aria-hidden` is still measured (a big pale decorative word fails like any text): make it 3:1 or darker, or draw it as an SVG shape |
| `BODY_TEXT_SMALL` | Median body paragraph under 16px | Set the paragraph size to 1rem or more |
| `HORIZONTAL_OVERFLOW` | Text or a control reaches past the screen edge | Fix widths, wrap text, use `max-width: 100%` |
| `TAP_TARGET_TOO_SMALL` | A button, checkbox or lone link smaller than 24 px, after Sitebrew's own defaults (checkbox 1.5rem, buttons and fields at least 24 px high, header, nav and footer links at least 24 px, a lone link in a paragraph padded) and your own rules, which win over them | Add padding or `min-height` where your own rule made it smaller |
| `CONTROL_COVERED` (`samples` name the control and what sits on it) | Something else (often a decorative SVG) lies over a button or link, so it cannot be pressed | Move or shrink the overlay, or give it `pointer-events: none` |
| `BRAND_NOT_IN_HEADER` | The business name is not in the top 200 px | Put the name (or logo as text) in a header |
| `NO_NAV` | More than one page but too few links to the others near the top or in a `nav` | Link every other page from the header |
| `DESKTOP_EMPTY_SIDES` (1440 px) | Content uses under 60% of the width: a narrow column with empty sides | Use two columns, a wide band, a side visual |
| `THIN_PAGE` (home page, 1440 px) | Under about 1000 characters of visible text: a thin draft (plain sites run 900 to 4600) | Write fuller copy (what to expect, how it works, more answers). Sentences beyond the owner's words become proposals the owner settles; that is fine |
| `TEXT_CRUSHED` | A block of text squeezed into a sliver on a phone (a word or two per line, four or more rows) | Let the text column be at least about 8 characters wide at 375: stack the row, wrap the label |
| `TEXT_AT_EDGE` (375 px) | Text touches the screen edge (under 6 px of padding) | Pad the page: `padding-inline: 20px` on `main` and header |
| `PHONE_WRAPPED` | A phone number is broken over two lines (a `tel:` link never wraps unless your own rule says so) | `white-space: nowrap` on a number written as plain text; give it room instead of a narrow column |
| `NAV_STACKED` (375 px) | The header's links pile up in three or more rows, or the header fills a third of the screen, with no menu button | Put the links in `<nav data-sb-piece="menu">` (one Menu button on a phone, open on a wide screen), or keep them in one scrolling row |
| `CONTROL_CLIPPED` | A field or button is cut off by a box that hides overflow (often a form on a phone) | Let the field shrink: `width: 100%; min-width: 0` |
| `TEXT_OVERLAP` | Two pieces of text are drawn over each other | Separate them or hide pure decoration from readers with `aria-hidden` |
| `H1_BELOW_FOLD`, `CTA_BELOW_FOLD`, `H1_TOO_MANY_LINES` | At 1440 x 900 and 375 x 812 the page title (the `h1`) must be inside the first screen on every page; the home page also needs one real action in the first screen (a link or button in `main`, a form button, or a `tel:`/`mailto:` link). A subpage may start with reading. `h1` may use at most 4 lines at 375 | Shorten the hero, move the action up, put long text below |
| `DESIGN_PIECE_INVALID` | A built-in piece (`hours-week`, `tabs`, `order-total`) is placed where it cannot work | Read `detail`; fix the markup, the `data-sb-from` section or the hours, or remove the piece |
| `H1_COUNT`, `IMAGE_ALT`, `FORM_LABEL`, `HTML_LANG` | Page structure and labels | Exactly one `h1`; alt on every image; every field has a label or `aria-label` |
| `DESIGN_CLONED` | Two candidates share fonts and most of their CSS, or the same markup shape | Make a different design, not a recolour |
| `DESIGN_*_NOT_IN_BRIEF` | A figure or promise the owner never gave | See "Facts come from one record" |
| `STUDIO_HINT_LEAK`, `PLACEHOLDER_TEXT`, `SLOP_PHRASES` | Editor text or filler on the page | Remove it |

**Draft richly; the owner settles proposals. Waiting proposals are a successful end of drafting.** The reply is `ok` with `nextAction: confirm_with_owner` and the list in `data.awaitingOwner` (also `qaReport.awaitingOwner`); they are not in `blockers` or `blockingReasons` and do not make `qaReport.status` blocked. Do not delete useful sentences to get a cleaner report. Leave them in, tell the owner what is waiting, and fix only real defects. Publishing (`compile`) still lists them as blockers until the owner settles each. You may write fuller copy (how ordering works, what to expect, more answers). Sentences that are the owner's own words, or plain description that follows from their facts, need nothing. Sentences that share little with the owner's words, or that use rule or promise words ("first", "always", "must", "먼저", "항상", "꼭") in a new way, are proposals: `DESIGN_ADDED_TEXT_UNREVIEWED { route, sentences[] }`. Publishing waits until each one is settled. The owner accepts, edits or removes each sentence:

- What the owner really decides (`data.ownerDecisions`, per candidate): each important sentence on its own, and all plain description of the candidate in one action (`accept-low`); only the candidate they pick has to be settled before publishing. Every item carries `shown`: the sentence with the owner's values filled in, for reading to the owner; each important item also carries `why` (`figure`, `rule`, `advice`, `promise` or `practice`, one word for what makes it wait; Studio shows it beside the sentence); `review.sentence` names the key from `sentences`.
- Items are sorted by risk. High risk (rule or promise words, any figure, risky words such as payment or delivery) come first with their own buttons; the plain-description rest sits in one folded group the owner can settle with one action (`accept-low`). The blocker lists `high` and `low`. Sentences that explain the law, a medical matter or money (a power of attorney, a deduction, a vaccine) are always high risk, and a choice in a form (`<option>`) that the owner did not offer is a proposal too. Aim for ten or fewer high-risk items per site: write fewer rules and numbers, bind facts instead.
- In Studio: a panel above the page lists the waiting sentences with their buttons and always shows how many wait (this candidate and all). The page preview itself is clean and looks finished; the button "Show them in the page" marks the sentences with a dashed yellow outline (preview address with `?marks=1`). This is the best way. The pictures in `data.screenshots` never carry marks.
- In chat, you relay the owner's decision with their own words quoted: `payload: { design: { a: { review: { action, sentence, text?, ownerQuote } } } }` with `action` = `accept`, `edit` (with `text`, the owner's replacement), `remove`, `accept-low` (all plain-description items), or `accept-all` / `remove-all`. `ownerQuote` is the owner's words that settle it (3 characters or more). Never settle for the owner and never invent the quote; the quote is stored in the page's log.
- A removed sentence is cut from the page, including when the owner's name or another binding was inside it. A box left empty goes with it, and so does a heading left with nothing under it; a page title that was removed becomes the business name. Removed text is also gone from the compiled site, though the stored draft keeps it so an undo can bring it back. An edited sentence becomes the owner's text and is not a proposal. A sentence you add or change later is a new proposal. A design cannot arrive pre-accepted.

Show the owner the full list in chat, once, before they choose a candidate. If the owner confirms nothing, remove them all (`remove-all`, quoting the owner who said to drop unconfirmed text) and make sure the page still holds together.

`DESIGN_FACT_NOT_SHOWN { fact }`: the owner gave a phone, email, address or hours and no page of this candidate shows it. Show each at least once (text or a `tel:`/`mailto:` link; `open-now` counts for hours).

Home page and trust blockers (the home page must let a visitor finish the main task; a plain page does, so a design that sends each part to another page loses the comparison): `DESIGN_HOME_INCOMPLETE { missing[] }` lists the owner's phone, address or hours the home page itself does not show; `DESIGN_HOME_NO_CONTACT` means no way to get in touch from the home page (the contact form, a `tel:`/`mailto:` link, the number written out, or a link to the page that has one); `DESIGN_HOME_NO_FORM` means a contact form is on another page but not on the home page. `DESIGN_LIMIT_NOT_SHOWN { sentences[] }`: the owner said what the business does not promise or offer ("We do not promise refunds") and no page of the candidate says it; show it near word for word (bind `{{facts.context-notes}}` or type it). `DESIGN_TECH_TEXT { text }`: a sentence tells visitors how the site is built ("this site has no server"); say what happens when they press send instead ("your mail app opens"). `DESIGN_CARE_NO_EMERGENCY_NOTE` (clinics): a page talks about urgent symptoms and never says that an emergency goes to the local emergency number or the nearest emergency room (an animal clinic: the nearest animal emergency hospital, 동물 응급실; emergency numbers such as 119 or 911 are not counted as invented figures). In care and professional trades (clinics, tax, law, finance) a contact form also needs `DESIGN_FORM_NO_CONSENT` cleared (a required consent checkbox inside the form, with a label that says what the details are used for) and `DESIGN_FORM_NO_NOTE` cleared (a sentence on the same page that sending it is a request, not a booking or an engagement). Sentences that explain the law, a medical matter or money are always high-risk proposals, and a form choice (`<option>`) the owner did not offer is a proposal too.

Warnings: `data.truthWarnings.<id>` may hold `DESIGN_REPEATED_TEXT { route, texts[] }` (the same paragraph twice on one page).

`DESIGN_` blockers and `TRUTH_PLACEHOLDER_TEXT` stop publishing, not preview. `TRUTH_PLACEHOLDER_TEXT` lists `found: [{ path, text }]`: a value like `example.com`, any `….example` address, `TBD` or `010-0000-0000` in the owner's facts or your copy. If it is the owner's own sample value (a test brief often has `hello@bakery.example`), keep it in `verifiedFacts` exactly as given, tell the owner it is a stand-in that must be replaced before publishing (a `verifiedFacts` revise fixes every candidate), and never invent a real one or delete the fact to clear the blocker. Preview works meanwhile. When nothing else is blocking, `qaReport.standIns` (and `qaPreview.standIns`) says so and lists the sample values: that is the finished state, not a defect to chase.

## Another way in: design as an ordinary website, then adopt

If you design better as a plain website (full HTML documents with `<style>`, `style=""`, Google Fonts, even a little script), send that instead of the restricted dialect: in the first compose, give each candidate `adopt: { concept, pages: { route: "<!doctype html>…" } }` where you would give `design` (same command, `dryRun` works too). List every page of the site as a route; send the same routes for all three candidates. Sitebrew then:

- moves `<style>` and inline styles into one scoped stylesheet and maps fonts to the catalog;
- replaces the owner's own values (phone, email, address, hours, business name) with bindings;
- turns a form that collects something (fields and a button) into the built-in contact form (mail-app fallback, says so);
- strips scripts and event handlers, external stylesheets and unknown fonts, and lists every such item in `data.adoptionReport.<id>.notTakenIn` with a hint (`open-now` piece, CSS-only alternative). Nothing is dropped silently;
- then runs every check on this page as on a designed one.

Use it when the design needs freedom (many inline styles, custom structure); tabs, filters and steppers must become CSS-only (radio, `:has`, `details`) because scripts are not taken in. Adopted pages tend to carry more text, so expect more proposals; keep high-risk sentences few and check the page on a phone, where rich pages break most (see `TEXT_CRUSHED`, `TEXT_AT_EDGE`).

## Revise

`sitebrew_revise` with `mode: "L1"` and `expectedRevision` set to the current revision (`data.revision` of the last answer; after compose it is 1):

- Edit one page: `payload: { design: { a: { pages: { "/menu": "<main>…</main>" } } } }`. Pages merge by route; `css`, `fonts`, `concept` replace when sent.
- Change a fact: `payload: { verifiedFacts: { … } }` (full replacement object, as for recipe sites).
- Choose the candidate: `payload: { selectedCandidate: "a" }`, then `sitebrew_compile`.
- Change a shared colour in every candidate at once: `payload: { design: { all: { vars: { "accent": "#0b6e4f" } } } }`. The names become `--accent` on `body` in each designed candidate's CSS, so your CSS must read its colours from `var(--accent)` for this to reach them. Names are letters, digits, `-`; values are plain CSS colours or lengths.
- A design patch needs a candidate that already has a design (`INVALID_INPUT` otherwise). Send designs with the first compose.

## Compile

`sitebrew_compile` (CLI `deliver`; needs `expectedRevision` and `outputMode: "static"`) writes the same Next.js project. The page carries only your scoped CSS, the font links and Sitebrew's one script. Photo files used by `<img>` are copied. Studio editing text never appears in compiled output. It writes into the project folder, builds the selected candidate only (`selectedCandidate`, default `a`), and does not run `npm install` or `next build`. It answers `data.outputDir` and `data.builtCandidate`, and `ok` even when publish blockers remain; read `blockers` and `nextAction`.
