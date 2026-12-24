const labels = {
  en: ['Billing cycle', 'Monthly', 'Yearly', 'Plan', 'Category', 'All', 'Select a time', 'Unavailable', 'Search questions',
    'Comparison', 'Before', 'After', 'Information is being prepared'],
  ko: ['결제 주기', '월간', '연간', '요금제', '분류', '전체', '시간 선택', '선택 불가', '질문 검색',
    '비교', '이전', '이후', '정보를 준비하고 있습니다'],
}
const display = (value) => typeof value === 'string' || Number.isFinite(value) ? String(value) : ''
const entries = (value) => Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : []

const WIDGET_DATA_KEYS = {
  'widget-pricing-calculator': ['plans', 'tiers'], 'widget-menu-filter': ['items'], 'widget-schedule-slots': ['slots'],
  'widget-faq-search': ['items', 'faqs'], 'widget-before-after': ['metrics'],
}
// A widget with nothing to show only prints a placeholder, so callers skip it.
export const widgetHasData = (id, props = {}) => (WIDGET_DATA_KEYS[id] ?? []).some((key) => entries(props[key]).length)

export function widgetTree(id, props, locale, n) {
  const [billing, monthly, yearly, plan, category, all, schedule, unavailable, search, comparison, before, after, empty] =
    labels[/^ko/i.test(locale) ? 'ko' : 'en']
  const button = (key, label, selected, attrs = {}) => n('button', 'widget-' + key, {
    type: 'button', 'data-sb-choice': key, 'aria-pressed': String(selected), ...attrs,
  }, label)
  const group = (label, controls, className = 'sb-segmented') => n('fieldset', 'widget-controls', { className },
    n('legend', 'widget-legend', {}, label), controls)
  const output = (key, value, attrs = {}) => n('output', 'widget-value-' + key, { 'aria-live': 'polite', ...attrs }, display(value))
  const emptyState = () => n('p', 'widget-empty', {}, empty)
  let content
  switch (id) {
    case 'widget-pricing-calculator': {
      const cycles = Array.isArray(props.billingCycles) ? props.billingCycles : []
      const names = [display(cycles[0]?.label ?? cycles[0]) || monthly, display(cycles[1]?.label ?? cycles[1]) || yearly]
      const plans = entries(props.plans ?? props.tiers)
      content = [group(billing, [button('monthly', names[0], true), button('yearly', names[1], false)]),
        plans.length ? n('table', 'widget-plans', { className: 'sb-widget-table' },
          n('thead', 'widget-plan-head', {}, n('tr', 'widget-plan-columns', {},
            n('th', 'widget-plan-label', { scope: 'col' }, plan), n('th', 'widget-cycle-label', { scope: 'col', 'data-sb-active-label': '' }, names[0]))),
          n('tbody', 'widget-plan-rows', {}, plans.map((row, i) => {
            const month = display(row.monthly ?? row.monthlyPrice)
            const year = display(row.yearly ?? row.yearlyPrice)
            return n('tr', 'widget-plan-' + i, {}, n('th', 'widget-plan-name-' + i, { scope: 'row' }, display(row.name ?? row.label)),
              n('td', 'widget-plan-price-' + i, {}, output(i, month, { 'data-sb-value-monthly': month, 'data-sb-value-yearly': year })))
          }))) : emptyState()]
      break
    }
    case 'widget-menu-filter': {
      const items = entries(props.items)
      const categories = [...new Map([...(Array.isArray(props.categories) ? props.categories : []), ...items.map((item) => item.category)]
        .map((value) => [display(value?.id ?? value?.name ?? value), display(value?.label ?? value?.name ?? value)])
        .filter(([key]) => key)).entries()]
      content = [group(category, [button('all', all, true), ...categories.map(([key, label], i) =>
        button('category-' + i, label, false, { 'data-sb-filter': key }))]),
      items.length ? n('ul', 'widget-menu', { className: 'sb-widget-list' }, items.map((item, i) => n('li', 'widget-item-' + i,
        { 'data-sb-category': display(item.category) }, display(item.name ?? item.label), item.description ? ' — ' + display(item.description) : null)))
        : emptyState()]
      break
    }
    case 'widget-schedule-slots': {
      const slots = entries(props.slots)
      content = [group(schedule, slots.length ? slots.map((slot, i) => {
        const disabled = slot.available === false || ['booked', 'unavailable', 'disabled'].includes(slot.status)
        const name = display(slot.label) || [display(slot.weekday ?? slot.day), display(slot.time)].filter(Boolean).join(' ')
        return button('slot-' + i, disabled ? name + ' (' + unavailable + ')' : name, false, disabled ? { disabled } : {})
      }) : [emptyState()], 'sb-slot-grid'), output('slot', '', { 'data-sb-active-label': '' })]
      break
    }
    case 'widget-faq-search': {
      const items = entries(props.items ?? props.faqs)
      content = [n('label', 'widget-search-label', { className: 'sb-search-field' }, search, n('input', 'widget-search', {
        type: 'search', 'data-sb-search': '',
      })), items.length ? n('div', 'widget-faqs', { className: 'sb-accordion' }, items.map((item, i) =>
        n('details', 'widget-faq-' + i, { 'data-sb-search-item': '' },
          n('summary', 'widget-question-' + i, {}, display(item.question)), n('p', 'widget-answer-' + i, {}, display(item.answer)))))
        : emptyState()]
      break
    }
    case 'widget-before-after': {
      const metrics = entries(props.metrics)
      content = [group(comparison, [button('before', display(props.beforeLabel) || before, true), button('after', display(props.afterLabel) || after, false)]),
        metrics.length ? n('dl', 'widget-metrics', { className: 'sb-metric-grid' }, metrics.map((metric, i) =>
          n('div', 'widget-metric-' + i, {}, n('dt', 'widget-metric-name-' + i, {}, display(metric.label)),
            n('dd', 'widget-metric-result-' + i, {}, output(i, metric.before,
              { 'data-sb-value-before': display(metric.before), 'data-sb-value-after': display(metric.after) }))))) : emptyState()]
      break
    }
    default: return null
  }
  return n('div', 'widget', { className: 'sb-widget sb-surface', 'data-sb-widget': id }, content)
}

// Shared event handler for the static shell and the compiled client component.
export function handleWidgetEvent(event) {
  if (event.defaultPrevented || !(event.target instanceof Element)) return
  const widget = event.target.closest('[data-sb-widget]')
  if (!widget) return
  if (event.type === 'input' && event.target.matches('[data-sb-search]')) {
    const query = event.target.value.trim().toLocaleLowerCase()
    for (const item of widget.querySelectorAll('[data-sb-search-item]')) {
      item.hidden = !item.textContent.toLocaleLowerCase().includes(query)
    }
    return
  }
  const button = event.target.closest('button[data-sb-choice]')
  if (event.type !== 'click' || !button || button.disabled) return
  const key = button.dataset.sbChoice
  for (const choice of widget.querySelectorAll('button[data-sb-choice]')) {
    choice.setAttribute('aria-pressed', String(choice === button))
  }
  for (const item of widget.querySelectorAll('[data-sb-category]')) {
    item.hidden = key !== 'all' && item.dataset.sbCategory !== button.dataset.sbFilter
  }
  for (const item of widget.querySelectorAll('[data-sb-active-label]')) item.textContent = button.textContent
  if (['monthly', 'yearly', 'before', 'after'].includes(key)) {
    const attr = 'data-sb-value-' + key
    for (const item of widget.querySelectorAll('[' + attr + ']')) item.textContent = item.getAttribute(attr)
  }
}
