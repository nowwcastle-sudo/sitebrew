# Finding three concepts for this owner

Before step 0, read `design-skills.md` (a short optional note on design skills the owner may already have).

A concept is a reason for a page to look and read the way it does. It is not a style. Three concepts are three different reasons, each coming from this owner's facts. Do the steps below before you write any HTML, and keep the notes to yourself until the end. This file is the whole design method: write the sites freely, and meet the format rules and checks only afterwards.

## 0. Ask the owner once

Before you design, send one message that asks for the few facts that would help this business most. Choose them from what is still missing after the chat, and write the questions in the owner's words; no fixed form. Typical gaps: what customers ask first and worry about, what they are proud of, hours, public prices, how to book or reach them, one thing true only of them. By kind: shop or clinic, address, phone, hours, offers, public prices; portfolio, 3 to 6 works, about, contact; pitch, one sentence of what, 3 benefits, prices only if given; event, what, when, where, how to reply; tax, law, clinic or money, what they will not promise, how first contact works, what to bring. Ask at most five questions, once. If the owner does not answer, go on with what you have: a missing fact stays a visible gap, and you may draft a sentence only as a proposal (see `page-craft.md`, "Fuller copy").

## 0b. Seeds, if the tool offers them

With the owner's facts in `brief` (`brief-fields.md`), call `sitebrew_compose_candidates` once with `dryRun: true`, `brief` and `contentCore: {}`, and no designs yet. If `data.bindable.openingIdeas` is in the answer, read its ideas and `sectionOrders`: give each concept a different idea and a different section order, bend them to this owner and keep every sentence to the owner's facts. If `data.bindable.craftKit` is in the answer, its `--step-N` / `--space-N` variables and `data-sb-craft` devices are optional helpers for the stylesheet. If neither is there, go on.

## 1. Read the owner, not the category

From the chat, list in the owner's own words:

- the name, and what it sounds like or means to them
- the place, and the people who come: who they are, when they come, what they ask first, what they worry about
- what the owner is proud of, and what is true but plain
- limits: hours, prices, ways to book or reach them, languages
- any words they used for the feel they want

A missing item stays missing. It is never filled with an invented fact.

## 2. Three moments

Name three real moments in which a customer of this business opens the site. They come from step 1, not from a list. They must differ in the visitor's state (hurried or calm, new or returning, deciding or only checking) and at least one must be on a phone. For each moment, write what the visitor needs in the first five seconds, and what would make them trust or remember this business.

## 3. One true thing per moment

For each moment pick the one thing from the facts that answers it best. That is the concept's promise. Use the owner's words where you can. No two concepts share a promise. If you cannot name a fact for a promise, the concept is invented; drop it.

## 4. Build one world per concept

A concept's look comes from a world: the objects, materials, paperwork, tools and places of the work the visitor hires this business for. Choose three worlds that differ. Fit the tone to what the customer must trust: a tax firm, clinic or lawyer must sound calm and exact, never silly. Calm is a matter of tone, order and legibility, not of plainness, and a calm page can be built wholly from one world. Decide each of these, and write the reason in a line that names a fact:

- **The world, carried.** Build every part of the page from it: how the headline speaks, the dividers and list markers, the type treatment, the form, the footer, every inner page and the phone layout. A concept that lives only in the first screen is a skin; one that reaches the form is a design. Write down where it shows in these five places: the first screen; headings and dividers; how each list is drawn; the form; the inner pages and the phone. Fewer than five is a skin.
- **The form is the object.** The contact form is where the visitor acts, so it carries the concept most. Give it the shape of an object from the world instead of a stack of boxes. Every field stays a real, labelled input tied to its label; keep a consent box where personal details are collected and an honest line about what sending does.
- **Limits become design.** What the owner will not do or promise is a trust feature. Draw it as part of the world, not as a sentence in a band. The words stay exactly the owner's.
- **One large moment.** One display-size moment on the first screen (a short phrase, a word or a figure at 10vw or more), with calm body type. Three medium headlines is the template look.
- **Colour.** From something real in the business, never from a mood word. At most three colours besides ink and paper; busy palettes lose. The colours people expect of a trade (dark green or navy for law and money, teal for care, cream with a terracotta accent for anything warm) are defaults, not choices: take yours from the world.
- **Type.** One family or two that are clearly different, chosen for this business and not the default of its trade. A visible scale, body 1rem or more, lines of 60 to 75 characters. Sitebrew loads only these families, so choose from them (anything else falls back to a system font). Name the family in `font-family`; Sitebrew loads it, no link tag is needed. Latin: Abril Fatface, Albert Sans, Alegreya, Antonio, Anybody, Archivo, Atkinson Hyperlegible, Atkinson Hyperlegible Next, Azeret Mono, Bebas Neue, Besley, Big Shoulders, Bitter, Bodoni Moda, Boogaloo, Bricolage Grotesque, Caveat, Cherry Bomb One, Cormorant Garamond, Courier Prime, Crimson Pro, Dela Gothic One, DM Sans, DM Serif Display, Epilogue, Figtree, Fragment Mono, Fraunces, Gloock, Grandstander, Hanken Grotesk, IBM Plex Mono, IBM Plex Sans, Instrument Sans, Instrument Serif, Inter, Inter Tight, Jost, Kalam, Lexend, Libre Baskerville, Libre Caslon Display, Libre Caslon Text, Literata, Londrina Solid, Lora, Manrope, Marcellus, Martian Mono, Newsreader, Onest, Outfit, Patrick Hand, Permanent Marker, Playfair Display, Plus Jakarta Sans, Public Sans, Red Hat Display, Sacramento, Schibsted Grotesk, Shrikhand, Sirin Stencil, Sora, Source Serif 4, Space Grotesk, Special Elite, Spectral, Syne, Tektur, Tenor Sans, Titan One, Unbounded, Urbanist, Work Sans, Young Serif. With Korean: Bagel Fat One, Black Han Sans, BM Euljiro, Diphylleia, Do Hyeon, Dongle, Galmuri11, Gasoek One, Gothic A1, Gowun Batang, Hahmlet, IBM Plex Sans KR, MaruBuri, Moirai One, Nanum Brush Script, Nanum Gothic, Nanum Gothic Coding, Nanum Myeongjo, NanumSquareRound, NaturalSans, Noto Sans KR, Noto Serif KR, Orbit, Pretendard, Pretendard GOV, Pretendard Variable, PyeojinGothic, SeochoBatang, Song Myung, SUIT, SUIT Variable, yangjin.
- **Structure.** What comes first, how many screens, how the visitor moves. The route set is shared by all three; each page's design is yours. The first screen says what the business does (everything it offers, under its common name), for whom, how to act now, and the contact, hours and place. Compose across the screen width: bands, offsets, columns of different weight, one block that breaks the grid. A single narrow centred column, or a sidebar crowding a text column, is the template look, and so is thin ruled lines as the structure of a list people must read (rules are accents). Lines of text stay 60 to 75 characters inside a wide composition. Keep one outer margin: wrap every page in one container with `padding-inline: clamp(1rem, 5vw, 4rem)`, so no card, box or text sits flush against the window edge; only a full-bleed band or picture touches it, and its text keeps the margin. The first phone screen holds the headline, one line on what the business does, and the action. Sections differ in composition; identical card rows repeated are the template look. A trust trade also shows how first contact works and what to bring, but only what the owner said. The home page carries the contact form, drawn as part of the concept: a visitor who is ready to write should not have to find another page, and a plain form added afterwards looks tacked on.
- **Copy.** The owner's facts, in the world's voice: headings, buttons and helper lines may speak in it, and every label stays clear. A promise, figure, credential or policy you cannot trace to a fact is left out. Prefer wording that needs no approval: describe each service in the owner's own words, and do not explain what a will, a loan, a treatment or a deduction is (that is advice the owner has to confirm). Every sentence you invent is one the owner must read.
- **Pictures.** No photos. Draw from the business's own objects, or let type and space carry the page.

Name your own defaults for this trade, write what you would make for any business of this kind, and keep all three concepts away from it: a concept that is tidy but conventional loses next to a bolder one. Generic tells to avoid unless the owner asked for them: an all-capitals label above every heading, strings joined by middle dots, a spaced dash in labels, an arrow added to every link, identical rounded cards with the same soft shadow, gradient washes, a monospace face for small labels, near-black used for black. At most one concept may match the usual page.

## 5. Tests before the HTML

- **Swap test.** Put another business's name and facts into the concept. If it still works, it is generic. Rebuild it from a fact.
- **Squint test.** Imagine the three pages blurred to a few blocks. They must differ in layout skeleton and in at least two of type, colour logic, picture method and density. A recolour is refused.
- **Fact test.** Each concept names the fact it rests on.
- **Default test.** If a concept matches what you would make for any business of this kind, change it.

## 6. Write the concept down

One sentence per concept for `concept.txt`: the moment, the promise, the world. Tell the owner the three sentences in plain words once Studio is open.

## 7. Finish before you hand over

Look at each page at 1440 and at 390 px wide if you can render it (a browser tool, a headless screenshot); if you cannot, read your CSS for the same points. Fix what you find once, then hand over.

- Nothing decorative (a stamp, a badge, a tilted note, a very large word) overlaps text or another block at any width. Give each decoration its own space instead of a negative offset, and let content taller than its box push the layout.
- No wide empty areas beside content and no large flat fields with nothing in them. If a column is short, use the width or narrow the page.
- On a phone: no clipped or cut-off words, labels or fields; a fixed bar leaves bottom padding so it never covers text; big type scales with `clamp()` between phone and desktop; links and buttons are comfortable to tap.
- A choice in a form offers only what the owner's facts support: times inside the stated hours, services the owner named.
- Drawings are small and plain: a background drawing is an SVG file next to the stylesheet or a short inline SVG, not a heavy file.

## When it goes wrong

- A concept named by a mood, a trend or a price tier. Replace it with a moment.
- Three pages with the same sections in another order.
- A concept that needs a photo, a figure or a promise you do not have. Redesign it without them.
- All three equally safe. Push one of them until it is a real choice.
- Starting HTML before the tests pass.
