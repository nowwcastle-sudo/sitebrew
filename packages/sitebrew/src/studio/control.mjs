import { escapeHtml, scriptJson } from './shell.mjs'

function studioApp({ previewOrigin, csrfNonce, pinNonce, initial }) {
  const get = (id) => document.getElementById(id)
  const frame = get('preview')
  const message = get('message')
  const routeSelect = get('route')
  const sectionSelect = get('section')
  const dial = get('dial')
  const pinButton = get('pin-mode')
  let state, route = initial.route, pin, pinMode = false, busy = false, generation = 0
  let loaded = initial.candidateId + ':' + route + ':' + initial.revision
  const candidate = () => state.ir.selectedCandidate ?? 'a'
  const currentView = () => state.candidates[candidate()]
  const report = (error) => { message.textContent = error.message ?? String(error) }
  const options = (select, items, value) => {
    select.replaceChildren(...items.map(({ id, label }) => new Option(label, id)))
    if (items.some(({ id }) => id === value)) select.value = value
  }
  async function api(path, method = 'GET', data) {
    const response = await fetch('/api/' + path, {
      method,
      ...(data ? { headers: { 'Content-Type': 'application/json', 'X-Sitebrew-Nonce': csrfNonce },
        body: JSON.stringify(data) } : {}),
    })
    const result = await response.json()
    if (!response.ok) {
      if (response.status === 409) await refresh()
      throw new Error(result.message ?? 'Studio request failed.')
    }
    return result
  }
  function setPinMode() {
    pinButton.setAttribute('aria-pressed', String(pinMode))
    frame.contentWindow?.postMessage({ type: 'sitebrew:pin-mode', enabled: pinMode, pinNonce }, previewOrigin)
  }
  function loadFrame() {
    const key = candidate() + ':' + route + ':' + state.revision
    if (key === loaded) return
    loaded = key
    frame.src = previewOrigin + '/preview/' + candidate() + route.split('/').map(encodeURIComponent).join('/') +
      '?revision=' + state.revision
  }
  function updateCopy() {
    const props = currentView().sections[sectionSelect.value]?.props ?? {}
    for (const field of ['headline', 'subheadline', 'ctaLabel']) dial.elements[field].value = props[field] ?? ''
    get('copy').disabled = !sectionSelect.value
  }
  function updateSections() {
    const view = currentView()
    const page = view.pages.find((item) => item.route === route)
    options(sectionSelect, page.sectionIds.map((id) => ({ id,
      label: view.sections[id].props.headline || view.sections[id].props.title || id })), sectionSelect.value)
    updateCopy()
  }
  async function refresh() {
    const read = ++generation
    const latest = await api('ir')
    if (read !== generation) return
    state = latest
    const { pages, brand } = currentView()
    if (!pages.some((page) => page.route === route)) route = pages.find((page) => page.route === '/')?.route ?? pages[0].route
    options(routeSelect, pages.map((page) => ({ id: page.route, label: page.title })), route)
    get('revision').textContent = 'Revision ' + state.revision
    const truth = get('truth')
    truth.textContent = state.truthGate.ok ? 'Truth Gate passed' : 'Truth Gate blocked'
    truth.dataset.passed = String(state.truthGate.ok)
    truth.title = state.truthGate.blockers.map(({ code }) => code).join('\n')
    get('undo').disabled = state.revision < 2
    document.querySelectorAll('[data-candidate]').forEach((button) =>
      button.setAttribute('aria-pressed', String(button.dataset.candidate === candidate())))
    for (const key of ['primary', 'secondary']) dial.elements[key].value = brand.colors[key] ?? ''
    for (const key of ['display', 'body']) dial.elements[key].value = brand.fonts[key]
    for (const key of ['radius', 'density', 'mode']) dial.elements[key].value = brand[key]
    updateSections()
    loadFrame()
    if (pin?.baseRevision !== state.revision) {
      pin = undefined
      get('pin-target').textContent = 'Select an element in the preview.'
      get('save-pin').disabled = true
    }
    await refreshApprovals()
  }
  async function refreshApprovals() {
    const { approvals } = await api('deploy/approvals')
    get('deploy-approvals').replaceChildren(...approvals.map(({ approvalId, target, visibility, artifactHash, expectedRevision }) => {
      const item = document.createElement('li')
      const details = document.createElement('p')
      details.textContent = [target, visibility, artifactHash].join(' · ')
      details.style.overflowWrap = 'anywhere'
      const button = document.createElement('button')
      button.textContent = 'Approve deployment'
      button.addEventListener('click', async () => {
        button.disabled = true
        try {
          await api('deploy/approve', 'POST', { approvalId, target, visibility, artifactHash, expectedRevision })
          await refreshApprovals()
          message.textContent = 'Deployment approved.'
        } catch (error) {
          report(error)
          button.disabled = false
        }
      })
      item.append(details, button)
      return item
    }))
    get('deploy-review').hidden = approvals.length === 0
  }
  async function refreshPins() {
    const { pins } = await api('pins')
    const items = pins.map(({ note, status, candidateId, pageId, sectionId, elementId }) => {
      const item = document.createElement('li')
      const title = document.createElement('strong')
      title.textContent = note
      const details = document.createElement('small')
      details.textContent = candidateId.toUpperCase() + ' / ' + pageId + ' / ' + sectionId +
        ' / ' + elementId + ' · ' + status
      item.append(title, details)
      return item
    })
    get('pins').replaceChildren(...items)
    get('no-pins').hidden = items.length !== 0
  }
  async function mutate(path, method, data) {
    if (!state || busy) return false
    busy = true
    message.textContent = ''
    try {
      await api(path, method, { expectedRevision: state.revision, ...data })
      if (path === 'pins') await refreshPins()
      else await refresh()
      return true
    } catch (error) {
      report(error)
      return false
    } finally {
      busy = false
    }
  }
  document.querySelectorAll('[data-candidate]').forEach((button) => button.addEventListener('click',
    () => mutate('pick', 'POST', { candidateId: button.dataset.candidate })))
  document.querySelectorAll('[data-width]').forEach((button) => button.addEventListener('click', () => {
    frame.style.width = button.dataset.width + 'px'
    document.querySelectorAll('[data-width]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)))
  }))
  get('undo').addEventListener('click', () => mutate('undo', 'POST'))
  pinButton.addEventListener('click', () => { pinMode = !pinMode; setPinMode() })
  routeSelect.addEventListener('change', () => { route = routeSelect.value; updateSections(); loadFrame() })
  sectionSelect.addEventListener('change', updateCopy)
  frame.addEventListener('load', setPinMode)
  addEventListener('message', (event) => {
    const data = event.data
    if (event.source !== frame.contentWindow || event.origin !== previewOrigin ||
        data?.pinNonce !== pinNonce || !state || data.candidateId !== candidate() || data.baseRevision !== state.revision) return
    const page = currentView().pages.find(({ id }) => id === data.pageId)
    if (!page) return
    if (data.type === 'sitebrew:preview-ready') {
      route = page.route
      loaded = candidate() + ':' + route + ':' + state.revision
      routeSelect.value = route
      updateSections()
      setPinMode()
    }
    if (data.type !== 'sitebrew:pin-select' || !pinMode || typeof data.sectionId !== 'string' ||
        typeof data.elementId !== 'string' || typeof data.label !== 'string') return
    pin = { candidateId: data.candidateId, pageId: page.id, sectionId: data.sectionId,
      elementId: data.elementId, baseRevision: data.baseRevision }
    get('pin-target').textContent = page.title + ' / ' + data.label.slice(0, 160)
    get('save-pin').disabled = false
    get('pin-note').focus()
  })
  dial.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!state) return
    const values = new FormData(dial)
    const view = currentView()
    const brand = {}
    for (const [group, fields] of [['colors', ['primary', 'secondary']], ['fonts', ['display', 'body']]]) {
      const changes = Object.fromEntries(fields.filter((key) => values.get(key) &&
        values.get(key) !== view.brand[group][key]).map((key) => [key, values.get(key)]))
      if (Object.keys(changes).length) brand[group] = changes
    }
    for (const key of ['radius', 'density', 'mode']) {
      if (values.get(key) !== view.brand[key]) brand[key] = values.get(key)
    }
    const section = view.sections[sectionSelect.value]
    const props = section ? Object.fromEntries(['headline', 'subheadline', 'ctaLabel']
      .filter((key) => values.get(key) !== (section.props[key] ?? '')).map((key) => [key, values.get(key)])) : {}
    const patch = {
      ...(Object.keys(brand).length ? { brand } : {}),
      ...(Object.keys(props).length ? { sectionOverrides: { [section.id]: { props } } } : {}),
    }
    if (Object.keys(patch).length) mutate('ir/dial', 'PATCH', { patch })
  })
  get('pin-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    const note = get('pin-note')
    if (pin && await mutate('pins', 'POST', { ...pin, note: note.value })) {
      note.value = ''
      get('save-pin').disabled = true
      get('pin-target').textContent = 'Select another element in the preview.'
      pin = undefined
    }
  })
  if (location.search) history.replaceState(null, '', location.pathname)
  const events = new EventSource('/api/events')
  events.addEventListener('revision', () => { if (!busy) refresh().catch(report) })
  events.addEventListener('pin', () => { if (!busy) refreshPins().catch(report) })
  events.addEventListener('approval', () => { refreshApprovals().catch(report) })
  addEventListener('pagehide', () => events.close(), { once: true })
  refresh().catch(report)
  refreshPins().catch(report)
}

const choice = (key, label, options) => `<label>${label}<select name="${key}">
${options.map((value) => `<option value="${value}">${value}</option>`).join('')}</select></label>`

export function renderControlHtml(config) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sitebrew Studio</title>
<style>
*{box-sizing:border-box}html{color-scheme:light}body{margin:0;font:14px/1.45 system-ui,sans-serif;color:#15213a;background:#e9edf3}
button,input,select,textarea{font:inherit;color:inherit}button,select{cursor:pointer}button:disabled{cursor:default;opacity:.55}
button,select,input,textarea{border:1px solid #c7d0dd;border-radius:6px;background:white;padding:8px 10px;min-height:44px}
button[aria-pressed=true],button[type=submit]{background:#173e78;color:#fff;border-color:#173e78}
button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,iframe:focus-visible{outline:2px solid #1d64c8;outline-offset:2px}
.toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:10px 16px;padding:12px 18px;background:#fff;border-bottom:1px solid #cbd5e1}
.brand{font-size:16px;margin:0;margin-right:12px}.group{display:flex;gap:4px}.status{margin-left:auto;display:flex;gap:10px;align-items:center}
#truth{padding:4px 8px;border-radius:5px;background:#fff0d0;color:#6d3d00}#truth[data-passed=true]{background:#e5f3eb;color:#205436}
.layout{display:grid;grid-template-columns:minmax(16rem,19rem) minmax(0,1fr);min-height:calc(100dvh - 70px)}
aside{padding:18px;background:#fafbfe;border-right:1px solid #cbd5e1}h2{font-size:16px;margin:0 0 10px}h3{font-size:14px;margin:0}
h2 small,small{font-weight:400;color:#4a5971}aside form,label,fieldset{display:grid;gap:7px}label{align-content:start}
input,select,textarea{width:100%;min-width:0}textarea{resize:vertical}fieldset{margin:8px 0;padding:0;border:0;min-width:0}legend{margin-bottom:8px}
.pairs{display:grid;grid-template-columns:1fr 1fr;gap:8px}.pins{margin-top:22px;padding-top:16px;border-top:1px solid #cbd5e1}
.pins p{margin:0}.pins ul{padding-left:20px;overflow-wrap:anywhere}.pins li small{display:block}.pins textarea{min-height:66px}
.stage{padding:14px;min-width:0;overflow:auto}.stage-bar{display:flex;align-items:center;gap:12px;min-height:48px;margin:0 0 10px}
.stage-bar label{display:flex;align-items:center;gap:8px}.stage-bar select{min-width:9rem}.stage-bar p{margin:0;color:#92242b}
.frame-wrap{overflow:auto}iframe{display:block;width:1440px;height:calc(100dvh - 140px);min-height:360px;
margin:0 auto;background:#fff;border:0;border-radius:8px}
@media(max-width:760px){.layout{display:flex;flex-direction:column}.stage{order:-1}.status{margin-left:0}iframe{height:60dvh}}
</style></head>
<body>
<header class="toolbar">
  <h1 class="brand">Sitebrew Studio</h1>
  <div class="group" role="group" aria-label="Candidate">
    <button data-candidate="a" aria-pressed="true">Candidate A</button><button data-candidate="b" aria-label="Candidate B" aria-pressed="false">B</button><button data-candidate="c" aria-label="Candidate C" aria-pressed="false">C</button>
  </div>
  <div class="group" role="group" aria-label="Viewport width">
    <button data-width="1440" aria-pressed="true">1440</button><button data-width="768" aria-pressed="false">768</button><button data-width="375" aria-pressed="false">375</button>
  </div>
  <button id="pin-mode" aria-pressed="false">Pin Mode</button><button id="undo" disabled>Undo</button>
  <div class="status"><span id="revision"></span><span id="truth"></span></div>
</header>
<div class="layout">
  <aside><h2>Design Dial <small>0 LLM tokens</small></h2>
    <form id="dial">
      <div class="pairs"><label>Primary color<input name="primary" placeholder="#245e50"></label><label>Secondary color<input name="secondary" placeholder="#d1e1d9"></label>
      <label>Display font<input name="display" required></label><label>Body font<input name="body" required></label></div>
      ${choice('radius', 'Corner radius', ['none', 'sm', 'md', 'lg', 'full'])}
      ${choice('density', 'Spacing', ['compact', 'balanced', 'airy'])}
      ${choice('mode', 'Color mode', ['light', 'dark', 'system'])}
      <fieldset id="copy"><legend><h3>Section copy</h3></legend>
        <label>Section<select id="section"></select></label>
        <label>Headline<input name="headline"></label><label>Subheadline<input name="subheadline"></label>
        <label>Call to action<input name="ctaLabel"></label>
      </fieldset>
      <button type="submit">Apply changes</button>
    </form>
    <section class="pins"><h2>Pins</h2><form id="pin-form">
      <p id="pin-target">Select an element in the preview.</p>
      <label>Note<textarea id="pin-note" maxlength="4000" required></textarea></label>
      <button type="submit" id="save-pin" disabled>Save pin</button>
    </form><ul id="pins"></ul><p id="no-pins">No pins yet.</p></section>
    <section id="deploy-review" hidden><h2>Deployment approval</h2><ul id="deploy-approvals"></ul></section>
  </aside>
  <main class="stage"><div class="stage-bar"><label>Page <select id="route"></select></label>
    <p id="message" role="status"></p></div>
    <div class="frame-wrap"><iframe id="preview" title="Site preview" sandbox="allow-same-origin allow-scripts"
      credentialless referrerpolicy="no-referrer" src="${escapeHtml(config.frameUrl)}"></iframe></div>
  </main>
</div>
<script nonce="${escapeHtml(config.csrfNonce)}">(${studioApp.toString()})(${scriptJson(config)});</script>
</body></html>`
}
