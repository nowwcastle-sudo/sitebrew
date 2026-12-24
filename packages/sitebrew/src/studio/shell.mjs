import { resolveCandidate } from '../core/ir.mjs'
import { buildThemeCss, resolveDesignTokens, resolveFontLinks } from '../core/tokens.mjs'
import { buildRenderDocument } from '../compiler/render-model.mjs'
import { buildRenderTree, designAttributes, mediaUrl } from '../compiler/render-tree.mjs'
import { handleWidgetEvent } from '../compiler/widgets.mjs'
import { designHead } from '../design/head.mjs'
import { BEFORE_PAINT_THEME_SCRIPT, THEME_TOGGLE_RUNTIME_SCRIPT } from '../compiler/theme-script.mjs'

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

export const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

function html(node) {
  if (typeof node === 'string') return escapeHtml(node)
  const { tag, attributes, children } = node
  const attrs = Object.entries(attributes).map(([key, value]) => {
    const name = { className: 'class', colSpan: 'colspan', rowSpan: 'rowspan', maxLength: 'maxlength',
      autoComplete: 'autocomplete', tabIndex: 'tabindex', htmlFor: 'for', dateTime: 'datetime',
      strokeWidth: 'stroke-width', strokeLinecap: 'stroke-linecap', strokeLinejoin: 'stroke-linejoin', strokeDasharray: 'stroke-dasharray',
      fillOpacity: 'fill-opacity', strokeOpacity: 'stroke-opacity', stopColor: 'stop-color', stopOpacity: 'stop-opacity',
      clipPath: 'clip-path', textAnchor: 'text-anchor', fontSize: 'font-size', fontWeight: 'font-weight' }[key] ?? key
    return ' ' + name + (value === true ? '' : '="' + escapeHtml(value) + '"')
  }).join('')
  if (['path', 'circle', 'ellipse', 'rect', 'line', 'polygon', 'polyline', 'stop'].includes(tag) && !children.length) return '<' + tag + attrs + ' />'
  return '<' + tag + attrs + '>' + (['img', 'input', 'br', 'hr'].includes(tag) ? '' : children.map(html).join('') + '</' + tag + '>')
}

function pinScript({ controlOrigin, pinNonce, candidateId, pageId, revision }) {
  return `<style>.sb-pin [data-sb-section][data-sb-element]:hover { outline: 2px solid #267cf3; outline-offset: -2px; cursor: crosshair; }</style>
<script nonce="${escapeHtml(pinNonce)}">
const config = ${scriptJson({ controlOrigin, pinNonce, candidateId, pageId, revision })};
addEventListener('message', (event) => {
  if (event.source !== parent || event.origin !== config.controlOrigin ||
      event.data?.pinNonce !== config.pinNonce) return;
  if (event.data.type === 'sitebrew:pin-mode') {
    const enabled = event.data.enabled === true;
    document.body.classList.toggle('sb-pin', enabled);
    document.body.dataset.pinMode = String(enabled);
  }
  if (event.data.type === 'sitebrew:set-theme' && ['light', 'dark'].includes(event.data.theme)) {
    document.documentElement.dataset.sbTheme = event.data.theme;
    if (Number.isSafeInteger(event.data.revision) && event.data.revision > config.revision) config.revision = event.data.revision;
    document.querySelector('[data-sb-theme-toggle]')?.setAttribute('aria-pressed', String(event.data.theme === 'dark'));
  }
});
document.addEventListener('click', (event) => {
  if (parent === window) return;
  const guide = event.target.closest('[data-sb-open-media-guide]');
  if (guide) {
    parent.postMessage({ type: 'sitebrew:open-media-guide', pinNonce: config.pinNonce,
      candidateId: config.candidateId, assetId: guide.dataset.sbOpenMediaGuide }, config.controlOrigin);
    return;
  }
  if (!document.body.classList.contains('sb-pin')) return;
  const target = event.target.closest('[data-sb-section][data-sb-element]');
  if (!target) return;
  event.preventDefault();
  const { sbPage, sbSection, sbElement } = target.dataset;
  const { top, left, width, height } = target.getBoundingClientRect();
  const section = target.closest('section, header, footer') || target;
  parent.postMessage({ type: 'sitebrew:pin-select', pinNonce: config.pinNonce, candidateId: config.candidateId,
    pageId: sbPage, sectionId: sbSection, elementId: sbElement, baseRevision: config.revision,
    rect: { top, left, width, height }, ctaHref: target.getAttribute('href'),
    sectionTopology: target.dataset.sbTopology, hasImage: Boolean(section.querySelector('figure[data-sb-asset] img')),
    assetId: target.closest('[data-sb-asset]')?.dataset.sbAsset,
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

export function renderPreviewHtml(ir, { candidateId, route = '/', previewOrigin = '', controlOrigin = '', pinNonce = '', enablePinScript = false, markProposals = false } = {}) {
  const view = resolveCandidate(ir, candidateId)
  const tokens = resolveDesignTokens(view)
  const document = buildRenderDocument(view, route, { includeEmptyMedia: true, markProposals })
  const nonce = pinNonce ? ' nonce="' + escapeHtml(pinNonce) + '"' : ''
  const theme = tokens.mode === 'system' ? '' : ' data-sb-theme="' + tokens.mode + '"'
  const fonts = (document.design ? document.design.fonts : resolveFontLinks(tokens)).map((href) => '<link rel="stylesheet" href="' + escapeHtml(href) + '">').join('\n')
  const textureBase = '/textures/'
  const design = Object.entries(designAttributes(document)).map(([key, value]) => ' ' + key + '="' + escapeHtml(value) + '"').join('')
  const tree = buildRenderTree(document, {
    routeUrl: (path) => '/preview/' + view.candidateId + path.split('/').map(encodeURIComponent).join('/'),
    assetUrl: (path) => previewOrigin + mediaUrl(path),
  })
  return `<!doctype html>
<html lang="${escapeHtml(view.locale)}"${theme}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${(enablePinScript && controlOrigin) || document.design ? '' : '<script' + nonce + '>' + BEFORE_PAINT_THEME_SCRIPT + '</script>'}
<title>${escapeHtml(document.page.title)}</title><meta name="description" content="${escapeHtml(document.page.description ?? '')}">
${fonts}
${document.design ? '<style>' + designHead(document.design).css + (markProposals ? '.sbd-proposal{background:#fff3c4!important;color:#1f2937!important;outline:2px dashed #b45309;outline-offset:2px;border-radius:2px}.sbd-proposal::before{content:attr(data-sb-proposal) " · ";font:700 11px system-ui,sans-serif;color:#b45309}' : '') + '</style>' : '<style>' + buildThemeCss(tokens) + '</style>'}
<style>:root { --sb-grain-light: url(${escapeHtml(textureBase + 'glass-grain-light.webp')}); --sb-grain-dark: url(${escapeHtml(textureBase + 'glass-grain-dark.webp')}); }</style></head>
<body${document.design ? '' : ' class="sb-body"'} data-sb-page="${escapeHtml(document.page.id)}"${design}>${tree.map(html).join('\n')}
${document.design ? '<script' + nonce + '>' + designHead(document.design, { preview: Boolean(enablePinScript) }).script + '</script>' : '<script' + nonce + '>' + THEME_TOGGLE_RUNTIME_SCRIPT + '</script>'}
${enablePinScript && controlOrigin && pinNonce ? pinScript({ controlOrigin, pinNonce,
    candidateId: view.candidateId, pageId: document.page.id, revision: ir.revision }) : ''}
${[document.header, ...document.sections, document.footer].some(({ widget, hidden }) => widget && !hidden) ? widgetScript(pinNonce) : ''}
</body></html>`
}
