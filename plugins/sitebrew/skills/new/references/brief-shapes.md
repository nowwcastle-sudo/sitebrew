# Layout, planning, candidates and blockers

`references/brief-fields.md` lists the owner fields that compose maps for you. This file covers what it does not: what to ask, an explicit layout, how to read the result, and what the three candidates are.

## What to ask, by kind of site

Ask only for facts the site will state. Whatever the owner does not give stays out.

| Kind | Facts worth asking for |
|---|---|
| Shop, cafe, clinic | name, address, phone, opening hours, what they offer (prices only if public), the one action (call, visit, book) |
| Portfolio | name, 3 to 6 works with a line each, a short about, how to get in touch |
| Product or service pitch | what it does in one sentence, 3 benefits, prices only if the owner gives them, common questions |
| Event or waitlist | what, when, where, how to reply |

The hero headline says what the site offers in the visitor's words, not the owner's slogan. The hero button is the one action the owner named. Do not invent testimonials, prices or numbers to fill a layout.

## Explicit layout (only when it is needed)

Owner fields give one page. For several pages or a special order, build `pages`, `sections`, `assets` and `forms` yourself in `contentCore`. They always win, and then lists are not placed for you.

- `pages`: array of `{ id, route, title, description?, sectionIds }`. Ids and routes are unique. Every `sectionIds` entry must exist in `sections`.
- `sections`: object keyed by id, each `{ id, kind: "block", componentId, props, assetIds, factRefs }`. `componentId` picks the layout: `hero` (any name with "hero"), `cta`, a name with `contact` or `form`, `features/cards-grid` (`items`), `pricing/tier-matrix` (`plans`), `faq/split-accordion` (`faqs`), `stats/metric-strip` (`metrics`), `social-proof/editorial-quote` (`testimonials`). Other names give a plain text section. Props that show: `headline` or `title`, `eyebrow`, `subheadline` or `lead`, `body`, `ctaLabel` with `ctaHref`, and the lists with their item fields (see the fields file). A prop with another name is saved but never shown.
- `factRefs` lists keys of `verifiedFacts`; the value is printed as it is. A missing key raises `TRUTH_FACT_REF_MISSING`. A fact you do not have stays out of both.
- `assets`: `{ id, slotType, source: "empty", path: null, alt, previewOnly: false }`; `slotType` is `real-required` for photos of the real place, product or people, `decorative` for mood pictures.
- `forms.contactLink`: `{ type: "mailto" or "tel", value }`, use it when the user has no form service. `forms.submitForm`: `{ provider: cf-worker|formspree|web3forms|launch-addon, endpoint, enabled }` only when the user already has an https `endpoint` from that service; `launch-addon` needs a server deploy. Never invent an endpoint.

Example (runs, saves revision 1, one blocker for the photo):

```json
{
  "brief": { "name": "Haneul Bakery (example)", "locale": "ko", "archetypePreset": "restaurant",
    "headline": "매일 아침 굽는 빵", "subheadline": "동네 골목의 작은 빵집", "ctaLabel": "메뉴 보기" },
  "contentCore": {
    "verifiedFacts": { "phone": "02-0000-0000", "hours": "매일 08:00–20:00" },
    "pages": [
      { "id": "home", "route": "/", "title": "홈", "sectionIds": ["hero", "menu", "hours"] },
      { "id": "contact", "route": "/contact", "title": "문의", "sectionIds": ["contact"] } ],
    "sections": {
      "hero": { "id": "hero", "kind": "block", "componentId": "hero", "assetIds": ["hero-photo"], "factRefs": [],
        "props": { "headline": "매일 아침 굽는 빵", "subheadline": "동네 골목의 작은 빵집", "ctaLabel": "메뉴 보기", "ctaHref": "#menu" } },
      "menu": { "id": "menu", "kind": "block", "componentId": "features/cards-grid", "assetIds": [], "factRefs": [],
        "props": { "title": "대표 메뉴", "items": [ { "title": "소금빵", "description": "버터 향이 진한 빵" } ] } },
      "hours": { "id": "hours", "kind": "block", "componentId": "content/hours", "assetIds": [], "factRefs": ["hours", "phone"],
        "props": { "title": "영업 시간" } },
      "contact": { "id": "contact", "kind": "block", "componentId": "contact", "assetIds": [], "factRefs": ["phone"],
        "props": { "title": "문의하기", "body": "전화나 메일로 편하게 물어보세요." } } },
    "assets": { "hero-photo": { "id": "hero-photo", "slotType": "real-required", "source": "empty", "path": null,
      "alt": "매장 전경", "previewOnly": false } },
    "forms": { "contactLink": { "type": "tel", "value": "02-0000-0000" } } } }
```

## After compose

Revision 1 is saved even when `blockers` lists missing photos. Read `data.inputReport`: tell the owner what is in `ignored` and `warnings`. Open `<project>/.sitebrew/site.ir.json` and compare `pages` and `sections` with what you meant to send. Sections cannot be added by revising, so if some are missing, redo it in a new empty folder. `TRUTH_PLACEHOLDER_TEXT` and `TRUTH_FACT_REF_MISSING` block the preview: clear them with `sitebrew:revise` before Studio.

## Choosing

- `archetypePreset` steers the bold candidate's extra interactive block: `saas`, `pricing`, `commerce` get a price calculator; `restaurant`, `store`, `local` a menu filter; `clinic`, `medical`, `academy`, `salon`, `booking` a slot picker; `portfolio`, `studio`, `detail` a before-and-after view; `general`, `public`, `brand`, `faq` a question search. `dashboard`, `docs` and `public` also get calmer, technical hero layouts. Any other word behaves like `general`. The archetypes `clinic`, `store`, `commerce`, `academy`, `salon`, `restaurant` and `medical` raise a `LAW_API_OC_UNSET` warning when the legal-check key `LAW_API_OC` is not set. Tell the user it is not set. They can add it to their own environment. Never ask for the key in chat.
- The three candidates differ on purpose. `a` is the safe, conventional design. `b` follows `referenceDna` when you give one. `c` is the boldest: dark by default, with the extra block. Describe them to the user in plain words, by feeling. To say which you prefer, look at what Studio shows and tie it to the audience from the chat. As a starting point only: cautious or older visitors lean `a`, design-led or young visitors `c`, a reference the user loves `b`. Give one reason, and say the user's own pick matters more.
- Do not pass `candidates` or `deltas` unless the user asked for a specific look. If you do and get `CANDIDATE_DISTANCE`, your candidates are too alike (less than two style axes apart). Remove them.


## Blockers and errors

Preflight: `PROJECT_REGISTRATION_FAILED` also exists; read `reason`.

Compose returns these and still saves revision 1. Fix them afterwards with `sitebrew:revise`, never by composing again. `TRUTH_PLACEHOLDER_TEXT` and `TRUTH_FACT_REF_MISSING` also block the preview, so clear them before Studio:
- `TRUTH_UNVERIFIED_REAL_MEDIA`: a real-photo slot is empty. Ask for the user's photo.
- `TRUTH_PLACEHOLDER_TEXT`: a fact, section text, page title, site name or form holds placeholder wording. The check matches `lorem ipsum`, `TBD`, `TODO`, `FIXME`, `example.com`, `example.org`, `your-domain`, `010-0000-0000`, `02-000-0000`, `123-456-7890`, `홍길동`, `[placeholder]` and `{{ ... }}`. Preview is blocked until it is gone. Replace it with a fact the user gave, or remove it.
- `TRUTH_FACT_REF_MISSING`: a section's `factRefs` names a fact that is missing or null. Add the fact or remove the reference.

Compose throws these and saves nothing, so fix the input and call again:
- `INVALID_INPUT`: an empty brief (give a name and facts), or a shape above is wrong. The message names it.
- `INVALID_SITE_IR`: `data.errors` lists the bad paths, for example `ir.pages.0.sectionIds` (a page names a section that does not exist).
- `CANDIDATE_DISTANCE`: see "Choosing".
- `REVISION_CONFLICT`: the folder already has a revision. Use a new empty folder.
