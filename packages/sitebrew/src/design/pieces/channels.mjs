// <div data-sb-piece="channels">: the owner's own Kakao Talk channel, Naver booking and Naver Talk Talk links as plain buttons.
// Sitebrew writes the links and the words from the owner's facts (see core/channels.mjs). No script, no app key, no widget:
// a link either exists because the owner gave it, or no button is drawn. With none at all the host stays hidden.
import { channelPlan } from '../../core/channels.mjs'

const LABEL = {
  ko: { 'kakao-chat': '카카오톡으로 문의', 'kakao-home': '카카오톡 채널 보기', 'naver-booking': '네이버 예약', 'naver-talk': '네이버 톡톡 문의' },
  en: { 'kakao-chat': 'Message on KakaoTalk', 'kakao-home': 'KakaoTalk channel', 'naver-booking': 'Book on Naver', 'naver-talk': 'Chat on Naver Talk Talk' },
}
export const channelLabels = (locale) => LABEL[/^ko/i.test(locale ?? '') ? 'ko' : 'en']

export const channels = {
  name: 'channels', hosts: ['div'],
  available(view) {
    const plan = channelPlan(view.verifiedFacts)
    if (plan.channels.length) return { available: true, shows: plan.channels.map(({ id }) => id), ...(plan.issues.length ? { notUsed: plan.issues } : {}) }
    return { available: false, reason: plan.issues.length ? 'a channel link was given but cannot be used: ' + plan.issues.map(({ fact, problem }) => `${fact}: ${problem}`).join(' ')
      : 'the owner gave no channel link (facts social-kakao, naver-booking, naver-talk); no button is drawn', ...(plan.issues.length ? { notUsed: plan.issues } : {}) }
  },
  build(node, view, locale) {
    const { channels: found } = channelPlan(view.verifiedFacts)
    if (!found.length) return { ...node, attributes: { ...node.attributes, hidden: true }, children: [] }
    const label = channelLabels(locale)
    return { ...node, children: found.map(({ id, url }) => ({ tag: 'a', children: [label[id]],
      attributes: { href: url, target: '_blank', rel: 'noopener noreferrer', 'data-sb-channel': id } })) }
  },
}
