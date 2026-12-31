import { tradeProfile } from '../core/trade.mjs'
import { prepareDesign } from '../design/index.mjs'
import { CANDIDATE_IDS, resolveCandidate } from '../core/ir.mjs'
import { errorWithCode } from '../core/project.mjs'
import { WIDGET_REGISTRY } from '../core/grammar.mjs'
import { normalizeL2Tree } from '../core/l2-markup.mjs'
import { resolveDesignTokens, resolveLayoutSkeleton } from '../core/tokens.mjs'
import { localizedRoute, routeAlternates } from './og-i18n.mjs'
import { studioStrings } from '../studio/i18n.mjs'

const callLinkOf = (phone) => typeof phone === 'string' && /^\+?[\d\s().-]{6,24}$/.test(phone.trim())
  ? { href: 'tel:' + phone.replace(/[^\d+]/g, ''), label: phone.trim() } : null

export function buildRenderDocument(view, route = '/', { locale = view.locale, includeAlternates = false, includeEmptyMedia = false, markProposals = false } = {}) {
  const page = view.pages.find((item) => item.route === route)
  if (!page) throw errorWithCode('INVALID_ROUTE', 'The route is missing from the site.')
  const localize = (path) => localizedRoute(path, locale, view.locale)
  const tokens = resolveDesignTokens(view)
  const section = (id) => {
    const { componentId, kind, props, assetIds, factRefs, hidden, topologyId, topologyOverride } = view.sections[id]
    const assets = assetIds.map((key) => view.assets[key]).filter(({ source }) => includeEmptyMedia || source !== 'empty')
    const facts = Object.fromEntries(factRefs
      .filter((key) => Object.hasOwn(view.verifiedFacts, key) && view.verifiedFacts[key] != null)
      .map((key) => [key, view.verifiedFacts[key]]))
    const custom = kind === 'l2-custom' && view.customModules?.find((module) => module.id === componentId && module.sectionId === id)
    const linkFields = ['ctaHref', 'secondaryCtaHref'].filter((key) =>
      locale !== view.locale && view.pages.some(({ route }) => route === props[key]))
    const copy = linkFields.length ? { ...props, ...Object.fromEntries(linkFields.map((key) => [key, localize(props[key])])) } : props
    return { id, componentId, kind, props: copy, facts,
      ...(hidden === undefined ? {} : { hidden }), ...(topologyId ? { topologyId } : {}),
      ...(topologyOverride ? { topologyOverride } : {}),
      ...(assetIds.length && !assets.length ? { omitMediaLayout: true } : {}),
      assets,
      ...(custom?.tree ? { custom: normalizeL2Tree(custom.tree) } : {}),
      ...(kind === 'widget' && Object.hasOwn(WIDGET_REGISTRY, componentId) ? { widget: componentId } : {}) }
  }
  const sections = page.sectionIds.map(section)
  const contactPage = view.pages.find((item) => item.route === '/contact') ?? view.pages[0]
  const contact = view.forms.contactLink
  const submit = page.id === contactPage.id ? view.forms.submitForm : undefined
  const ko = /^ko(?:-|$)/i.test(locale)
  const mediaLabels = includeEmptyMedia ? studioStrings(locale) : null
  const contactLink = contact ? { href: contact.type + ':' + contact.value.replace(/^(mailto|tel):/i, ''),
    label: contact.type === 'mailto' ? (ko ? '메일 보내기' : 'Email us')
      : contact.type === 'tel' ? (ko ? '전화하기' : 'Call us') : (ko ? '문의하기' : 'Contact us') } : null
  return {
    candidateId: view.candidateId, locale, brandName: view.brand.name,
    recipeId: tokens.recipeId, layoutSkeleton: resolveLayoutSkeleton(view, tokens), axes: tokens.axes,
    ...(view.heroTopology ? { heroTopology: view.heroTopology } : {}), ...(tradeProfile(view.trade) ? { heroMotif: tradeProfile(view.trade).motif } : {}), callLink: callLinkOf(view.verifiedFacts?.phone),
    ...(view.trade ? { trade: view.trade } : {}),
    ...(/Brush|Sacramento|Dongle|yangjin/i.test(Object.values(tokens.fonts ?? {}).join(' ')) ? { scriptDisplay: true } : {}),
    ...(['care', 'wellness', 'food', 'professional'].includes(view.trade) &&
      /Black Han|Gasoek|Dela Gothic|Bagel|Cherry Bomb|Titan|Shrikhand|Londrina|Do Hyeon|Boogaloo|Arial Black/i.test(
        [tokens.fonts?.display, tokens.fonts?.displayKo].join(' ')) ? { heavyDisplay: true } : {}), mode: tokens.mode, ...(view.design ? { design: prepareDesign(view, route, { markProposals, locale }) } : {}),
    designMeta: { recipeName: tokens.recipeName, mood: tokens.mood, colorLogic: tokens.colorLogic, motion: tokens.motion },
    page: locale === view.locale ? page : { ...page, route: localize(route) },
    ...(includeAlternates ? { alternates: routeAlternates(route, view) } : {}),
    header: section(view.globals.headerSectionId), footer: section(view.globals.footerSectionId), sections,
    navLinks: view.globals.navRoutes.map((path) => ({
      route: localize(path), label: view.pages.find((item) => item.route === path).title, active: path === route,
    })),
    contactLink: page.id === contactPage.id ? contactLink : null,
    footerContactLink: contactLink,
    submitForm: submit?.enabled ? {
      provider: submit.provider, endpoint: submit.endpoint ?? (submit.provider === 'web3forms' && submit.accessKey
        ? 'https://api.web3forms.com/submit' : null),
      ...(submit.accessKey ? { accessKey: submit.accessKey } : {}),
      emailLabel: ko ? '이메일' : 'Email', messageLabel: ko ? '문의 내용' : 'Message',
      submitLabel: ko ? '보내기' : 'Send',
      status: ko ? { pending: '보내는 중', success: '보냈습니다', error: '전송에 실패했습니다' }
        : { pending: 'Sending', success: 'Message sent', error: 'Could not send your message' },
    } : null,
    labels: { nav: ko ? '주 메뉴' : 'Main navigation', ...(mediaLabels ? { emptyMedia: {
      'real-required': { caption: mediaLabels.realEmpty, button: mediaLabels.realGuide },
      decorative: { caption: mediaLabels.ambientEmpty, button: mediaLabels.ambientGuide },
    } } : {}) },
  }
}

export function computeDeltaMetrics(ir) {
  const { candidates = {}, selectedCandidate: _selected, ...core } = ir
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value))
  const coreBytes = bytes(core)
  const naiveTripleBytes = bytes(CANDIDATE_IDS.map((id) => ({ ...core, ...resolveCandidate(ir, id) })))
  const deltaBytes = bytes(candidates)
  return { coreBytes, naiveTripleBytes, deltaBytes, ratio: deltaBytes / naiveTripleBytes }
}
