// <div|footer data-sb-piece="business-info">: the business information a Korean shop footer shows (상호, 대표자, 주소, 전화, 이메일,
// 사업자등록번호, 통신판매업 신고번호, 호스팅 제공자). Only what the owner gave is drawn; nothing is guessed or filled with a placeholder.
// The FTC business check link is added only beside a mail-order notification number, because a business that never notified is not listed there.
import { businessPlan } from '../../core/channels.mjs'

const LABEL = {
  ko: { name: '상호', representative: '대표자', address: '주소', phone: '전화', email: '이메일', 'business-number': '사업자등록번호', 'mail-order-number': '통신판매업 신고번호', hosting: '호스팅서비스 제공', ftc: '사업자정보확인' },
  en: { name: 'Business name', representative: 'Representative', address: 'Address', phone: 'Phone', email: 'Email', 'business-number': 'Business registration no.', 'mail-order-number': 'Mail-order sales registration no.', hosting: 'Hosting provider', ftc: 'Check business information' },
}
export const businessLabels = (locale) => LABEL[/^ko/i.test(locale ?? '') ? 'ko' : 'en']

const LEGAL = ['representative', 'business-number', 'mail-order-number', 'hosting']
const hasLegal = (plan) => plan.rows.some(({ id }) => LEGAL.includes(id))

export const businessInfo = {
  name: 'business-info', hosts: ['div', 'footer'],
  available(view) {
    const plan = businessPlan(view.verifiedFacts, view.brand?.name)
    return hasLegal(plan) ? { available: true, shows: plan.rows.map(({ id }) => id), ...(plan.sellsOnline ? { missing: plan.missing } : {}), ...(plan.issues.length ? { notUsed: plan.issues } : {}) }
      : { available: false, reason: 'the owner gave none of: representative, business-number, mail-order-number, hosting', ...(plan.issues.length ? { notUsed: plan.issues } : {}) }
  },
  build(node, view, locale) {
    const plan = businessPlan(view.verifiedFacts, view.brand?.name)
    const label = businessLabels(locale)
    if (!hasLegal(plan)) return { ...node, attributes: { ...node.attributes, hidden: true }, children: [] }
    const row = ({ id, value }) => ({ tag: 'div', attributes: { 'data-sb-business': id }, children: [
      { tag: 'dt', attributes: {}, children: [label[id]] },
      { tag: 'dd', attributes: {}, children: [value, ...(id === 'mail-order-number' && plan.ftc ? [' ', { tag: 'a', children: [label.ftc],
        attributes: { href: plan.ftc, target: '_blank', rel: 'noopener noreferrer' } }] : [])] }] })
    return { ...node, children: [{ tag: 'dl', attributes: {}, children: plan.rows.map(row) }] }
  },
}
