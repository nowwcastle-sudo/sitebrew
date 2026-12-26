import { readFileSync } from 'node:fs'
import { resolveDesignTokens, resolveFontLinks, resolveLayoutSkeleton } from '../core/tokens.mjs'
import { HERO_TOPOLOGIES, normalizeCtaHref, resolveSectionTopology, SECTION_TOPOLOGIES } from '../compiler/topologies/index.mjs'
import { themeContrast } from '../qa/gates.mjs'
import { addedTextOf } from '../design/index.mjs'
import { studioApp } from './control-client.mjs'
import { studioLanguage, studioStrings } from './i18n.mjs'
import { escapeHtml, scriptJson } from './shell.mjs'

const catalog = JSON.parse(readFileSync(new URL('../../assets/design-catalog.json', import.meta.url), 'utf8'))
const paletteKeys = ['surface', 'card', 'primary', 'ink']
const catalogSwatches = ['background', 'secondary', 'primary', 'foreground']
const paletteIds = ['r1-measure', 'r5-celadon', 'r9-clay', 'r12-spectrum', 'r13-folio']
const fontPairIds = ['r1-measure', 'r3-woodblock', 'r12-spectrum', 'r13-folio']
const providers = [
  ['Google AI Studio', 'GEMINI_API_KEY', 'https://aistudio.google.com/apikey'],
  ['OpenAI', 'OPENAI_API_KEY', 'https://platform.openai.com/api-keys'],
  ['xAI', 'XAI_API_KEY', 'https://console.x.ai'],
  ['Pexels', 'PEXELS_API_KEY', 'https://www.pexels.com/api/'],
]

const groupTopologies = Object.groupBy([...Object.keys(HERO_TOPOLOGIES), ...Object.keys(SECTION_TOPOLOGIES)],
  (key) => key.split('/')[0])
for (const [family, items] of Object.entries(groupTopologies)) {
  if (family !== 'hero' && family !== 'content') items.push('content/editorial')
}
groupTopologies.content.push('features/spec-ledger')

const styles = {
  palettes: paletteIds.map((id) => {
    const { label, light, dark } = catalog.palettes.find((item) => item.id === 'pal-recipe-' + id)
    const brand = { colors: Object.fromEntries(Object.entries({ light, dark }).map(([mode, colors]) =>
      [mode, Object.fromEntries(Object.entries(colors).filter(([key]) => !/^block-|^field-/.test(key)))])) }
    const tokens = resolveDesignTokens({ recipeId: id, brand })
    if (!themeContrast(tokens).every(({ ratio, minimum }) => ratio >= minimum)) throw Error('Studio palette must meet AA: ' + id)
    return { label, brand }
  }),
  fonts: fontPairIds.map((id) => {
    const { label, fonts } = catalog.fontPairs.find((item) => item.id === 'pair-recipe-' + id)
    const brand = { fonts: Object.fromEntries(Object.entries(fonts).filter(([, font]) => font)
      .map(([role, { family }]) => [role, '"' + family + '"'])) }
    return { label, brand }
  }),
  topologies: groupTopologies,
}

export function describeCandidateDesign(view, baseSections = view.sections) {
  // An agent-written page has its own look: no recipe name, no palette dials; the owner sees its concept and the text it added.
  if (view.design) {
    return { designed: true, recipeName: view.design.concept || '', mood: '', mode: 'light', axes: {}, layoutSkeleton: '', light: {}, dark: {},
      fonts: {}, sectionFamilies: {}, addedText: addedTextOf(view).flatMap(({ route, high, low, shown, why }) => [...high.map((text) => ({ route, text, shown: shown[text], risk: 'high', why: why?.[text] })), ...low.map((text) => ({ route, text, shown: shown[text], risk: 'low' }))]) }
  }
  const tokens = resolveDesignTokens(view)
  const lang = studioLanguage(view.locale)
  const label = catalog.palettes.find((item) => item.id === 'pal-recipe-' + tokens.recipeId)?.label[lang]
  const palette = (mode) => Object.fromEntries(paletteKeys.map((key) => [key, tokens[mode][key]]))
  return {
    recipeName: label ?? tokens.recipeName,
    mood: lang === 'ko' ? tokens.mood.join(' · ') : '',
    layoutSkeleton: resolveLayoutSkeleton(view, tokens), mode: tokens.mode, axes: tokens.axes,
    light: palette('light'), dark: palette('dark'), fonts: tokens.fonts,
    sectionFamilies: Object.fromEntries(Object.entries(baseSections).map(([id, section]) =>
      [id, resolveSectionTopology(section).split('/')[0]])),
  }
}

function candidateCard(id, design, selected, t) {
  const label = t.candidate + ' ' + id.toUpperCase()
  const colors = design[design.mode === 'dark' ? 'dark' : 'light']
  return `<button type="button" class="candidate-card" data-candidate="${id}" aria-pressed="${selected}" aria-label="${label}">
    <span class="candidate-title">${label}</span>
    <strong data-recipe-name>${escapeHtml(design.recipeName)}</strong>
    <small data-mood>${escapeHtml(design.mood)}</small>
    <span class="palette" aria-hidden="true">${paletteKeys.map((key) =>
      `<span data-swatch="${key}" style="--swatch:${escapeHtml(colors[key])}"></span>`).join('')}</span>
  </button>`
}

const copyButton = (text, value, id = '') => `<button type="button"${id ? ' id="' + id + '"' : ''} data-copy="${escapeHtml(value)}">${escapeHtml(text)}</button>`
const segment = (title, key, values, labels) => `<fieldset><legend>${title}</legend><div class="segments">
  ${values.map((value, i) => `<button type="button" data-brand="${key}" aria-pressed="false" value="${value}">${labels[i]}</button>`).join('')}
</div></fieldset>`

const css = `
#added-text{margin:8px 0;padding:10px 14px;border:2px solid #b45309;border-radius:8px;background:#fffbeb}#added-text h2{font-size:14px;margin:0 0 4px}#added-text p{margin:0 0 6px}#added-text li{margin:2px 0}*{box-sizing:border-box}[hidden]{display:none!important}html{color-scheme:light}body{margin:0;font:14px/1.48 system-ui,sans-serif;color:#222723;background:#e9eae4}
button,input,select,textarea{font:inherit;color:inherit;min-height:44px;border:1px solid #c6cbc1;border-radius:8px;background:#fff;padding:7px 11px}
button,select{cursor:pointer}button:disabled{cursor:default;opacity:.56}button:hover:not(:disabled){border-color:#506650}
button[aria-pressed=true]{background:#e4ecdf;border-color:#456848;color:#1f4324}
button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,a:focus-visible,iframe:focus-visible{outline:2px solid #24683e;outline-offset:2px}
h1,h2,p{margin:0}h1{font-size:17px;letter-spacing:-.03em;white-space:nowrap}h2{font-size:16px}small{color:#525d50}
.toolbar{position:relative;z-index:1;display:grid;gap:8px;padding:10px 16px;background:#fbfcf7;border-bottom:1px solid #c6cbc1}
.toolbar-row,.actions,.segments{display:flex;gap:7px;align-items:center;flex-wrap:wrap}
.toolbar-row h1{margin-inline-end:8px}.toolbar-row #stage-cta{margin-inline-start:auto}
.primary,button[type=submit]{background:#234f35;border-color:#234f35;color:white}
.candidates{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;width:min(100%,760px)}
.candidate-card{display:grid;align-content:start;gap:3px;min-width:0;text-align:start;overflow-wrap:anywhere}
.candidate-title{color:#405246;font-size:12px}.candidate-card strong{font-size:15px}.candidate-card small:empty{display:none}
.palette{display:flex;gap:5px;flex-wrap:wrap}.palette span{width:14px;height:14px;border-radius:50%;background:var(--swatch);border:1px solid #2225}
.viewport{display:flex;gap:2px;background:#eeefe8;padding:2px;border-radius:9px}.viewport button{border-color:transparent}
.viewport button[aria-pressed=true]{border-color:#456848}.viewport button span{margin-inline-end:3px}
.route-label{display:flex;align-items:center;gap:6px}.route-label select{max-width:12em}
#message{min-width:0;color:#3e5540;overflow-wrap:anywhere}#message:empty{display:none}
.stage{padding:12px;min-width:0}.frame-wrap{overflow:auto}iframe{display:block;width:min(100%,1440px);height:calc(100dvh - 195px);min-height:360px;margin:0 auto;background:#fff;border:1px solid #c6cbc1;border-radius:9px}
.panel,dialog{max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);overflow:auto;border:1px solid #b6c0b4;border-radius:14px;background:#fbfcf7;color:#222723;padding:16px;box-shadow:0 12px 32px #28382630}
#style-popover{width:480px;position:fixed;inset:60px 8px auto auto;margin:0}
#inline-edit-popover{width:340px;position:fixed;inset:auto;margin:0}
#notes-drawer{position:fixed;top:64px;right:8px;z-index:2;width:370px}
.panel-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:9px}
fieldset{min-width:0;border:0;margin:0 0 14px;padding:0}legend{margin-bottom:5px;font-weight:600}
.choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.choices button{text-align:start;display:grid;gap:4px;overflow-wrap:anywhere}.font-sample{font-size:16px}
label,form{display:grid;gap:5px}form+form,.actions+form,details{margin-top:10px}
textarea,input{width:100%;background:white}textarea{min-height:56px;resize:vertical}ul{padding-inline-start:20px;overflow-wrap:anywhere}li small{display:block}
#edit-error{color:#a1242a}#edit-error:empty,#media-slot:empty,#media-feedback:empty{display:none}
#notes-prompt,.media-primary{padding:10px;border-radius:8px;background:#e5eddd;display:grid;gap:7px}
dialog{width:580px}dialog::backdrop{background:#1e281e77}dialog p{margin-block:8px}dialog code{display:block;white-space:pre-wrap;overflow-wrap:anywhere}
dialog a{color:#174e31}dialog li{margin-block:12px}summary{cursor:pointer}.badge{font-size:12px;padding:3px 6px;background:#f4e8c7;border-radius:5px}
@media(max-width:670px){.toolbar{padding-inline:8px}.stage{padding-inline:5px}.toolbar-row{gap:4px}.toolbar-row #stage-cta{margin-inline-start:0}.viewport button span{display:none}.candidate-card{padding-inline:6px}iframe{height:65dvh}}
`

export function renderControlHtml(config) {
  const lang = studioLanguage(config.locale)
  const t = studioStrings(lang)
  const fontUrls = [...new Set(styles.fonts.flatMap(({ brand }) => resolveFontLinks(resolveDesignTokens({ brand }))))]
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sitebrew Studio</title>
${fontUrls.map((url) => '<link rel="stylesheet" href="' + escapeHtml(url) + '">').join('\n')}
<style>${css}</style></head>
<body>
<header class="toolbar">
  <div class="toolbar-row">
    <h1>Sitebrew Studio</h1>
    <button type="button" id="style-toggle" popovertarget="style-popover">${t.style}</button>
    <button type="button" id="theme-toggle" aria-pressed="false" title="${t.theme}">☀ / ☾ ${t.theme}</button>
    <div class="viewport" role="group" aria-label="${t.viewport}">
      ${[375, 768, 1440].map((width, i) => `<button type="button" data-width="${width}" aria-pressed="${width === 1440}" aria-label="${t.widths[i]} ${width}"><span aria-hidden="true">${['📱', '▭', '🖥'][i]}</span>${width}</button>`).join('')}
    </div>
    <button type="button" id="notes-toggle" aria-controls="notes-drawer" aria-expanded="false">${t.notes} <span id="notes-count">0</span></button>
    <button type="button" id="stage-cta" class="primary">${config.mode === 'revise' ? t.stageRevise : t.stageCompare}</button>
  </div>
  <div class="candidates" role="group" aria-label="${t.candidate}">
    ${Object.entries(config.designs).map(([id, design]) => candidateCard(id, design, config.initial.candidateId === id, t)).join('\n')}
  </div>
  <section id="added-text" class="panel-inline" hidden><h2>${t.addedTitle}</h2><p id="waiting-count" role="status"></p><p>${t.addedHelp}</p>
    <button type="button" id="marks-toggle" aria-pressed="false" data-show="${escapeHtml(t.marksShow)}" data-hide="${escapeHtml(t.marksHide)}">${t.marksShow}</button><ul id="added-text-list"></ul></section>
  <div class="toolbar-row">
    <label class="route-label">${t.page}<select id="route"></select></label>
    <button type="button" id="pin-mode" data-pin-mode aria-pressed="false">${t.pinMode}</button>
    <button type="button" id="undo" disabled>${t.undo}</button>
    <button type="button" id="restore-hidden" hidden>${t.restore}</button>
    <button type="button" id="media-guide">${t.media}</button>
    <p id="message" role="status"></p>
  </div>
</header>
<div id="style-popover" class="panel" popover="auto">
  <div class="panel-head"><h2>${t.style}</h2><button type="button" popovertarget="style-popover" popovertargetaction="hide">${t.close}</button></div>
  <fieldset><legend>${t.palette}</legend><div class="choices">
    ${styles.palettes.map(({ label, brand }, i) => `<button type="button" data-choice="palettes" value="${i}">${escapeHtml(label[lang])}
    <span class="palette" aria-hidden="true">${catalogSwatches.map((key) =>
      `<span style="--swatch:${escapeHtml(brand.colors.light[key])}"></span>`).join('')}</span></button>`).join('')}
  </div></fieldset>
  <fieldset><legend>${t.fonts}</legend><div class="choices">
    ${styles.fonts.map(({ label, brand }, i) => `<button type="button" data-choice="fonts" value="${i}">
    <span class="font-sample" style="font-family:${escapeHtml(brand.fonts[lang === 'ko' ? 'displayKo' : 'display'])},sans-serif">${escapeHtml(label[lang])}</span>
    <small>${escapeHtml(Object.values(brand.fonts).slice(0, 3).map((name) => name.slice(1, -1)).join(' · '))}</small></button>`).join('')}
  </div></fieldset>
  ${segment(t.radius, 'radius', ['none', 'md', 'lg'], t.radii)}
  ${segment(t.density, 'density', ['compact', 'balanced', 'airy'], t.densities)}
</div>
<aside id="notes-drawer" class="panel" aria-label="${t.notes}" hidden>
  <h2>${t.notes}</h2>
  <div class="notes-prompt" id="notes-prompt" hidden><p>${escapeHtml(t.copyNote)}</p>${copyButton(t.copy, t.notePrompt)}</div>
  <form id="drawer-pin-form">
    <p id="drawer-pin-target">${t.pinTarget}</p>
    <label>${t.note}<textarea id="drawer-pin-note" maxlength="4000" required></textarea></label>
    <button type="submit" id="drawer-save-pin" disabled>${t.savePin}</button>
  </form>
  <p id="no-pins">${t.noPins}</p><ul id="pins"></ul>
  <section id="deploy-review" hidden><h2>${t.deploy}</h2><ul id="deploy-approvals"></ul></section>
</aside>
<main class="stage">
  ${config.advanced ? `<details id="advanced"><summary>${t.debug}</summary><pre id="debug-data"></pre></details>` : ''}
  <div class="frame-wrap"><iframe id="preview" title="${t.preview}" sandbox="allow-same-origin allow-scripts"
    credentialless referrerpolicy="no-referrer" src="${escapeHtml(config.frameUrl)}"></iframe></div>
</main>
<div id="inline-edit-popover" class="panel" popover="manual" role="dialog" aria-labelledby="pin-target">
  <div class="panel-head"><h2 id="pin-target">${t.pinTarget}</h2><button type="button" id="edit-close">${t.close}</button></div>
  <form id="edit-form">
    <label><span id="edit-field">${t.text}</span><textarea id="edit-text" rows="2"></textarea></label>
    <label id="edit-link-row" hidden>${t.ctaHref}<input id="edit-link" inputmode="url"></label>
    <p id="edit-error" role="status"></p><button type="submit" id="edit-save">${t.save}</button>
  </form>
  <div class="actions">
    <button type="button" id="edit-layout">${t.layout}</button><button type="button" id="edit-hide">${t.hide}</button>
    <button type="button" id="edit-media">${t.replace}</button><button type="button" id="edit-remove">${t.remove}</button>
  </div>
  <form id="pin-form"><label>${t.note}<textarea id="pin-note" maxlength="4000" required></textarea></label>
    <button type="submit" id="save-pin">${t.savePin}</button></form>
</div>
<dialog id="media-key-guide" aria-labelledby="media-title">
  <div class="panel-head"><h2 id="media-title">${t.media}</h2><form method="dialog"><button>${t.close}</button></form></div>
  <div class="media-primary"><p>${escapeHtml(t.mediaHelp)}</p>${copyButton(t.copy, t.mediaPrompt, 'media-copy')}</div>
  <p id="media-slot"></p><p id="media-feedback" role="status"></p><p>${t.mediaSecurity}</p>
  <details><summary>${t.keySetup}</summary><p>${t.keyHelp}</p><ul>
    ${providers.map(([label, key, url]) => {
      const pwsh = '$env:' + key + ' = "YOUR_KEY"'
      const zsh = 'export ' + key + '="YOUR_KEY"'
      return `<li><a href="${url}" target="_blank" rel="noopener noreferrer">${label} (${key})</a>
        ${label === 'Pexels' ? '<span class="badge">' + t.pexelsLimit + '</span>' : ''}
        <code>${escapeHtml(pwsh)}</code>${copyButton('PowerShell', pwsh)}
        <code>${escapeHtml(zsh)}</code>${copyButton('zsh', zsh)}</li>`
    }).join('')}
  </ul></details>
</dialog>
<script nonce="${escapeHtml(config.csrfNonce)}">(${studioApp.toString()})(${scriptJson({
    previewOrigin: config.previewOrigin, l2PreviewOrigin: config.l2PreviewOrigin, initial: config.initial,
    csrfNonce: config.csrfNonce, pinNonce: config.pinNonce, mode: config.mode, advanced: config.advanced, strings: t, choices: styles,
  })},${normalizeCtaHref.toString()});</script>
</body></html>`
}
