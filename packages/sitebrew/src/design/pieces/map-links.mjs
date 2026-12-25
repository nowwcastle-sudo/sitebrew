// <div data-sb-piece="map-links">: where to find the business on Naver Map and Kakao Map. A place link the owner copied from
// Naver Map wins; without one the owner's own address text is used as a map search (a search, never a claim that a place exists).
import { channelPlan } from '../../core/channels.mjs'

const LABEL = {
  ko: { 'naver-place': '네이버 지도에서 보기', 'naver-search': '네이버 지도에서 찾기', 'kakao-search': '카카오맵에서 찾기' },
  en: { 'naver-place': 'View on Naver Map', 'naver-search': 'Find on Naver Map', 'kakao-search': 'Find on Kakao Map' },
}

export const mapLinks = {
  name: 'map-links', hosts: ['div'],
  available(view) {
    const plan = channelPlan(view.verifiedFacts)
    if (plan.maps.length) return { available: true, shows: plan.maps.map(({ id }) => id), ...(plan.issues.some(({ fact }) => fact === 'naver-place') ? { notUsed: plan.issues.filter(({ fact }) => fact === 'naver-place') } : {}) }
    return { available: false, reason: 'the owner gave neither an address nor a Naver Map place link' }
  },
  build(node, view, locale) {
    const { maps } = channelPlan(view.verifiedFacts)
    if (!maps.length) return { ...node, attributes: { ...node.attributes, hidden: true }, children: [] }
    const label = LABEL[/^ko/i.test(locale ?? '') ? 'ko' : 'en']
    return { ...node, children: maps.map(({ id, url }) => ({ tag: 'a', children: [label[id]],
      attributes: { href: url, target: '_blank', rel: 'noopener noreferrer', 'data-sb-channel': id } })) }
  },
}
