# Brief shape · 브리프 입력 형식

`sitebrew_compose_candidates` takes `brief` (what the owner told you) and `contentCore` (what you wrote). Both are plain objects. Pass the owner's facts as they are. Sitebrew maps the common names, shows them in the site, and lists everything it did not use in `inputReport`.

사이트 주인이 말한 사실은 이름을 바꾸지 말고 그대로 넣는다. Sitebrew가 흔한 이름을 매핑해 사이트에 싣고, 쓰지 않은 항목은 `inputReport`에 알린다.

## Minimum

At least one of: a name, or content to show (hours, services, contact, about). An empty brief fails with `INVALID_INPUT`. No name means the site is called "Sitebrew" and `inputReport.warnings` says so.

## Fields

| Meaning | Names accepted (first present wins) |
|---|---|
| Name | `name`, `brandName`, `businessName`, `siteName`, `company`, `companyName`, `brand.name` |
| Language | `locale`, `language`, `lang` (`ko`, `en`, `ko-KR`, `Korean`, `영어`). Default `ko`. |
| Headline | `headline`, `tagline`, `slogan`, `title`, `oneLiner` |
| Sub line | `subheadline`, `lead`, `description`, `summary` |
| Button | `ctaLabel`, `cta`, `primaryAction`, `callToAction` (text, or `{ label, href }`) |
| Site type | `archetypePreset`, `archetype`, `siteType`, `businessType`, `type` |
| Site address | `siteUrl`, `website` (http or https) |
| Phone, email, address | `phone` `tel` `telephone` · `email` · `address` `location`; also inside `contact: {}` |
| Hours | `hours`, `openingHours`, `businessHours` (text, list, or `{ day: span }`) |
| Korean channels | `kakao` (a KakaoTalk channel address `https://pf.kakao.com/_xxxx` or `…/chat`) · `naverBooking` (`https://booking.naver.com/booking/<n>/bizes/<id>`) · `naverTalk` · `naverPlace` (a Naver Map share link). Copied by the owner, never guessed; a wrong shape is dropped with a warning |
| Business information | `representative` · `businessNumber` (10 digits, check digit verified) · `mailOrderNumber` (통신판매업 신고번호) · `hosting` · `sellsOnline` (true when the site takes orders or payments) |
| Search consoles | `googleVerification` · `naverVerification` (the ownership code from Google Search Console / Naver Search Advisor, or the whole meta tag) |
| Social links | `socials`, `social`, `links`: `{ instagram: "https://..." }` (https only) |
| About | `bio`, `about`, `story`, `mission` (text) |
| Item lists | `services`, `offerings`, `products`, `menu`, `features`, `programs`, `classes`, `projects`, `works`, `portfolio`, `team`, `staff`, `doctors`, `steps`, `process` |
| Plans | `plans`, `pricing`, `tiers` |
| Reviews | `testimonials`, `reviews`, `quotes` |
| FAQ | `faq`, `faqs` (`{ q, a }` or `{ question, answer }`) |
| Numbers | `stats`, `metrics` (`{ value, label }`) |
| Form wanted | `signup`, `waitlist`, `newsletter`, `subscribe`, `contactForm` |
| Form service | `formProvider` (`formspree`, `web3forms`, `cf-worker`, `launch-addon`), `formEndpoint` (https), `formAccessKey` (web3forms) |

Item lists take strings or objects. Item fields: `title/name/label`, `description/body/summary/bio`, `tag/role/position/category`, `price/duration/date/meta`, `href/url/link`. Any other list of objects becomes a plain cards section under its own name.

Context fields guide you but are not shown: `purpose`, `audience`, `targetAudience`, `tone`, `goal`, `mainAction`, `mood`, `style`, `keywords`, `notes`. They appear in `inputReport.contextOnly`. The owner's instructions and limits ("do not promise refunds") go into `notes` (or `constraints`, `limits`, `rules`, `avoid`; text or a list) word for word, on every call: the brief is read fresh each time, so a line left out of a later call is gone. They count as the owner's own words, so a page may state them plainly.

## Forms

Without `formEndpoint` the site has no form, only an email or phone link, and nothing is collected. `inputReport.forms.status` is `not-connected` and the warning says how to connect one. Tell the owner this plainly; never promise signups. With a form service the status is `connected`. The form collects an email and a message, and publishing then needs a privacy policy page (see below). `compile` returns `data.forms` with the same facts.

## Publish rules the gate checks

- A connected form needs a page with `legal: true` and a `/privacy` route (개인정보 보호법 제30조). Add it with an L1 patch: `addPages` then `addSections`. Sitebrew does not write the policy text.
- A clinic site (preset `clinic` or `medical`, or a clinic word in the name or page titles) must not show testimonials, before/after, comparisons or superlatives such as 최고, 1위, 100% (의료법 제56조 제2항). The gate lists each section and the law item. A clinic's own website needs no pre-review (의료법 제57조, 시행령 제24조), but the rules still apply.
- Clear banned wording blocks. Words that are only sometimes a claim (최고 기온, 100% 예약제) give a `MEDICAL_AD_CHECK` warning with the law item and block nothing. The check is not a legal review: omitted side-effect information (제2항 제7호), awards and endorsements (제14호) and unproven treatments (제1호) are not detected. Every clinic result carries `MEDICAL_AD_LIMITS` saying so; have the clinic read the site before publishing.
- An empty real-photo slot does not block publishing: the compiled site leaves it out and shows no placeholder. A slot filled with stock, AI or agent images still blocks, because it is not the owner's own photo.
- Blockers stop publishing and deploy_prepare, not previews.

## Explicit layout

`pages`, `sections`, `verifiedFacts`, `forms`, `assets` keep their Site IR meaning and always win. If you set `pages` or `sections`, lists are not placed for you and `inputReport.ignored` says so.

## inputReport

Returned in the result of `compose_candidates`.

- `mapped`: field → where it went.
- `contextOnly`: fields kept as guidance.
- `ignored`: `{ path, reason }` for everything not used (unknown fields, unknown item fields, duplicates).
- `warnings`: bad values (language code, link, email, phone), skipped items, missing name.

Tell the owner what is in `ignored` and `warnings`. Never claim a field is on the site when it is in `ignored`.

## Not invented

Nothing is made up. Missing hours or contact stay missing, and the truth gate blocks placeholders such as `TBD`, `lorem ipsum` and `example.com`.
