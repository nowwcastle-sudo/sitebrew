// <div data-sb-piece="order-total" data-sb-from="menu">: the owner's own priced list with quantity buttons and a running total.
// Every price is the owner's; sitebrew only multiplies. The page says it is an estimate and takes no orders. With no script
// the visitor still sees the plain priced list.
import { pieceText } from './text.mjs'

const PRICE = /^(\D*?)(\d[\d,]*(?:\.\d{1,2})?)(\D*)$/

function readList(view, from) {
  const props = view.sections?.[from]?.props
  const rows = (Array.isArray(props?.items) ? props.items.map((item) => [item?.title, item?.meta]) : Array.isArray(props?.plans) ? props.plans.map((item) => [item?.title, item?.price]) : [])
  if (!rows.length) return { reason: `section "${from}" has no priced list (items with a price, or plans)` }
  if (rows.length < 2 || rows.length > 20) return { reason: 'the priced list needs two to twenty rows' }
  const parsed = rows.map(([title, price]) => {
    const match = typeof title === 'string' && typeof price === 'string' ? PRICE.exec(price.trim()) : null
    return match ? { title: title.trim(), prefix: match[1], number: match[2], suffix: match[3], label: price.trim() } : null
  })
  if (parsed.includes(null)) return { reason: 'every row needs a plain price such as 3,800원 or $4.50' }
  if (new Set(parsed.map(({ prefix, suffix }) => prefix + '|' + suffix)).size !== 1) return { reason: 'the prices use different currency marks' }
  return { rows: parsed }
}

export const orderTotal = {
  name: 'order-total', hosts: ['div'],
  available(view, node) {
    const from = node?.attributes?.['data-sb-from']
    if (node && !from) return { available: false, reason: 'add data-sb-from="<section id>" naming the section with the priced list' }
    return node ? (({ reason }) => reason ? { available: false, reason } : { available: true })(readList(view, from))
      : { available: true, note: 'needs data-sb-from="<section id>" of a section whose items have prices' }
  },
  build(node, view, locale) {
    const { rows, reason } = readList(view, node.attributes['data-sb-from'])
    if (reason) return { problem: reason }
    const text = pieceText(locale)
    const decimals = Math.max(...rows.map(({ number }) => (number.split('.')[1] ?? '').length))
    const config = { prefix: rows[0].prefix, suffix: rows[0].suffix, decimals, grouping: rows.some(({ number }) => number.includes(',')),
      rows: rows.map(({ title, number }) => ({ title, cents: Math.round(Number(number.replace(/,/g, '')) * 100) })), text }
    return { ...node, attributes: { ...node.attributes, 'data-sb-order-config': JSON.stringify(config) },
      children: [{ tag: 'ul', attributes: {}, children: rows.map(({ title, label }) => ({ tag: 'li', attributes: {}, children: [
        { tag: 'span', attributes: {}, children: [title] }, { tag: 'span', attributes: {}, children: [label] }] })) }] }
  },
}
