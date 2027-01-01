# Agent-Designed Pages Contract (`docs/guides/agent-design.md`)

## Handover Modes & Dry-Run Discovery

1. **Inspect Bindables**: Run `sitebrew_compose_candidates` (`dryRun: true`, `brief`, `contentCore: {}`) to read `bindable` (`facts`, `sections`, `pages`, `assets`, `pieces`, `suggestedPages`) and `qaLessonsWarning`.
2. **Primary Handover (`designFolder: "design"`)**: Write ordinary sites in `<project>/design/<a|b|c>/` with identical routes, verify with `dryRun: true` (`qaPreview`, `designBlockers`, `screenshots`), then compose once.
3. **JSON / Adopt Mode**: Pass `contentCore.candidates.<a|b|c>.design` (`{ concept, fonts, css, pages }`) or `adopt` (`{ concept, pages }`); never mix `designFolder` and `contentCore.candidates`.

```text
design/a/index.html        -> / (full HTML doc linking style.css; plain phone/email/address/hours/name auto-bind)
design/a/menu.html         -> /menu (or design/a/visit/index.html -> /visit; identical route set across a, b, c)
design/a/style.css         -> candidate stylesheet (local url(art.svg) <=4.5KB auto-inlines as safe SVG data URI)
design/a/loaf.svg          -> <img src="loaf.svg" alt="..."> auto-inlines as <svg> carrying class/id/width/height
design/a/concept.txt       -> 1-sentence concept summary (moment + factual promise + material world)
```

## Bindings, HTML/SVG/CSS Dialect & Built-In Pieces

- **Bindings**: `{{facts.<key>}}`, `{{sections.<id>.props.<name>}}` (`{{sections.menu.props.items.0.title}}`), `{{brand.name}}`, `{{locale}}`, `tel:{{facts.phone}}`, `mailto:{{facts.email}}`.
- **HTML/SVG Allowlist**: Semantic static tags (`div`..`wbr`, `bdi`, `form`) + inline SVG shapes, gradients, `pattern`, `mask`, `symbol`, `use` `#id`, `feGaussianBlur`..`feDropShadow` (no `feImage`, `<script>`, `style=""`, `on*`, `iframe`).
- **Images & Forms**: `<img src="/media/<assetId>" alt="...">` requires filled brief asset (`user-file` for `real-required`; `agent-gen`/`stock-free` for `decorative`). `<form data-sb-form="contact">` binds POST or `mail-app` fallback.
- **Scoped CSS**: Custom vars, `@media`, `@keyframes`, safe SVG data URIs. Allowed `data-sb-*`: `piece`, `form`, `menu`, `print`, `holiday`, `checklist-bar`, `wide`, `craft` (no `@import`, `@font-face`, external `url()`).

| `data-sb-piece` | Host Element | Behavior & Preconditions (`bindable.pieces`) |
|---|---|---|
| `open-now` | `p`, `span`, `div`, `li` | Live open/closed badge from parseable `facts.hours` + `timezone` (Korean defaults `Asia/Seoul`; falls back to verbatim hours text on holidays/ambiguous spans) |
| `hours-week` | `ul`, `ol` | 7-day rows (`data-day="0..6"`, `data-today`, `aria-current="date"`) + `<li data-sb-holiday>` when holiday note exists |
| `tabs` | `div` | Accessible `tablist`/`tabpanel` keyboard switcher from 2–6 child panels each starting with `h2`–`h4` (`<= 40` chars) |
| `order-total` | `div` (`data-sb-from="<id>"`) | Estimate calculator with `+/-` buttons and `<output>` from section with `>= 2` countable `items[].meta` or `plans[].price` |
| `checklist` | `ul`, `ol` | Interactive checkbox counter + `[data-sb-print]` button for 2–30 plain-text `<li>` preparation items |
| `menu` | `nav` | Folds `>= 3` links into `<details data-sb-menu>` button on phone; auto-opens with `[data-sb-wide]` at `>= 720px` |
| `channels` | `div` | Renders verified `kakao`, `naverBooking`, `naverTalk` links; hidden if none given |
| `map-links` | `div` | Renders verified `naverPlace` link or Naver/Kakao Map address search links |
| `business-info` | `div`, `footer` | Renders verified e-commerce disclosures (`representative`, `businessNumber` + FTC link, `mailOrderNumber`, `hosting`) |

## Catalog Font Families (Must Declare Used Families in `design.fonts`)

```text
Korean (34): BM Euljiro, Bagel Fat One, Black Han Sans, Diphylleia, Do Hyeon, Dongle, Galmuri11, Gasoek One, Gothic A1, Gowun Batang, Gowun Dodum, Hahmlet, IBM Plex Sans KR, Jua, MaruBuri, Moirai One, Nanum Brush Script, Nanum Gothic, Nanum Gothic Coding, Nanum Myeongjo, NanumSquareRound, NaturalSans, Noto Sans KR, Noto Serif KR, Orbit, Pretendard, Pretendard GOV, Pretendard Variable, PyeojinGothic, SUIT, SUIT Variable, SeochoBatang, Song Myung, yangjin

Latin (87): Abril Fatface, Albert Sans, Alegreya, Alegreya Sans, Antonio, Anybody, Archivo, Atkinson Hyperlegible, Atkinson Hyperlegible Next, Azeret Mono, Bebas Neue, Besley, Big Shoulders, Bitter, Bodoni Moda, Boogaloo, Bricolage Grotesque, Caprasimo, Caveat, Cherry Bomb One, Cormorant Garamond, Courier Prime, Crimson Pro, DM Sans, DM Serif Display, Dela Gothic One, Epilogue, Figtree, Fragment Mono, Fraunces, Gabarito, Gloock, Grandstander, Hanken Grotesk, IBM Plex Mono, IBM Plex Sans, Instrument Sans, Instrument Serif, Inter, Inter Tight, Jost, Kalam, Lexend, Libre Baskerville, Libre Caslon Display, Libre Caslon Text, Libre Franklin, Literata, Londrina Solid, Lora, Manrope, Marcellus, Martian Mono, Newsreader, Nunito, Nunito Sans, Onest, Outfit, Overpass, Patrick Hand, Playfair Display, Plus Jakarta Sans, Public Sans, Red Hat Display, Roboto Slab, Sacramento, Schibsted Grotesk, Shrikhand, Sirin Stencil, Sofia Sans, Sofia Sans Extra Condensed, Sora, Source Sans 3, Source Serif 4, Space Grotesk, Special Elite, Spectral, Syne, Tektur, Tenor Sans, Titan One, Unbounded, Urbanist, Work Sans, Young Serif, Ysabeau, Zilla Slab
```

## Deterministic Design & Browser QA Codes

| Blocker / Warning Code | Trigger Condition | Minimal Deterministic Fix |
|---|---|---|
| `DESIGN_TAG_BLOCKED`, `DESIGN_ATTR_BLOCKED`, `DESIGN_ATTR_REJECTED` | Disallowed HTML/SVG tag, inline `style`/`on*`, or malformed attribute | Replace with allowed semantic tag, scoped CSS rule, or matching attribute pattern |
| `DESIGN_SELECTOR_REJECTED`, `DESIGN_DECLARATION_REJECTED`, `DESIGN_AT_RULE_REJECTED`, `DESIGN_CSS_TOO_LARGE`, `DESIGN_CSS_INCOMPLETE` | Reserved `sb-` selector, external `url()`, unsupported `@`-rule, `>120KB` CSS, or unclosed `{` | Scope clean selectors, use inline SVG/catalog fonts, and close all CSS blocks |
| `DESIGN_FONT_UNKNOWN`, `DESIGN_FONT_NOT_LISTED` | Non-catalog font in `fonts`/CSS or catalog font omitted from `design.fonts` | Use only catalog font names above and list every used family in `design.fonts` |
| `DESIGN_PAGE_MISSING`, `DESIGN_CLONED` | Candidate missing a site route or sharing markup/CSS skeleton (`>=0.5` same-font Jaccard) | Give `a`, `b`, `c` identical route sets with genuinely distinct layouts and styles |
| `DESIGN_BINDING_MISSING`, `DESIGN_LINK_UNSAFE`, `DESIGN_IMAGE_UNKNOWN` | Empty `{{path}}`, unsafe `href` scheme, or `/media/<id>` without filled asset | Bind existing `dryRun` paths, use `#`/`/`/`https:`/`tel:`/`mailto:`, or remove unfilled `<img>` |
| `DESIGN_CONTACT_LINK_UNBOUND`, `DESIGN_FACT_SPELLED_OUT`, `DESIGN_LINK_ARIA_NOT_ALLOWED` | Literal phone/email instead of `{{facts.*}}` (or tag-split phone) or button ARIA on `<a>` | Bind `tel:{{facts.phone}}` / `{{facts.email}}` intact and strip `aria-pressed`/`checked` from links |
| `DESIGN_FACT_NOT_SHOWN`, `DESIGN_HOME_INCOMPLETE`, `DESIGN_HOME_NO_CONTACT`, `DESIGN_HOME_NO_FORM` | Given contact/hours missing from candidate or `/` missing phone/address/hours/contact/form | Render every given contact fact on `/` and place the site's contact form on `/` |
| `DESIGN_FIGURE_NOT_IN_BRIEF`, `DESIGN_PROMISE_NOT_IN_BRIEF` | Ungiven number/price/time/year or risky promise (refund, delivery, free, award, "only to reply") | Remove ungiven claim, ask owner to add to `verifiedFacts`, or state honest mail-app behavior |
| `DESIGN_LIMIT_NOT_SHOWN`, `DESIGN_CARE_NO_EMERGENCY_NOTE`, `DESIGN_FORM_NO_CONSENT`, `DESIGN_FORM_NO_NOTE` | Missing owner non-promise, missing clinic emergency routing (`119`/`911`), or missing trust-trade form consent/inquiry note | State owner limits verbatim, add emergency routing note, and add required consent checkbox + inquiry disclaimer |
| `DESIGN_BUSINESS_INFO_INCOMPLETE`, `DESIGN_BUSINESS_INFO_NOT_SHOWN` | `sellsOnline` (`sells-online: "yes"`) missing e-commerce fields or `business-info` piece on `/` | Collect missing registration facts from owner and place `<div data-sb-piece="business-info">` on `/` |
| `DESIGN_PIECE_INVALID`, `DESIGN_STALE_INSTRUCTION`, `DESIGN_TECH_TEXT`, `DESIGN_REPEATED_TEXT` | Invalid piece host/data, leftover JS instruction, "no server" copy, or duplicated `>=40`-char paragraph | Fix/remove broken piece, delete dead-script/tech prose, and deduplicate repeated paragraphs |
| `DESIGN_ADDED_TEXT_UNREVIEWED` | Unsettled added/proposal sentences (`data.awaitingOwner`: `high` by `why`, `low` plain group) | Keep useful proposals; owner settles in Studio or via `revise` `review` (`ownerQuote` `>=3` chars) |
| `LOW_CONTRAST`, `BODY_TEXT_SMALL`, `TAP_TARGET_TOO_SMALL` | Text `<4.5:1` (`<3:1` large), body `<16px`, or interactive target `<24px` | Raise contrast pair, set body `>=1rem`, and add `min-height: 24px` / padding |
| `HORIZONTAL_OVERFLOW`, `CONTROL_CLIPPED`, `TEXT_CRUSHED`, `TEXT_AT_EDGE`, `PHONE_WRAPPED`, `WORD_BROKEN`, `NAV_STACKED` | Overflow, clipped input, `<8ch` mobile column, `<6px` edge gap, wrapped phone, split heading word, or `>=3`-row mobile nav | Use `max-width: 100%; min-width: 0`, `padding-inline: 20px`, `white-space: nowrap` on phone numbers, `keep-all`/smaller `clamp()`, and `data-sb-piece="menu"` |
| `CONTROL_COVERED`, `TEXT_COVERED`, `TEXT_OVERLAP` | Overlay/fixed bar or colliding line boxes covering control or text | Remove negative overlap, add `pointer-events: none` on decorative SVG, increase `line-height` or bottom padding |
| `H1_BELOW_FOLD`, `CTA_BELOW_FOLD`, `H1_TOO_MANY_LINES`, `H1_COUNT`, `IMAGE_ALT`, `FORM_LABEL`, `HTML_LANG` | Missing/low `<h1>` or `/` CTA in first screen, `>4` mobile `<h1>` lines, `!=1` `<h1>`, missing `alt`/label | Keep 1 concise `<h1>` + `/` action in fold (`1440x900` & `375x812`), label all inputs, add `alt` |
| `BRAND_NOT_IN_HEADER`, `NO_NAV`, `DESKTOP_EMPTY_SIDES`, `THIN_PAGE` | Brand below `200px`, missing multi-page nav links, `<60%` desktop span, or `<350` ko / `<700` en home chars | Place linked `{{brand.name}}` + route links in `<header>`, widen desktop composition, and surface all brief facts on `/` |
| `TRUTH_PLACEHOLDER_TEXT`, `STUDIO_HINT_LEAK`, `PLACEHOLDER_TEXT`, `SLOP_PHRASES` | Stand-in (`example.com`, `TBD`, `000` phone), editor hint, or AI marketing cliché | Keep owner sample stand-ins (`qaReport.standIns`) for owner replacement; delete agent filler/slop immediately |

## Critique Pass, Proposals, Revise & Compile

- **Visual Critique Pass**: Open `data.screenshots.sheet` and slices (`1280x900`, `375x1000`) once after compose; batch fixes in one `sitebrew_revise` (`designFolder: "design"` or `design.all.vars`).
- **Owner Proposal Settlement**: Relay owner decisions via `payload: { design: { a: { review: { action: "accept|edit|remove|accept-low|accept-reason|remove-reason|accept-all|remove-all", ownerQuote } } } }`.
- **Compile & Search Readiness**: `sitebrew_compile` (`outputMode: "static"`) writes Next.js files + `.sitebrew/static-preview` + verified LocalBusiness JSON-LD (`data.searchReady.ownerTodo`), never `llms.txt`.
