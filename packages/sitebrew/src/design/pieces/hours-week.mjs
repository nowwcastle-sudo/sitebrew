import { pieceText } from './text.mjs'

export const hoursWeek = {
  name: 'hours-week', hosts: ['ul', 'ol'],
  available: (plan) => plan.config ? { available: true } : { available: false, reason: plan.reason },
  build(node, plan, locale) {
    const text = pieceText(locale)
    const clock = (value) => {
      const hour = Math.floor(value / 60), minute = String(value % 60).padStart(2, '0')
      return plan.config.clock12 ? (hour % 12 || 12) + ':' + minute + (hour >= 12 && hour < 24 ? ' pm' : ' am') : String(hour).padStart(2, '0') + ':' + minute
    }
    const row = (day) => {
      const range = plan.config.week[day]
      return { tag: 'li', attributes: { 'data-day': String(day) }, children: [
        { tag: 'span', attributes: {}, children: [plan.config.days[day]] }, ' ',
        { tag: 'span', attributes: {}, children: [range ? clock(range[0]) + ' – ' + clock(range[1]) : plan.config.unlisted?.includes(day) ? '—' : text.closed] },
      ] }
    }
    return { ...node, attributes: { ...node.attributes, 'data-sb-hours-config': JSON.stringify({ timeZone: plan.config.timeZone }) },
      children: [...[1, 2, 3, 4, 5, 6, 0].map(row),
        ...(plan.config.holiday ? [{ tag: 'li', attributes: { 'data-sb-holiday': '' }, children: [plan.config.holiday] }] : [])] }
  },
}
