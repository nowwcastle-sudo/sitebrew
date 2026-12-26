// <div data-sb-piece="order-total" data-sb-from="menu">: the owner's own priced list with quantity buttons and a running total.
// Every price is the owner's; sitebrew only multiplies. The page says it is an estimate and takes no orders. With no script
// the visitor still sees the plain priced list.
import { pieceText } from './text.mjs'

const PRICE = /^(\D*?)(\d[\d,]*(?:\.\d{1,2})?)(\D*)$/
const CURRENCY = /^(?:[$€£¥₩]|USD|EUR|GBP|KRW|JPY|원|won|krw)?$/i

// A row is countable when it is one plain price in one currency mark ("4,000원", "$4.50"). A price that says "from",
// "extra" or "per hour" stays on the list as written but gets no quantity buttons, so the total is never a guess.
function readList(view, from) {
  const props = view.sections?.[from]?.props
  const rows = (Array.isArray(props?.items) ? props.items.map((item) => [item?.title, item?.meta]) : Array.isArray(props?.plans) ? props.plans.map((item) => [item?.title, item?.price]) : [])
  if (!rows.length) return { reason: `section "${from}" has no priced list (items with a price, or plans)` }
  if (rows.length < 2 || rows.length > 20) return { reason: 'the priced list needs two to twenty rows' }
  const parsed = rows.map(([title, price]) => {
    if (typeof title !== 'string' || typeof price !== 'string') return { title: String(title ?? ''), label: String(price ?? ''), calc: false }
    const match = PRICE.exec(price.trim())
    const plain = match && CURRENCY.test(match[1].trim()) && CURRENCY.test(match[3].trim())
    return { title: title.trim(), label: price.trim(), calc: Boolean(plain), ...(plain ? { prefix: match[1], number: match[2], suffix: match[3] } : {}) }
  })
  // The most common currency mark among the countable rows is the list's; a row in another one is shown, not counted.
  const marks = parsed.filter(({ calc }) => calc).map(({ prefix, suffix }) => prefix.trim() + '|' + suffix.trim())
  const common = [...new Set(marks)].sort((x, y) => marks.filter((m) => m === y).length - marks.filter((m) => m === x).length)[0]
  for (const row of parsed) if (row.calc && row.prefix.trim() + '|' + row.suffix.trim() !== common) row.calc = false
  if (parsed.filter(({ calc }) => calc).length < 2) return { reason: 'at least two rows need a plain price such as 3,800원 or $4.50 (a row that says "from" or "extra" is shown but not counted)' }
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
    const counted = rows.filter(({ calc }) => calc)
    const decimals = Math.max(...counted.map(({ number }) => (number.split('.')[1] ?? '').length))
    const config = { prefix: counted[0].prefix, suffix: counted[0].suffix, decimals, grouping: counted.some(({ number }) => number.includes(',')),
      rows: rows.map(({ title, number, calc }) => ({ title, cents: calc ? Math.round(Number(number.replace(/,/g, '')) * 100) : null })), text }
    return { ...node, attributes: { ...node.attributes, 'data-sb-order-config': JSON.stringify(config) },
      children: [{ tag: 'ul', attributes: {}, children: rows.map(({ title, label }) => ({ tag: 'li', attributes: {}, children: [
        { tag: 'span', attributes: {}, children: [title] }, { tag: 'span', attributes: {}, children: [label] }] })) }] }
  },
}
