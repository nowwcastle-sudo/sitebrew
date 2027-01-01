# Brief Input Schema & Publish Rules (`docs/guides/brief.md`)

`sitebrew_compose_candidates` accepts `brief` (raw owner facts, passed verbatim) and `contentCore` (explicit IR overrides). Minimum input: at least one name or business content field (empty input fails with `INVALID_INPUT`). Every call returns `inputReport`.

## Accepted `brief` Field Aliases (First Present Wins)

| Domain Slot | Accepted Keys (`brief`) | Value Contract |
|---|---|---|
| Brand name | `name`, `brandName`, `businessName`, `siteName`, `company`, `companyName`, `brand.name` | String (defaults to `"Sitebrew"` with warning if omitted) |
| Language | `locale`, `language`, `lang` | `ko`, `en`, `ko-KR`, `Korean`, `영어` (default `ko`) |
| Hero copy | `headline`, `tagline`, `slogan`, `title`, `oneLiner` · `subheadline`, `lead`, `description`, `summary` | Plain strings |
| Primary CTA | `ctaLabel`, `cta`, `primaryAction`, `callToAction` | String or `{ label, href }` |
| Archetype & URL | `archetypePreset`, `archetype`, `siteType`, `businessType`, `type` · `siteUrl`, `website` | Archetype token · `http(s)://` URL |
| Contact facts | `phone`, `tel`, `telephone` · `email` · `address`, `location` (top-level or inside `contact: {}`) | Plain owner strings; never invented |
| Operating hours | `hours`, `openingHours`, `businessHours` · `timezone` | String (`/` separated), array, or `{ day: span }` · IANA zone |
| Korean channels | `kakao`, `naverBooking`, `naverTalk`, `naverPlace` | Owner-copied `pf.kakao.com/_x`, `booking.naver.com/...`, `talk.naver.com/...`, `naver.me/...` |
| Business registry | `representative`, `businessNumber`, `mailOrderNumber`, `hosting`, `sellsOnline` | 10-digit checksummed `businessNumber`; `sellsOnline: true` enforces e-commerce disclosures |
| Search consoles | `googleVerification`, `naverVerification` | Verification token or full `<meta>` tag |
| Social & about | `socials`, `social`, `links` (`{ instagram: "https://..." }`) · `bio`, `about`, `story`, `mission` | HTTPS map · prose text |
| Item collections | `services`, `offerings`, `products`, `menu`, `features`, `programs`, `classes`, `projects`, `works`, `portfolio`, `team`, `staff`, `doctors`, `steps`, `process` | Strings or `{ title/name/label, description/body/summary/bio, tag/role/position/category, price/duration/date/meta, href/url/link }` |
| Structured blocks | `plans`, `pricing`, `tiers` · `testimonials`, `reviews`, `quotes` · `faq`, `faqs` (`{q,a}`) · `stats`, `metrics` (`{value,label}`) | Mapped to dedicated IR sections unless explicit `pages`/`sections` override |
| Form intent & host | `signup`, `waitlist`, `newsletter`, `subscribe`, `contactForm` · `formProvider`, `formEndpoint`, `formAccessKey` | `formProvider`: `formspree`, `web3forms`, `cf-worker`, `launch-addon` + HTTPS `formEndpoint` |
| Guidance & limits | `purpose`, `audience`, `targetAudience`, `tone`, `goal`, `mainAction`, `mood`, `style`, `keywords` · `notes`, `constraints`, `limits`, `rules`, `avoid` | Recorded in `inputReport.contextOnly`; `notes`/`constraints`/`limits` become owner-authorized limit statements (include on every call) |

## `inputReport`, Forms & Truth Gate Rules (`❌ -> ✅`)

- `inputReport` fields: `mapped` (field -> target), `contextOnly` (non-public guidance), `ignored` (`{ path, reason }` unused keys), `warnings` (dropped malformed links/codes). Always report `ignored` and `warnings` honestly.
- **Form Delivery**: Without `formEndpoint`, `inputReport.forms.status` is `"not-connected"` (`"mail-app"` on designed `<form data-sb-form="contact">`); with `formEndpoint`, status is `"connected"`.
- **Privacy Policy (`개인정보 보호법 제30조`)**: Connected `submitForm` blocks external publish (`TRUTH_PRIVACY_POLICY_MISSING`) until a `legal: true` page at `/privacy` holds owner-supplied policy text.
- **Clinic Ad Rules (`의료법 제56조 제2항`, `제57조`)**: Clinic sites block on patient reviews, before/after, comparisons, or superlatives (`최고`, `1위`, `100%` -> `TRUTH_MEDICAL_AD_RISK`); check `MEDICAL_AD_CHECK` / `MEDICAL_AD_LIMITS`.
- ❌ Filling empty `real-required` photo slots with stock/AI images or placeholders (`TBD`, `lorem ipsum`, `example.com`) -> ✅ Leave missing photos empty (omitted cleanly at compile) and leave missing facts blank.
