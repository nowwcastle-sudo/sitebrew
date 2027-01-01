# Plain Recipe Drafts & Explicit IR Layout

Load only when building fast recipe candidates without custom `designFolder` HTML, or when constructing explicit `contentCore.pages` / `contentCore.sections`.

## Recipe Archetypes & Candidate Roles

| Candidate / Preset | Behavior | Notes |
|---|---|---|
| Candidate `a` | Calm, conventional baseline | Safe anchor for conservative audiences |
| Candidate `b` | Tracks `referenceDna` when extracted | Best match when owner supplied reference URL/image |
| Candidate `c` | Bold dark-mode default + archetype widget | Interactive block steered by `archetypePreset` |
| `saas`, `pricing`, `commerce` | Price calculator widget on `c` | `commerce`/`store` warns `LAW_API_OC_UNSET` if `LAW_API_OC` unset |
| `restaurant`, `store`, `local` | Menu/item filter widget on `c` | Never ask for `LAW_API_OC` in chat; user sets env locally |
| `clinic`, `medical`, `academy`, `salon`, `booking` | Slot picker widget on `c` | `clinic`/`medical` enforces `TRUTH_MEDICAL_AD_RISK` |
| `portfolio`, `studio`, `detail` | Before/after comparison on `c` | `dashboard`, `docs`, `public` select calmer technical heroes |

## Explicit `contentCore` Schema

- `pages`: `[{ id, route, title, description?, legal?, sectionIds }]` — unique `id`/`route`; every `sectionIds` item MUST exist in `sections`.
- `sections`: `{ [id]: { id, kind: "block", componentId, props, assetIds, factRefs } }`.
- `componentId`: `*hero*`, `cta`, `*contact*`, `features/cards-grid` (`items`), `pricing/tier-matrix` (`plans`), `faq/split-accordion` (`faqs`), `stats/metric-strip` (`metrics`), `social-proof/editorial-quote` (`testimonials`).
- Visible `props`: `headline`/`title`, `eyebrow`, `subheadline`/`lead`, `body`, `ctaLabel` + `ctaHref`, and mapped list arrays (`factRefs` keys must exist in `verifiedFacts` or `TRUTH_FACT_REF_MISSING` fires).
- `assets`: `{ [id]: { id, slotType: "real-required" | "decorative", source: "empty", path: null, alt, previewOnly: false } }`.
- `forms`: `{ contactLink: { type: "mailto" | "tel", value } }` or `{ submitForm: { provider: "cf-worker|formspree|web3forms|launch-addon", endpoint, enabled: true } }`.

```json
{
  "brief": { "name": "Solbit Bakery", "locale": "ko", "archetypePreset": "restaurant", "headline": "매일 아침 굽는 빵" },
  "contentCore": {
    "verifiedFacts": { "phone": "02-555-0142", "hours": "매일 08:00–20:00" },
    "pages": [{ "id": "home", "route": "/", "title": "홈", "sectionIds": ["hero", "menu", "contact"] }],
    "sections": {
      "hero": { "id": "hero", "kind": "block", "componentId": "hero", "assetIds": ["shop"], "factRefs": [], "props": { "headline": "매일 아침 굽는 빵", "ctaLabel": "메뉴 보기", "ctaHref": "#menu" } },
      "menu": { "id": "menu", "kind": "block", "componentId": "features/cards-grid", "assetIds": [], "factRefs": [], "props": { "title": "대표 메뉴", "items": [{ "title": "소금빵", "description": "버터 풍미" }] } },
      "contact": { "id": "contact", "kind": "block", "componentId": "contact/split-form", "assetIds": [], "factRefs": ["hours", "phone"], "props": { "title": "문의" } }
    },
    "assets": { "shop": { "id": "shop", "slotType": "real-required", "source": "empty", "path": null, "alt": "매장 전경", "previewOnly": false } },
    "forms": { "contactLink": { "type": "tel", "value": "02-555-0142" } }
  }
}
```

## Compose Blocker Triage

| Blocker Code | Saved Revision 1? | Fix |
|---|---|---|
| `TRUTH_PLACEHOLDER_TEXT`, `TRUTH_FACT_REF_MISSING` | Yes (preview blocked) | Clear placeholder (`TBD`, `TODO`, `lorem ipsum`, `example.com`, `010-0000-0000`, `홍길동`) or missing `factRefs` via `sitebrew_revise` |
| `TRUTH_UNVERIFIED_REAL_MEDIA`, `TRUTH_PRIVACY_POLICY_MISSING`, `TRUTH_MEDICAL_AD_RISK` | Yes (publish blocked) | Import owner `"user-file"`, add `/privacy` `legal: true` page, or remove prohibited clinic claims via `sitebrew_revise` |
| `INVALID_INPUT`, `INVALID_SITE_IR`, `CANDIDATE_DISTANCE`, `REVISION_CONFLICT` | No | Fix empty/malformed brief, fix `data.errors` IR paths, omit custom `deltas`, or use fresh project folder |
