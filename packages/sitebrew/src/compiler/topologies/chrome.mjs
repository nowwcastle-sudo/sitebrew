
export const HEADER_TOPOLOGY = 'nav/topbar-theme'
export const FOOTER_TOPOLOGY = 'footer/editorial-columns'

export function headerTree(h, { design, mode, locale, brand, nav, call, content }) {
  return h('header', 'header', { className: 'sb-header', ...design },
    h('div', 'header-content', { className: 'sb-container sb-header-inner' }, brand, nav,
      h('div', 'header-tools', { className: 'sb-header-tools' }, call,
        h('button', 'theme-toggle', { className: 'sb-theme-toggle', type: 'button',
          'data-sb-theme-toggle': 'true', 'aria-label': /^ko(?:-|$)/i.test(locale) ? '어두운 테마' : 'Dark theme',
          'aria-keyshortcuts': 'D', 'aria-pressed': String(mode === 'dark') },
        h('span', 'theme-sun', { className: 'sb-theme-sun', 'aria-hidden': 'true' }, '☀'),
        h('span', 'theme-moon', { className: 'sb-theme-moon', 'aria-hidden': 'true' }, '☾'))),
      h('div', 'header-copy', { className: 'sb-header-copy' }, content)))
}

export function footerTree(h, { design, brand, nav, content, facts, contact, footerContact }) {
  return h('footer', 'footer', { className: 'sb-footer', ...design },
    h('div', 'footer-content', { className: 'sb-container sb-footer-grid' },
      h('div', 'footer-brand', { className: 'sb-footer-brand' }, brand, content), nav,
      h('div', 'footer-facts', { className: 'sb-footer-facts' }, facts, footerContact, contact)))
}
