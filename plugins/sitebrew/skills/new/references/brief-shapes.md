# brief, contentCore and candidates

`sitebrew_compose_candidates` works only on an empty project (revision 0) and saves revision 1. `brief` and `contentCore` are merged and `contentCore` wins. Goal, audience and tone are not keys. Use them to write the headline, the copy and the page plan below. Put the name, `locale` and hero text in `brief`. Put what the site states or shows (facts, pages, sections, assets, forms) in `contentCore`.

**Keys that are not listed below are dropped without any error**, and the call still returns `ok: true`. A top-level `hours`, `services`, `contactForm` or `doctors` vanishes, and you get a one-page site with only a hero. Every opening time, service, person and form must go through `verifiedFacts`, `pages`, `sections`, `assets` or `forms`. After compose, open `<project>/.sitebrew/site.ir.json` and check that `pages` and `sections` hold what you sent.

## Smallest call

`brief: { name, headline, subheadline, ctaLabel }` and `contentCore: {}` give one `home` page with a hero, plus a header and footer. Use it for a first look. Add the rest below only when the user gave the facts.

## Keys

| Key | Shape |
|---|---|
| `name` | site name |
| `locale` | `ko` or `en`, default `ko`; also set `locales` for more languages |
| `archetypePreset` | free word, default `general`; see "Choosing" |
| `headline`, `subheadline`, `ctaLabel` | hero text, used when you give no `hero` section |
| `brand` | `{ colors: { primary, secondary, ink, surface }, fonts: { display, body }, radius: none\|sm\|md\|lg\|full, density: compact\|balanced\|airy, mode: light\|dark\|system }`. Leave out what the user did not ask for. |
| `verifiedFacts` | `{ "<key>": "<text, number, true/false or null>" }`, never nested |
| `pages` | array of `{ id, route, title, description?, sectionIds }`. Ids and routes are unique. Every `sectionIds` entry must exist in `sections`. Default: one `home` page. |
| `sections` | object keyed by id (see below) |
| `assets` | object keyed by id (see below) |
| `forms` | `contactLink: { type: "mailto" or "tel", value }`: use this when the user has no form service. `submitForm: { provider: cf-worker\|formspree\|web3forms\|launch-addon, endpoint, enabled }`: only when the user already has an https `endpoint` from that service (`launch-addon` needs a server deploy). Never invent an endpoint. |
| `siteUrl` | the real address, only if the user has one |

Sections: `{ id, kind: "block", componentId, props, assetIds, factRefs }`. `id` equals its key.
- `componentId` picks the layout: `hero` (any name with "hero"), `cta`, a name with `contact` or `form` (contact layout, hosts the form), `features/cards-grid` (`items`), `pricing/tier-matrix` (`plans`), `faq/split-accordion` (`faqs`), `stats/metric-strip` (`metrics`), `social-proof/editorial-quote` (`testimonials`). Any other name is a plain text section.
- `props` that show: `headline` or `title`, `eyebrow`, `subheadline` or `lead`, `body`, `ctaLabel` with `ctaHref`. Lists: `items` (`title`, `description`), `metrics` (`value`, `label`), `plans` (`title`, `price`, `features`), `testimonials` (`quote`, `name`, `role`), `faqs` (`question`, `answer`). A prop with any other name is saved but never shown.
- `factRefs` lists keys of `verifiedFacts`. The value is printed as it is, so write it as it should read.
- `assetIds` lists keys of `assets`. An asset: `{ id, slotType, source: "empty", path: null, alt, previewOnly: false }`. `slotType` is `real-required` for photos of the real place, product or people, and `decorative` for mood pictures.
- The contact link shows on the page with route `/contact`, or the first page.

## Worked example (runs and saves revision 1)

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

The result is `ok` with one blocker, `TRUTH_UNVERIFIED_REAL_MEDIA` for `hero-photo`. That is the honest gap: the shop needs to give a real photo (`media-slots.md`). Use only facts the user gave; the values above are made up for the example.

English, several pages (`locale: "en"`). A portfolio with an email link and no phone, same shapes, one line per section:

```json
{ "brief": { "name": "Mira Vale Photography (example)", "locale": "en", "archetypePreset": "portfolio",
    "headline": "Quiet portraits, made slowly", "subheadline": "Portrait and editorial photographer", "ctaLabel": "See the work" },
  "contentCore": {
    "verifiedFacts": { "email": "hello@miravale.invalid", "based": "Based in Lisbon" },
    "pages": [ { "id": "home", "route": "/", "title": "Home", "sectionIds": ["hero", "work"] },
      { "id": "about", "route": "/about", "title": "About", "sectionIds": ["about"] },
      { "id": "contact", "route": "/contact", "title": "Contact", "sectionIds": ["contact"] } ],
    "sections": {
      "hero": { "id": "hero", "kind": "block", "componentId": "hero", "assetIds": ["hero-photo"], "factRefs": [], "props": { "headline": "Quiet portraits, made slowly", "ctaLabel": "See the work", "ctaHref": "#work" } },
      "work": { "id": "work", "kind": "block", "componentId": "features/cards-grid", "assetIds": [], "factRefs": [], "props": { "title": "Selected work", "items": [ { "title": "Harbour mornings", "description": "A portrait series, 2024" } ] } },
      "about": { "id": "about", "kind": "block", "componentId": "content/about", "assetIds": [], "factRefs": ["based"], "props": { "title": "About", "body": "I photograph people at their own pace." } },
      "contact": { "id": "contact", "kind": "block", "componentId": "contact", "assetIds": [], "factRefs": ["email"], "props": { "title": "Get in touch" } } },
    "assets": { "hero-photo": { "id": "hero-photo", "slotType": "real-required", "source": "empty", "path": null, "alt": "A portrait by the photographer", "previewOnly": false } },
    "forms": { "contactLink": { "type": "mailto", "value": "hello@miravale.invalid" } } } }
```

Values are made up. Facts and links must come from the user. A fact you do not have stays out of `verifiedFacts` and out of `factRefs`.

## Planning the pages

Turn the answers into pages before you write JSON. Every page needs at least one real section. Every section must say something the user gave you or something true of the business; a section you cannot fill honestly is left out, not padded. A single missing fact or photo is different: leave that slot empty so the site shows an honest gap.

| Purpose | Pages and sections |
|---|---|
| Local shop or clinic | home: hero (the one visitor action as `ctaLabel`), what they offer (`features/cards-grid` `items`), hours and address (a section with `factRefs`); contact page with `forms.contactLink` |
| Portfolio | home: hero + selected work; about; contact |
| Product or service pitch | one page: hero, benefits (`items`), price (`plans`) only if the user gave prices, questions (`faqs`), closing call to action (`cta`) |
| Event or waitlist | one page: hero, what happens, when and where (facts), a way to reply (`forms`) |

- The hero headline states what the site offers in the visitor's words, not the business slogan. The hero button is the one action from the chat; repeat it in a closing `cta` or the contact section.
- Keep names of sections plain (`menu`, `hours`, `contact`). Use the table in "Keys" to pick the layout, not to decorate.
- Do not invent testimonials, prices or numbers to fill a layout.

## Choosing

- `archetypePreset` steers the bold candidate's extra interactive block: `saas`, `pricing`, `commerce` get a price calculator; `restaurant`, `store`, `local` a menu filter; `clinic`, `medical`, `academy`, `salon`, `booking` a slot picker; `portfolio`, `studio`, `detail` a before-and-after view; `general`, `public`, `brand`, `faq` a question search. `dashboard`, `docs` and `public` also get calmer, technical hero layouts. Any other word behaves like `general`. The archetypes `clinic`, `store`, `commerce`, `academy`, `salon`, `restaurant` and `medical` raise a `LAW_API_OC_UNSET` warning when the legal-check key `LAW_API_OC` is not set. Tell the user it is not set. They can add it to their own environment. Never ask for the key in chat.
- The three candidates differ on purpose. `a` is the safe, conventional design. `b` follows `referenceDna` when you give one. `c` is the boldest: dark by default, with the extra block. Describe them to the user in plain words, by feeling. To say which you prefer, tie it to the audience from the chat: cautious or older visitors, `a`; design-led or young visitors, `c`; a reference the user loves, `b`. Give one reason, and say the user's own pick matters more.
- Do not pass `candidates` or `deltas` unless the user asked for a specific look. If you do and get `CANDIDATE_DISTANCE`, your candidates are too alike (less than two style axes apart). Remove them.

## After compose

Revision 1 is saved even when `blockers` lists missing photos, so a result with blockers is normal. Open `<project>/.sitebrew/site.ir.json` and compare `pages` and `sections` with your plan: unknown keys vanish without an error. Sections cannot be added by revising, so if some are missing, redo it in a new empty folder. `TRUTH_PLACEHOLDER_TEXT` and `TRUTH_FACT_REF_MISSING` block the preview: clear them with `sitebrew:revise` before Studio.

## Blockers and errors

Preflight: `PROJECT_REGISTRATION_FAILED` also exists; read `reason`.

Compose returns these and still saves revision 1. Fix them afterwards with `sitebrew:revise`, never by composing again. `TRUTH_PLACEHOLDER_TEXT` and `TRUTH_FACT_REF_MISSING` also block the preview, so clear them before Studio:
- `TRUTH_UNVERIFIED_REAL_MEDIA`: a real-photo slot is empty. Ask for the user's photo.
- `TRUTH_PLACEHOLDER_TEXT`: a fact, section text, page title, site name or form holds placeholder wording. The check matches `lorem ipsum`, `TBD`, `TODO`, `FIXME`, `example.com`, `example.org`, `your-domain`, `010-0000-0000`, `02-000-0000`, `123-456-7890`, `홍길동`, `[placeholder]` and `{{ ... }}`. Preview is blocked until it is gone. Replace it with a fact the user gave, or remove it.
- `TRUTH_FACT_REF_MISSING`: a section's `factRefs` names a fact that is missing or null. Add the fact or remove the reference.

Compose throws these and saves nothing, so fix the input and call again:
- `INVALID_INPUT`: a shape above is wrong. The message names it.
- `INVALID_SITE_IR`: `data.errors` lists the bad paths, for example `ir.pages.0.sectionIds` (a page names a section that does not exist).
- `CANDIDATE_DISTANCE`: see "Choosing".
- `REVISION_CONFLICT`: the folder already has a revision. Use a new empty folder.

If the saved site lacks pages or sections you sent, you cannot add them by revising (L1 only edits sections that exist). Start again in a new empty folder with the corrected input.
