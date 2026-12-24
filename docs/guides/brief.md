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
| Social links | `socials`, `social`, `links`: `{ instagram: "https://..." }` (https only) |
| About | `bio`, `about`, `story`, `mission` (text) |
| Item lists | `services`, `offerings`, `products`, `menu`, `features`, `programs`, `classes`, `projects`, `works`, `portfolio`, `team`, `staff`, `doctors`, `steps`, `process` |
| Plans | `plans`, `pricing`, `tiers` |
| Reviews | `testimonials`, `reviews`, `quotes` |
| FAQ | `faq`, `faqs` (`{ q, a }` or `{ question, answer }`) |
| Numbers | `stats`, `metrics` (`{ value, label }`) |

Item lists take strings or objects. Item fields: `title/name/label`, `description/body/summary/bio`, `tag/role/position/category`, `price/duration/date/meta`, `href/url/link`. Any other list of objects becomes a plain cards section under its own name.

Context fields guide you but are not shown: `purpose`, `audience`, `targetAudience`, `tone`, `goal`, `mainAction`, `mood`, `style`, `keywords`, `notes`. They appear in `inputReport.contextOnly`.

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
