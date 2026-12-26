// Brief normalizer: maps the fields people and agents naturally write (hours, services, staff, ...)
// onto the canonical Site IR inputs, and reports every field it did not use.
// Single responsibility: input shape only. No validation of the resulting IR, no file or network access.
import { FORM_PROVIDERS, HOW_TO_CONNECT_FORM, formEndpointProblem } from './form-status.mjs'
import { isRecord } from './ir.mjs'
import { parseBusinessNumber, parseKakaoChannel, parseNaverBooking, parseNaverPlace, parseNaverTalk, parsePlainFact, parseVerificationCode } from './channels.mjs'

// Canonical fields compose_candidates already understands. They always win over aliases.
export const CANONICAL_FIELDS = ['name', 'brandName', 'brand', 'headline', 'subheadline', 'ctaLabel', 'locale', 'locales',
  'siteUrl', 'archetypePreset', 'pages', 'sections', 'globals', 'verifiedFacts', 'sampleFactPaths', 'candidates',
  'selectedCandidate', 'customModules', 'forms', 'assets']

// One short description of the accepted shape. Shown in the compose_candidates tool description and in INVALID_INPUT.
// The long form lives in docs/guides/brief.md; test/brief.test.mjs keeps both in step with the alias tables below.
export const BRIEF_REFERENCE = 'name (or businessName, siteName, company); language/locale (ko, en, "Korean"); headline (tagline, slogan); ' +
  'subheadline (description, summary); cta (text or {label, href}); archetype; phone, email, address, hours (also under contact{}); ' +
  'signup/waitlist + formProvider and formEndpoint (no endpoint = no form, only a link); socials {platform: https url}; about (bio, story, mission); lists of items or strings: services, products, menu, team, staff, ' +
  'projects, steps, plans/pricing, testimonials, faq [{q,a}], stats; any other list of objects becomes a generic cards section. ' +
  'Context fields (purpose, audience, tone, goal, mood, keywords) guide the agent but are not shown. ' +
  'Fields that were not used are listed in inputReport.ignored. Full guide: docs/guides/brief.md.'

const SCALAR_ALIASES = {
  name: ['name', 'brandName', 'businessName', 'siteName', 'company', 'companyName'],
  locale: ['locale', 'language', 'lang'],
  headline: ['headline', 'tagline', 'slogan', 'title', 'oneLiner'],
  subheadline: ['subheadline', 'lead', 'description', 'summary'],
  ctaLabel: ['ctaLabel', 'cta', 'primaryAction', 'callToAction'],
  archetypePreset: ['archetypePreset', 'archetype', 'siteType', 'businessType', 'type'],
  siteUrl: ['siteUrl', 'website'],
}
const FACT_ALIASES = { phone: ['phone', 'tel', 'telephone'], email: ['email'], address: ['address', 'location'],
  hours: ['hours', 'openingHours', 'businessHours'], timezone: ['timezone', 'timeZone'],
  // Korean contact channels and business information. Each is checked below; a value that does not fit is reported, never used.
  'naver-booking': ['naverBooking', 'naverReservation'], 'naver-place': ['naverPlace', 'naverMap'], 'naver-talk': ['naverTalk', 'talkTalk'],
  representative: ['representative', 'ceo'], 'business-number': ['businessNumber', 'businessRegistrationNumber'],
  'mail-order-number': ['mailOrderNumber', 'mailOrderRegistration'], hosting: ['hosting', 'hostingProvider'], 'sells-online': ['sellsOnline'],
  // Search console ownership codes (Google Search Console, Naver Search Advisor).
  'google-verification': ['googleVerification', 'googleSiteVerification'], 'naver-verification': ['naverVerification', 'naverSiteVerification'] }
const ABOUT_ALIASES = ['bio', 'about', 'story', 'mission']
const CONTEXT_ONLY = ['purpose', 'audience', 'customers', 'targetAudience', 'tone', 'goal', 'mainAction', 'mood', 'style', 'keywords', 'notes',
  'constraints', 'limits', 'rules', 'restrictions', 'avoid', 'instructions']
const SOCIAL_ALIASES = ['socials', 'social', 'links']
const SOCIAL_PLATFORMS = ['instagram', 'facebook', 'youtube', 'tiktok', 'threads', 'kakao', 'naverBlog', 'twitter', 'x']
// The owner's instructions and limits ("do not promise refunds") are their words too, whichever field name the agent used.
const OWNER_WORDS = ['purpose', 'audience', 'customers', 'targetAudience', 'goal', 'mainAction', 'notes',
  'constraints', 'limits', 'rules', 'restrictions', 'avoid', 'instructions']
const FORM_WANTED = ['signup', 'waitlist', 'newsletter', 'subscribe', 'contactForm']
const FORM_FIELDS = ['formProvider', 'formEndpoint', 'formAccessKey']

// Collection fields -> section kind. Listed in render order.
const COLLECTIONS = [
  ['cards', ['services', 'offerings', 'products', 'menu', 'features', 'programs', 'classes', 'projects', 'works', 'portfolio',
    'team', 'staff', 'doctors', 'steps', 'process']],
  ['plans', ['plans', 'pricing', 'tiers']],
  ['quotes', ['testimonials', 'reviews', 'quotes']],
  ['faqs', ['faq', 'faqs']],
  ['metrics', ['stats', 'metrics']],
]
const LABELS = {
  ko: { services: '서비스', offerings: '서비스', products: '제품', menu: '메뉴', features: '특징', programs: '프로그램', classes: '수업',
    projects: '프로젝트', works: '작업', portfolio: '포트폴리오', team: '팀', staff: '스태프', doctors: '의료진', steps: '진행 방식',
    process: '진행 방식', plans: '요금제', pricing: '요금제', tiers: '요금제', testimonials: '후기', reviews: '후기', quotes: '후기',
    faq: '자주 묻는 질문', faqs: '자주 묻는 질문', stats: '숫자로 보기', metrics: '숫자로 보기', about: '소개', contact: '문의' },
  en: { services: 'Services', offerings: 'Services', products: 'Products', menu: 'Menu', features: 'Features', programs: 'Programs',
    classes: 'Classes', projects: 'Projects', works: 'Work', portfolio: 'Portfolio', team: 'Team', staff: 'Staff', doctors: 'Doctors',
    steps: 'How it works', process: 'How it works', plans: 'Plans', pricing: 'Pricing', tiers: 'Plans', testimonials: 'Testimonials',
    reviews: 'Reviews', quotes: 'Testimonials', faq: 'FAQ', faqs: 'FAQ', stats: 'In numbers', metrics: 'In numbers', about: 'About',
    contact: 'Contact' },
}
const LANGUAGE_NAMES = { korean: 'ko', 한국어: 'ko', kr: 'ko', english: 'en', 영어: 'en', japanese: 'ja', 일본어: 'ja',
  chinese: 'zh', 중국어: 'zh' }
const SAFE_HREF = /^(?:\/(?!\/)|#|https:\/\/|mailto:|tel:)\S*$/
const EMAIL = /^[^@\s:/?#%&]+@[^@\s:/?#%&]+\.[^@\s:/?#%&]+$/
const PHONE = /^\+?[\d(). -]*\d[\d(). -]*$/

const text = (value) => typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
const firstKey = (source, keys) => keys.find((key) => source[key] !== undefined && source[key] !== null)
const slug = (key) => key.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section'
const humanize = (key) => key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase())

function pick(item, keys) {
  const key = keys.find((name) => text(item[name]) !== '')
  return key === undefined ? undefined : { key, value: text(item[key]) }
}

// One list item -> { fields, used keys }. Strings become titles; unknown keys are reported by the caller.
function normalizeItem(item, spec) {
  if (typeof item === 'string' || typeof item === 'number') return text(item) ? { out: { [spec.string]: text(item) }, used: [] } : undefined
  if (!isRecord(item)) return undefined
  const out = {}
  const used = []
  for (const [target, keys] of Object.entries(spec.fields)) {
    const hit = pick(item, keys)
    if (hit) { out[target] = hit.value; used.push(hit.key) }
  }
  if (spec.list && Array.isArray(item[spec.list])) {
    out[spec.list] = item[spec.list].map(text).filter(Boolean)
    used.push(spec.list)
  }
  if (spec.flag) {
    const key = spec.flag.find((name) => typeof item[name] === 'boolean')
    if (key) { out.featured = item[key]; used.push(key) }
  }
  return Object.keys(out).length === 0 ? undefined : { out, used }
}

const ITEM_SPECS = {
  cards: { string: 'title', fields: {
    title: ['title', 'name', 'label', 'service', 'item'],
    description: ['description', 'body', 'summary', 'bio', 'detail', 'details'],
    eyebrow: ['tag', 'eyebrow', 'role', 'position', 'category'],
    meta: ['meta', 'price', 'duration', 'date', 'year', 'hours'],
    href: ['href', 'url', 'link'] } },
  plans: { string: 'title', list: 'features', flag: ['featured', 'recommended'], fields: {
    title: ['title', 'name', 'label'], price: ['price', 'amount'], description: ['description', 'body', 'summary'],
    href: ['href', 'url', 'link'] } },
  quotes: { string: 'quote', fields: { quote: ['quote', 'text', 'content', 'review', 'comment'],
    author: ['author', 'name', 'customer'], role: ['role', 'title', 'company'] } },
  faqs: { fields: { question: ['question', 'q', 'title'], answer: ['answer', 'a', 'body'] } },
  metrics: { fields: { value: ['value', 'amount', 'number'], label: ['label', 'title', 'name'], note: ['note', 'body', 'description'] } },
}
const REQUIRED = { faqs: ['question', 'answer'], metrics: ['value', 'label'] }
const PROP_NAME = { cards: 'items', plans: 'plans', quotes: 'testimonials', faqs: 'faqs', metrics: 'metrics' }
const COMPONENT = { cards: 'features/cards-grid', plans: 'pricing/tier-matrix', quotes: 'social-proof/editorial-quote',
  faqs: 'faq/split-accordion', metrics: 'stats/metric-strip' }

function normalizeLocale(value) {
  const raw = text(value)
  if (!raw) return undefined
  const named = LANGUAGE_NAMES[raw.toLowerCase()]
  if (named) return named
  const match = /^([a-z]{2,3})(?:[-_][A-Za-z0-9]{2,8})*$/i.exec(raw)
  return match ? match[1].toLowerCase() : undefined
}

function hoursText(value) {
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(' / ')
  if (isRecord(value)) return Object.entries(value).map(([day, span]) => text(span) && `${day} ${text(span)}`).filter(Boolean).join(' / ')
  return ''
}

/**
 * normalizeBrief({ brief, contentCore }) -> { brief, contentCore, report }
 * Explicit canonical fields are never overwritten. Aliases fill only fields that are still absent.
 */
export function normalizeBrief({ brief = {}, contentCore = {} } = {}) {
  const report = { used: [], mapped: [], contextOnly: [], ignored: [], warnings: [], sections: [] }
  const source = { ...brief, ...contentCore }
  const handled = new Set()
  const mark = (key) => handled.add(key)
  const out = { ...brief }
  const outCore = { ...contentCore }
  const has = (key) => brief[key] !== undefined || contentCore[key] !== undefined
  const set = (key, value, from) => {
    out[key] = value
    report.mapped.push({ from, to: key })
  }

  for (const key of CANONICAL_FIELDS) if (source[key] !== undefined) { report.used.push(key); mark(key) }
  if (isRecord(source.brand) && source.brand.name !== undefined) report.used.push('brand.name')

  // Scalars. Every alias present is accepted; the first one wins and the others are reported as ignored.
  const brandName = isRecord(source.brand) ? source.brand.name : undefined
  for (const [field, aliases] of Object.entries(SCALAR_ALIASES)) {
    const present = aliases.filter((key) => source[key] !== undefined && source[key] !== null)
    const explicit = field === 'name' ? has('name') || has('brandName') || brandName !== undefined : has(field)
    let taken = explicit
    for (const key of present) {
      mark(key)
      if (explicit && (key === field || (field === 'name' && key === 'brandName'))) continue
      if (taken) { report.ignored.push({ path: key, reason: `${field} is already set.` }); continue }
      let value = source[key]
      if (field === 'ctaLabel' && isRecord(value)) {
        const label = text(value.label ?? value.text)
        if (value.href !== undefined) {
          if (SAFE_HREF.test(text(value.href))) { out.ctaHref = text(value.href); report.mapped.push({ from: `${key}.href`, to: 'ctaHref' }) }
          else report.warnings.push(`${key}.href was not used because it is not a relative, https, mailto or tel link.`)
        }
        value = label
      }
      if (field === 'locale') {
        const locale = normalizeLocale(value)
        if (!locale) { report.warnings.push(`${key} "${text(value)}" is not a language. Use a code such as ko or en. Default ko is kept.`); continue }
        value = locale
      }
      if (field === 'archetypePreset') value = text(value).toLowerCase()
      if (field === 'siteUrl') {
        let ok = false
        try { ok = /^https?:$/.test(new URL(text(value)).protocol) } catch { ok = false }
        if (!ok) { report.warnings.push(`${key} was not used because it is not an http(s) URL.`); continue }
      }
      if (typeof value !== 'string' && typeof value !== 'number') { report.warnings.push(`${key} was not used because it is not text.`); continue }
      if (!text(value)) continue
      set(field, text(value), key)
      taken = true
    }
  }
  const locale = out.locale ?? contentCore.locale ?? 'ko'
  const labels = LABELS[String(locale).toLowerCase().startsWith('en') ? 'en' : 'ko']

  // Facts. Only strings are stored; nothing is invented.
  const facts = { ...brief.verifiedFacts, ...contentCore.verifiedFacts }
  const contact = isRecord(source.contact) ? source.contact : {}
  if (source.contact !== undefined) mark('contact')
  if (source.contact !== undefined && !isRecord(source.contact)) report.warnings.push('contact must be an object like { phone, email, address }. It was not used.')
  const addFact = (name, value, from) => {
    if (!value) return
    if (facts[name] !== undefined) { report.ignored.push({ path: from, reason: `verifiedFacts.${name} is already set.` }); return }
    facts[name] = value
    report.mapped.push({ from, to: `verifiedFacts.${name}` })
  }
  for (const [fact, aliases] of Object.entries(FACT_ALIASES)) {
    for (const [owner, bag, prefix] of [[source, source, ''], [contact, contact, 'contact.']]) {
      const key = firstKey(owner, aliases)
      if (key === undefined) continue
      if (owner === source) mark(key)
      const raw = bag[key]
      addFact(fact, fact === 'hours' ? hoursText(raw) : fact === 'sells-online' ? (raw === true ? 'yes' : raw === false ? '' : text(raw)) : text(raw), prefix + key)
    }
  }
  for (const key of Object.keys(contact)) {
    if (!Object.values(FACT_ALIASES).flat().includes(key)) report.ignored.push({ path: `contact.${key}`, reason: 'Only phone, email, address and hours are read from contact.' })
  }
  const socialKey = firstKey(source, SOCIAL_ALIASES)
  if (socialKey !== undefined) {
    mark(socialKey)
    if (isRecord(source[socialKey])) {
      for (const [platform, url] of Object.entries(source[socialKey])) {
        if (/^https:\/\/\S+$/.test(text(url))) addFact(`social-${slug(platform)}`, text(url), `${socialKey}.${platform}`)
        else report.warnings.push(`${socialKey}.${platform} was not used because it is not an https URL.`)
      }
    } else report.warnings.push(`${socialKey} must be an object like { instagram: "https://..." }. It was not used.`)
  }
  // A signup or contact form. It works only when a provider endpoint is given; otherwise say so instead of drawing a dead form.
  const wantsForm = FORM_WANTED.filter((key) => source[key] !== undefined && source[key] !== false)
  for (const key of [...FORM_WANTED, ...FORM_FIELDS]) if (source[key] !== undefined) mark(key)
  let submitForm
  if (source.formEndpoint !== undefined || source.formAccessKey !== undefined) {
    const provider = text(source.formProvider) || (source.formAccessKey !== undefined ? 'web3forms' : 'formspree')
    const candidate = { provider, enabled: true, ...(text(source.formEndpoint) ? { endpoint: text(source.formEndpoint) } : {}),
      ...(text(source.formAccessKey) ? { accessKey: text(source.formAccessKey) } : {}) }
    if (!FORM_PROVIDERS.includes(provider)) report.warnings.push(`formProvider "${provider}" is not one of ${FORM_PROVIDERS.join(', ')}. The form was not connected.`)
    else if (candidate.endpoint && !/^https:\/\/[^\s\\]+$/i.test(candidate.endpoint)) report.warnings.push('formEndpoint must be an https URL. The form was not connected.')
    else if (formEndpointProblem(candidate)) report.warnings.push(formEndpointProblem(candidate) + ' The form was not connected.')
    else { submitForm = candidate; report.mapped.push({ from: 'formProvider, formEndpoint', to: 'forms.submitForm' }) }
  }
  const hasSubmit = submitForm !== undefined || (isRecord(source.forms) && source.forms.submitForm?.enabled === true)
  report.forms = hasSubmit ? { wanted: wantsForm.length > 0, status: 'connected' }
    : wantsForm.length > 0 ? { wanted: true, status: 'not-connected', howToConnect: HOW_TO_CONNECT_FORM } : { wanted: false, status: 'not-requested' }
  if (report.forms.status === 'not-connected') {
    report.warnings.push(`The brief asks for a form (${wantsForm.join(', ')}) but no form service is connected, so the site shows only an email or phone link and collects nothing. ` + HOW_TO_CONNECT_FORM)
  }
  const contactLink = !isRecord(source.forms) || source.forms.contactLink === undefined
    ? (EMAIL.test(facts.email ?? '') ? { type: 'mailto', value: facts.email } : PHONE.test(facts.phone ?? '') ? { type: 'tel', value: facts.phone } : undefined)
    : undefined
  if (facts.email && !EMAIL.test(facts.email)) report.warnings.push('email does not look like an address, so no contact link was made.')
  if (facts.phone && !PHONE.test(facts.phone)) report.warnings.push('phone has characters other than digits, spaces, dots, dashes and +, so no tel link was made.')

  // Context that guides the agent but does not render. What the owner said in their own words (the main action, the purpose,
  // who comes) is also kept as a fact named context-<field>, so a page that repeats it is repeating the owner, not inventing.
  for (const key of CONTEXT_ONLY) {
    if (source[key] === undefined) continue
    mark(key)
    report.contextOnly.push(key)
    const said = Array.isArray(source[key]) ? source[key].map(text).filter(Boolean).join(' ') : text(source[key])
    if (OWNER_WORDS.includes(key) && said) facts['context-' + key] = said
  }
  // A social account given on its own: instagram: "@name" or a link.
  for (const platform of SOCIAL_PLATFORMS) {
    const value = source[platform]
    if (value === undefined) continue
    mark(platform)
    if (typeof value === 'string' && text(value) && facts['social-' + platform] === undefined) addFact('social-' + platform, text(value), platform)
    else if (typeof value !== 'string') report.warnings.push(`${platform} must be a link or @name text. It was not used.`)
  }

  // Channel links and business facts: a value that does not fit its shape is dropped with the reason and where to copy it from.
  const shapes = { 'google-verification': parseVerificationCode, 'naver-verification': parseVerificationCode, 'naver-booking': parseNaverBooking, 'naver-place': parseNaverPlace, 'naver-talk': parseNaverTalk, 'business-number': parseBusinessNumber,
    representative: (value) => parsePlainFact(value), hosting: (value) => parsePlainFact(value), 'mail-order-number': (value) => parsePlainFact(value, { max: 40, needsDigit: true }) }
  for (const [name, parse] of Object.entries(shapes)) {
    if (facts[name] === undefined) continue
    const result = parse(facts[name])
    if (result.ok) { if (result.code) facts[name] = result.code; continue }
    report.warnings.push(`${name} was not used: ${result.problem} ${result.howTo}`.trim())
    delete facts[name]
  }
  if (facts['social-kakao'] !== undefined) {
    const result = parseKakaoChannel(facts['social-kakao'])
    if (!result.ok) report.warnings.push(`kakao is kept as a link but is not a Kakao Talk Channel address, so no KakaoTalk button is made: ${result.howTo}`)
  }

  // Content sections. An explicit pages or sections field means the author lays out the site: do not add to it.
  const explicitLayout = has('pages') || has('sections')
  const sections = {}
  const order = []
  const addSection = (id, componentId, props, factRefs = []) => {
    let unique = id
    for (let i = 2; sections[unique] || unique === 'hero'; i++) unique = `${id}-${i}`
    sections[unique] = { id: unique, kind: 'block', componentId, props, assetIds: [], factRefs }
    order.push(unique)
    report.sections.push(unique)
    return unique
  }
  const collect = (key, kind, known) => {
    mark(key)
    const value = source[key]
    if (!Array.isArray(value)) { report.warnings.push(`${key} must be a list. It was not used.`); return }
    const spec = ITEM_SPECS[kind]
    const items = []
    value.forEach((raw, index) => {
      const normalized = normalizeItem(raw, spec)
      if (!normalized || (REQUIRED[kind] ?? []).some((field) => !normalized.out[field])) {
        report.warnings.push(`${key}[${index}] was skipped because it has no ${(REQUIRED[kind] ?? ['title']).join(' and ')}.`)
        return
      }
      if (normalized.out.href && !SAFE_HREF.test(normalized.out.href)) {
        report.warnings.push(`${key}[${index}] link was dropped because it is not a relative, https, mailto or tel link.`)
        delete normalized.out.href
      }
      if (isRecord(raw)) for (const field of Object.keys(raw)) if (!normalized.used.includes(field)) report.ignored.push({ path: `${key}[${index}].${field}`, reason: 'Unknown item field.' })
      items.push(normalized.out)
    })
    if (items.length === 0) return
    const title = labels[key] ?? humanize(key)
    const id = addSection(slug(key), COMPONENT[kind], { title, [PROP_NAME[kind]]: items })
    report.mapped.push({ from: key, to: `sections.${id}`, note: explicitLayout ? 'available to bind; add its id to a page\'s sectionIds to show it' : known ? undefined : 'generic list' })
  }
  for (const [kind, keys] of COLLECTIONS) for (const key of keys) if (source[key] !== undefined) collect(key, kind, true)
  for (const [key, value] of Object.entries(source)) {
    if (handled.has(key) || key === 'ctaHref') continue
    if (Array.isArray(value) && value.length > 0 && value.every((item) => isRecord(item) || typeof item === 'string')) collect(key, 'cards', false)
  }

  const aboutKey = firstKey(source, ABOUT_ALIASES)
  if (aboutKey !== undefined) {
    mark(aboutKey)
    const body = text(source[aboutKey])
    if (!body) report.warnings.push(`${aboutKey} must be text. It was not used.`)
    else { const id = addSection('about', 'content/editorial', { title: labels.about, body }); report.mapped.push({ from: aboutKey, to: `sections.${id}`, note: explicitLayout ? 'available to bind' : undefined }) }
  }
  const factRefs = ['phone', 'email', 'address', 'hours'].filter((name) => facts[name] !== undefined)
  if (!explicitLayout && (factRefs.length > 0 || hasSubmit || wantsForm.length > 0)) {
    const id = addSection('contact', 'contact/split-form', { title: labels.contact }, factRefs)
    report.mapped.push({ from: factRefs.join(', ') || 'form', to: `sections.${id}` })
  }

  for (const key of Object.keys(source)) {
    if (!handled.has(key)) report.ignored.push({ path: key, reason: 'Unknown field. Not used.' })
  }

  // Assemble. Pages are generated only when something beyond the hero exists, so plain briefs stay as before.
  if (Object.keys(facts).length > 0) out.verifiedFacts = facts
  if (contactLink || submitForm) out.forms = { ...brief.forms, ...(contactLink ? { contactLink } : {}), ...(submitForm ? { submitForm } : {}) }
  if (explicitLayout) {
    // The author laid the site out; the owner's lists are still placed as sections they can bind to, but no page is added.
    const taken = { ...outCore.sections, ...brief.sections }
    const extra = Object.fromEntries(Object.entries(sections).filter(([id]) => !taken[id]))
    if (Object.keys(extra).length) out.sections = { ...extra, ...brief.sections }
  } else if (order.length > 0) {
    const home = { id: 'home', route: '/', title: text(out.name ?? out.brandName ?? brandName) || 'Sitebrew', sectionIds: ['hero', ...order] }
    if (out.subheadline) home.description = out.subheadline
    out.pages = [home]
    out.sections = { ...brief.sections, hero: { id: 'hero', kind: 'block', componentId: 'hero', assetIds: [], factRefs: [],
      props: Object.fromEntries(['headline', 'subheadline', 'ctaLabel', 'ctaHref'].map((k) => [k, outCore[k] ?? out[k]]).filter(([, v]) => v !== undefined)) },
    ...sections }
  }
  // Hero text fields travel in the brief; contentCore keeps priority through composeSiteIRFromBrief's merge.
  const hasName = [out.name, out.brandName, brandName, outCore.name, outCore.brandName].some((v) => text(v))
  const meaningful = report.mapped.length > 0 || report.used.some((key) => !['locale', 'locales', 'sampleFactPaths'].includes(key))
  report.empty = !hasName && !meaningful
  if (!hasName && meaningful) report.warnings.push('No name was given, so the site is called "Sitebrew". Add name (or brand.name).')
  report.ignored = report.ignored.filter((entry, index, all) => all.findIndex((other) => other.path === entry.path) === index)
  return { brief: out, contentCore: outCore, report }
}
