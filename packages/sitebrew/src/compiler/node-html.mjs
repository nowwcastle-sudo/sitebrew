// The one way a render tree becomes HTML text: the Studio preview, and the compiled site where React must not touch a piece's children.
export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

export function nodeHtml(node) {
  if (typeof node === 'string') return escapeHtml(node)
  const { tag, attributes, children } = node
  const attrs = Object.entries(attributes).map(([key, value]) => {
    const name = { className: 'class', colSpan: 'colspan', rowSpan: 'rowspan', maxLength: 'maxlength',
      autoComplete: 'autocomplete', tabIndex: 'tabindex', htmlFor: 'for', dateTime: 'datetime', srcSet: 'srcset',
      strokeWidth: 'stroke-width', strokeLinecap: 'stroke-linecap', strokeLinejoin: 'stroke-linejoin', strokeDasharray: 'stroke-dasharray',
      fillOpacity: 'fill-opacity', strokeOpacity: 'stroke-opacity', stopColor: 'stop-color', stopOpacity: 'stop-opacity',
      floodColor: 'flood-color', floodOpacity: 'flood-opacity', colorInterpolationFilters: 'color-interpolation-filters',
      clipPath: 'clip-path', textAnchor: 'text-anchor', fontSize: 'font-size', fontWeight: 'font-weight' }[key] ?? key
    return ' ' + name + (value === true ? '' : '="' + escapeHtml(value) + '"')
  }).join('')
  if (['path', 'circle', 'ellipse', 'rect', 'line', 'polygon', 'polyline', 'stop'].includes(tag) && !children.length) return '<' + tag + attrs + ' />'
  return '<' + tag + attrs + '>' + (['img', 'input', 'br', 'hr', 'source', 'wbr'].includes(tag) ? '' : children.map(nodeHtml).join('') + '</' + tag + '>')
}
