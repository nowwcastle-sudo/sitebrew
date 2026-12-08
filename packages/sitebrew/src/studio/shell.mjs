import { resolveCandidate } from '../core/ir.mjs'
import { buildThemeCss, resolveDesignTokens } from '../core/tokens.mjs'
import { buildRenderDocument } from '../compiler/render-model.mjs'
import { buildRenderTree, designAttributes, mediaUrl } from '../compiler/render-tree.mjs'
import { handleWidgetEvent } from '../compiler/widgets.mjs'

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

export const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

function html(node) {
  if (typeof node === 'string') return escapeHtml(node)
  const { tag, attributes, children } = node
  const attrs = Object.entries(attributes).map(([key, value]) => {
    const name = { className: 'class', colSpan: 'colspan', rowSpan: 'rowspan', maxLength: 'maxlength',
      autoComplete: 'autocomplete', tabIndex: 'tabindex' }[key] ?? key
    return ' ' + name + (value === true ? '' : '="' + escapeHtml(value) + '"')
  }).join('')
  return '<' + tag + attrs + '>' + (['img', 'input', 'br', 'hr'].includes(tag) ? '' : children.map(html).join('') + '</' + tag + '>')
}

function pinScript({ controlOrigin, pinNonce, candidateId, pageId, revision }) {
  return `<style>.sb-pin [data-sb-section][data-sb-element]:hover { outline: 2px solid #267cf3; outline-offset: -2px; cursor: crosshair; }</style>
<script nonce="${escapeHtml(pinNonce)}">
const config = ${scriptJson({ controlOrigin, pinNonce, candidateId, pageId, revision })};
addEventListener('message', (event) => {
  if (event.source !== parent || event.origin !== config.controlOrigin ||
      event.data?.type !== 'sitebrew:pin-mode' || event.data.pinNonce !== config.pinNonce) return;
  document.body.classList.toggle('sb-pin', event.data.enabled === true);
});
document.addEventListener('click', (event) => {
  if (!document.body.classList.contains('sb-pin')) return;
  const target = event.target.closest('[data-sb-section][data-sb-element]');
  if (!target) return;
  event.preventDefault();
  const { sbPage, sbSection, sbElement } = target.dataset;
  parent.postMessage({ type: 'sitebrew:pin-select', pinNonce: config.pinNonce, candidateId: config.candidateId,
    pageId: sbPage, sectionId: sbSection, elementId: sbElement, baseRevision: config.revision,
    label: (target.getAttribute('alt') || target.textContent.trim() || sbElement).slice(0, 160) }, config.controlOrigin);
}, true);
parent.postMessage({ type: 'sitebrew:preview-ready', pinNonce: config.pinNonce,
  candidateId: config.candidateId, pageId: config.pageId, baseRevision: config.revision }, config.controlOrigin);
</script>`
}

function widgetScript(nonce) {
  return '<script' + (nonce ? ' nonce="' + escapeHtml(nonce) + '"' : '') + '>\n' +
    handleWidgetEvent.toString() + '\ndocument.addEventListener("click", handleWidgetEvent);\n' +
    'document.addEventListener("input", handleWidgetEvent);\n</script>'
}

export function renderPreviewHtml(ir, { candidateId, route = '/', previewOrigin = '', controlOrigin = '', pinNonce = '', enablePinScript = false } = {}) {
  const view = resolveCandidate(ir, candidateId)
  const tokens = resolveDesignTokens(view)
  const document = buildRenderDocument(view, route)
  const design = Object.entries(designAttributes(document)).map(([key, value]) => ' ' + key + '="' + escapeHtml(value) + '"').join('')
  const tree = buildRenderTree(document, {
    routeUrl: (path) => '/preview/' + view.candidateId + path.split('/').map(encodeURIComponent).join('/'),
    assetUrl: (path) => previewOrigin + mediaUrl(path),
  })
  return `<!doctype html>
<html lang="${escapeHtml(view.locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(document.page.title)}</title><meta name="description" content="${escapeHtml(document.page.description ?? '')}">
<style>${buildThemeCss(tokens)}</style></head>
<body class="sb-body" data-sb-page="${escapeHtml(document.page.id)}"${design}>${tree.map(html).join('\n')}
${enablePinScript && controlOrigin && pinNonce ? pinScript({ controlOrigin, pinNonce,
    candidateId: view.candidateId, pageId: document.page.id, revision: ir.revision }) : ''}
${[document.header, ...document.sections, document.footer].some(({ widget }) => widget) ? widgetScript(pinNonce) : ''}
</body></html>`
}
