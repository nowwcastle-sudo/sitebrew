export function studioApp(config, normalizeCtaHref) {
  const { previewOrigin, l2PreviewOrigin, csrfNonce, pinNonce, initial, strings: t, choices } = config
  const get = (id) => document.getElementById(id)
  const frame = get('preview')
  const message = get('message')
  const routeSelect = get('route')
  const pinButton = get('pin-mode')
  const edit = get('inline-edit-popover')
  const editForm = get('edit-form')
  const editText = get('edit-text')
  const editLink = get('edit-link')
  const noteForm = get('pin-form')
  const noteText = get('pin-note')
  const drawerNote = get('drawer-pin-note')
  const dialog = get('media-key-guide')
  const darkPreference = matchMedia('(prefers-color-scheme: dark)')
  let state, route = initial.route, candidateId = initial.candidateId
  let pin, editField, assetId, pinMode = false, busy = false, refreshPending = false, generation = 0
  let notes = [], frameOrigin = initial.frameOrigin ?? previewOrigin
  let showMarks = false
  let loaded = frameKey(initial.revision)
  const currentView = () => state.candidates[candidateId]
  const report = (error) => { message.textContent = error.message ?? t.requestFailed }
  const activeTheme = (mode) => mode === 'system' ? (darkPreference.matches ? 'dark' : 'light') : mode
  const isChosen = () => candidateId === (state.ir.selectedCandidate ?? (config.mode === 'revise' ? initial.candidateId : null))
  const frameMessage = (type, fields) => {
    if (frameOrigin === previewOrigin) frame.contentWindow?.postMessage({ type, pinNonce, ...fields }, previewOrigin)
  }

  function frameKey(revision) {
    return [frameOrigin, candidateId, route, revision, showMarks ? 'marks' : 'clean'].join('|')
  }

  async function api(path, method = 'GET', data) {
    const response = await fetch('/api/' + path, {
      method,
      ...(data ? { headers: { 'Content-Type': 'application/json', 'X-Sitebrew-Nonce': csrfNonce },
        body: JSON.stringify(data) } : {}),
    })
    const result = await response.json()
    if (!response.ok) {
      if (response.status === 409) refreshPending = true
      throw new Error(result.message ?? t.requestFailed)
    }
    return result
  }

  function dismissEdit() {
    if (edit.matches(':popover-open')) edit.hidePopover()
    pin = undefined
    get('drawer-save-pin').disabled = true
    get('drawer-pin-target').textContent = t.pinTarget
  }

  function setPinMode() {
    pinButton.setAttribute('aria-pressed', String(pinMode))
    frameMessage('sitebrew:pin-mode', { enabled: pinMode })
  }

  function loadFrame(themeRevision) {
    frameOrigin = state.l2CandidateId === candidateId && state.l2PreviewOrigin ? state.l2PreviewOrigin : previewOrigin
    pinButton.disabled = frameOrigin !== previewOrigin
    const key = frameKey(state.revision)
    if (key === loaded) return
    dismissEdit()
    if (themeRevision?.revision === state.revision && themeRevision.frame === loaded && frameOrigin === previewOrigin) {
      frameMessage('sitebrew:set-theme', { theme: activeTheme(currentView().brand.mode), revision: state.revision })
    } else {
      frame.src = frameOrigin + '/preview/' + candidateId + route.split('/').map(encodeURIComponent).join('/') +
        '?revision=' + state.revision + (showMarks ? '&marks=1' : '')
    }
    loaded = key
  }

  function updateView(themeRevision) {
    const { pages, sections, brand } = currentView()
    if (!pages.some((page) => page.route === route)) route = pages.find((page) => page.route === '/')?.route ?? pages[0].route
    routeSelect.replaceChildren(...pages.map((page) => new Option(page.title, page.route)))
    routeSelect.value = route
    get('undo').disabled = state.revision < 2
    get('stage-cta').textContent = isChosen() ? t.stageRevise : t.stageCompare
    const hidden = Object.values(sections).filter(({ hidden }) => hidden)
    get('restore-hidden').hidden = !hidden.length
    get('restore-hidden').textContent = t.restore + ' (' + hidden.length + ')'
    get('theme-toggle').setAttribute('aria-pressed', String(activeTheme(brand.mode) === 'dark'))
    if (get('debug-data')) get('debug-data').textContent = JSON.stringify({
      revision: state.revision, candidateId, design: state.designs[candidateId],
    }, null, 2)
    document.querySelectorAll('[data-candidate]').forEach((button) => {
      const id = button.dataset.candidate
      const design = state.designs[id]
      button.setAttribute('aria-pressed', String(id === candidateId))
      button.querySelector('[data-recipe-name]').textContent = design.recipeName
      button.querySelector('[data-mood]').textContent = design.mood
      for (const dot of button.querySelectorAll('[data-swatch]')) {
        dot.style.setProperty('--swatch', design[activeTheme(design.mode)][dot.dataset.swatch] ?? 'transparent')
        dot.hidden = Boolean(design.designed)
      }
    })
    document.querySelectorAll('[data-brand]').forEach((button) =>
      button.setAttribute('aria-pressed', String(brand[button.dataset.brand] === button.value)))
    const added = state.designs[candidateId].addedText ?? []
    get('added-text').hidden = !added.length
    const everyone = Object.values(state.designs).reduce((count, design) => count + (design.addedText?.length ?? 0), 0)
    get('waiting-count').textContent = t.waiting.replace('{n}', added.length).replace('{all}', everyone)
    const toggle = get('marks-toggle')
    toggle.textContent = showMarks ? toggle.dataset.hide : toggle.dataset.show
    toggle.setAttribute('aria-pressed', String(showMarks))
    toggle.onclick = () => { showMarks = !showMarks; updateView() }
    const decideItem = (text, action, extra = {}) => mutate('design/review', 'POST', { candidateId, review: { action, sentence: text, ...extra } })
    const row = ({ route, text, shown, why }) => {
      const item = document.createElement('li')
      const label = document.createElement('span')
      label.textContent = (shown ?? text) + (route === '/' ? '' : ' (' + route + ')')
      if (why && t.why?.[why]) { const reason = document.createElement('small'); reason.textContent = ' — ' + t.why[why]; label.append(reason) }
      const button = (name, run) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.addEventListener('click', run); return b }
      const field = document.createElement('input')
      field.value = text; field.hidden = true; field.setAttribute('aria-label', t.reviewEdit)
      const save = button(t.save, () => { if (field.value.trim()) decideItem(text, 'edit', { text: field.value }) })
      save.hidden = true
      const edit = button(t.reviewEdit, () => { field.hidden = false; save.hidden = false; field.focus() })
      item.append(label, ' ', button(t.reviewAccept, () => decideItem(text, 'accept')), ' ', edit, ' ', button(t.reviewRemove, () => decideItem(text, 'remove')), ' ', field, save)
      return item
    }
    const high = added.filter((item) => item.risk === 'high')
    const low = added.filter((item) => item.risk !== 'high')
    const lowBox = document.createElement('li')
    if (low.length) {
      const details = document.createElement('details')
      const summary = document.createElement('summary')
      summary.textContent = t.reviewLow + ' (' + low.length + ')'
      const inner = document.createElement('ul')
      inner.replaceChildren(...low.map(row))
      const all = document.createElement('button')
      all.type = 'button'; all.textContent = t.reviewAcceptLow
      all.addEventListener('click', () => mutate('design/review', 'POST', { candidateId, review: { action: 'accept-low' } }))
      details.append(summary, inner, all)
      lowBox.append(details)
    }
    // Important sentences are settled by kind, so the owner makes a handful of decisions, not one per sentence.
    const kinds = [...new Set(high.map((item) => item.why ?? 'rule'))]
    const groupBox = (kind) => {
      const members = high.filter((item) => (item.why ?? 'rule') === kind)
      const box = document.createElement('li')
      const details = document.createElement('details')
      details.open = true
      const summary = document.createElement('summary')
      summary.textContent = (t.why?.[kind] ?? kind) + ' (' + members.length + ')'
      const inner = document.createElement('ul')
      inner.replaceChildren(...members.map(row))
      const button = (name, action) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.addEventListener('click', () => mutate('design/review', 'POST', { candidateId, review: { action, reason: kind } })); return b }
      details.append(summary, inner, button(t.reviewAcceptGroup, 'accept-reason'), ' ', button(t.reviewRemoveGroup, 'remove-reason'))
      box.append(details)
      return box
    }
    get('added-text-list').replaceChildren(...kinds.map(groupBox), ...(low.length ? [lowBox] : []))
    get('style-toggle').hidden = Boolean(state.designs[candidateId].designed)
    loadFrame(themeRevision)
  }

  async function refresh(themeRevision) {
    const read = ++generation
    const latest = await api('ir')
    if (read !== generation) return
    if ((latest.l2PreviewOrigin ?? null) !== (l2PreviewOrigin ?? null)) {
      location.reload()
      return
    }
    state = latest
    updateView(themeRevision)
  }

  async function refreshApprovals() {
    const { approvals } = await api('deploy/approvals')
    get('deploy-approvals').replaceChildren(...approvals.map(({ approvalId, target, visibility, artifactHash, expectedRevision }) => {
      const item = document.createElement('li')
      const details = document.createElement('p')
      details.textContent = [target, visibility, artifactHash].join(' · ')
      const button = document.createElement('button')
      button.textContent = t.approve
      button.addEventListener('click', async () => {
        button.disabled = true
        try {
          await api('deploy/approve', 'POST', { approvalId, target, visibility, artifactHash, expectedRevision })
          await refreshApprovals()
          message.textContent = t.approved
        } catch (error) {
          report(error)
          button.disabled = false
          if (refreshPending) refresh().catch(report)
        }
      })
      item.append(details, button)
      return item
    }))
    get('deploy-review').hidden = approvals.length === 0
  }

  async function refreshPins() {
    const { pins } = await api('pins')
    notes = pins
    get('pins').replaceChildren(...notes.map(({ note, status, candidateId, sectionId }) => {
      const item = document.createElement('li')
      const title = document.createElement('strong')
      title.textContent = note
      const details = document.createElement('small')
      details.textContent = candidateId.toUpperCase() + ' / ' + sectionId + ' · ' + t.pinStatuses[status]
      item.append(title, details)
      return item
    }))
    const count = notes.filter(({ status }) => status === 'open').length
    get('notes-count').textContent = count
    get('notes-prompt').hidden = count === 0
    get('no-pins').hidden = notes.length > 0
  }

  async function mutate(path, method, data, themeFrame) {
    if (!state || busy) return false
    busy = true
    message.textContent = ''
    try {
      const result = await api(path, method, { expectedRevision: state.revision, ...data })
      if (path === 'pins') await refreshPins()
      else {
        refreshPending = false
        await refresh(themeFrame ? { frame: themeFrame, revision: result.revision } : undefined)
      }
      return true
    } catch (error) {
      report(error)
      return false
    } finally {
      busy = false
      if (refreshPending) {
        refreshPending = false
        refresh().catch(report)
      }
    }
  }

  const patch = (changes, themeFrame) => mutate('ir/dial', 'PATCH', { patch: { candidateId, ...changes } }, themeFrame)
  const patchSection = (changes) => patch({ sectionOverrides: { [pin.sectionId]: changes } })

  async function copy(value) {
    try {
      await navigator.clipboard.writeText(value)
      message.textContent = t.copied
      return true
    } catch {
      message.textContent = t.copyFailed
      return false
    }
  }

  function openGuide(id) {
    get('media-slot').textContent = id ? currentView().assets[id]?.alt ?? '' : ''
    get('media-copy').dataset.copy = id ? t.mediaPrompt + ' (' + id + ')' : t.mediaPrompt
    if (!dialog.open) dialog.showModal()
  }

  function checkEdit() {
    const missing = ['headline', 'title'].includes(editField) && !editText.value.trim()
    const badUrl = !get('edit-link-row').hidden && normalizeCtaHref(editLink.value) === null
    const error = missing ? t.required : badUrl ? t.urlInvalid : ''
    get('edit-error').textContent = error
    get('edit-save').disabled = Boolean(error)
    return !error
  }

  function openEdit(data, page) {
    const section = currentView().sections[data.sectionId]
    if (!section || !data.rect || !['left', 'top', 'width', 'height'].every((key) => Number.isFinite(data.rect[key]))) return
    const { props } = section
    pin = { candidateId, pageId: page.id, sectionId: section.id, elementId: data.elementId, baseRevision: state.revision }
    const label = page.title + ' / ' + data.label.slice(0, 160)
    get('pin-target').textContent = label
    get('drawer-pin-target').textContent = label
    get('drawer-save-pin').disabled = false
    editField = { headline: props.headline != null || props.title == null ? 'headline' : 'title',
      subheadline: 'subheadline', body: 'body', cta: 'ctaLabel', 'cta-secondary': 'secondaryCtaLabel' }[pin.elementId]
    const cta = ['ctaLabel', 'secondaryCtaLabel'].includes(editField)
    editText.value = editField ? props[editField] ?? data.label : ''
    editLink.value = cta ? props[editField.replace('Label', 'Href')] ?? '' : ''
    assetId = section.assetIds.includes(data.assetId) ? data.assetId :
      section.assetIds.find((id) => currentView().assets[id].source !== 'empty') ?? section.assetIds[0]
    const topology = data.sectionTopology
    const editableSection = Object.hasOwn(state.ir.sections, section.id)
    const family = topology === 'content/editorial' ? state.designs[candidateId].sectionFamilies[section.id] : topology?.split('/')[0]
    const layouts = choices.topologies[family] ?? []
    const nextLayout = layouts[(layouts.indexOf(topology) + 1) % layouts.length]
    get('edit-layout').hidden = !editableSection || !nextLayout || nextLayout === topology
    get('edit-layout').value = nextLayout ?? ''
    editForm.hidden = !editField || !editableSection
    editText.disabled = editForm.hidden
    get('edit-field').textContent = ['headline', 'title'].includes(editField) ? t.headline : t[editField] ?? t.text
    get('edit-link-row').hidden = !cta
    get('edit-hide').hidden = !editableSection
    get('edit-media').hidden = !assetId
    get('edit-remove').hidden = !assetId || !editableSection || !data.hasImage
    noteText.value = ''
    checkEdit()
    if (!edit.matches(':popover-open')) edit.showPopover()
    const bounds = frame.getBoundingClientRect()
    const x = bounds.left + frame.clientLeft + data.rect.left + Math.min(data.rect.width, 28)
    const bottom = bounds.top + frame.clientTop + data.rect.top + data.rect.height + 8
    edit.style.left = Math.max(8, Math.min(x, innerWidth - edit.offsetWidth - 8)) + 'px'
    edit.style.top = Math.max(8, Math.min(bottom, innerHeight - edit.offsetHeight - 8)) + 'px'
    if (editForm.hidden) get('edit-close').focus()
    else editText.focus({ preventScroll: true })
  }

  document.querySelectorAll('[data-candidate]').forEach((button) => button.addEventListener('click', () => {
    if (!state || busy) return
    candidateId = button.dataset.candidate
    updateView()
  }))
  document.querySelectorAll('[data-width]').forEach((button) => button.addEventListener('click', () => {
    dismissEdit()
    frame.style.width = button.dataset.width === '1440' ? 'min(100%, 1440px)' : button.dataset.width + 'px'
    document.querySelectorAll('[data-width]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)))
  }))
  document.querySelectorAll('[data-brand]').forEach((button) => button.addEventListener('click', () =>
    patch({ brand: { [button.dataset.brand]: button.value } })))
  document.querySelectorAll('[data-choice]').forEach((button) => button.addEventListener('click', () =>
    patch({ brand: choices[button.dataset.choice][Number(button.value)].brand })))
  document.querySelectorAll('[data-copy]').forEach((button) => button.addEventListener('click', () =>
    copy(button.dataset.copy).then((ok) => {
      if (button.closest('dialog')) get('media-feedback').textContent = ok ? t.copied : t.copyFailed + ' ' + button.dataset.copy
    })))
  darkPreference.addEventListener('change', () => { if (state) updateView() })
  get('undo').addEventListener('click', () => mutate('undo', 'POST'))
  get('restore-hidden').addEventListener('click', () => patch({ sectionOverrides: Object.fromEntries(
    Object.entries(currentView().sections).filter(([id, { hidden }]) => hidden && Object.hasOwn(state.ir.sections, id))
      .map(([id]) => [id, { hidden: false }])) }))
  get('theme-toggle').addEventListener('click', async () => {
    if (!state || busy) return
    const previous = activeTheme(currentView().brand.mode)
    const theme = previous === 'dark' ? 'light' : 'dark'
    const themedFrame = loaded
    frameMessage('sitebrew:set-theme', { theme })
    get('theme-toggle').setAttribute('aria-pressed', String(theme === 'dark'))
    if (!await patch({ brand: { mode: theme } }, themedFrame) && loaded === themedFrame) {
      frameMessage('sitebrew:set-theme', { theme: previous })
      get('theme-toggle').setAttribute('aria-pressed', String(previous === 'dark'))
    }
  })
  get('stage-cta').addEventListener('click', async () => {
    if (!state || busy) return
    if (!isChosen()) {
      await mutate('pick', 'POST', { candidateId })
      return
    }
    await refreshApprovals().catch(report)
    if (!get('deploy-review').hidden) {
      get('notes-drawer').hidden = false
      get('notes-toggle').setAttribute('aria-expanded', 'true')
      get('deploy-review').scrollIntoView({ block: 'nearest' })
    } else if (!await copy(t.exportPrompt)) message.textContent = t.exportPrompt
  })
  get('notes-toggle').addEventListener('click', () => {
    const drawer = get('notes-drawer')
    drawer.hidden = !drawer.hidden
    get('notes-toggle').setAttribute('aria-expanded', String(!drawer.hidden))
  })
  pinButton.addEventListener('click', () => {
    pinMode = !pinMode
    setPinMode()
    if (!pinMode) dismissEdit()
  })
  routeSelect.addEventListener('change', () => { route = routeSelect.value; loadFrame() })
  frame.addEventListener('load', setPinMode)
  get('media-guide').addEventListener('click', () => openGuide())
  get('edit-close').addEventListener('click', dismissEdit)
  get('edit-layout').addEventListener('click', (event) => patchSection({ topologyId: event.currentTarget.value }))
  get('edit-hide').addEventListener('click', () => patchSection({ hidden: true }))
  get('edit-media').addEventListener('click', () => openGuide(assetId))
  get('edit-remove').addEventListener('click', () => patchSection({
    assetIds: currentView().sections[pin.sectionId].assetIds.filter((id) => id !== assetId),
  }))
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !dialog.open && edit.matches(':popover-open')) dismissEdit()
  })
  for (const input of [editText, editLink]) input.addEventListener('input', checkEdit)
  editForm.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!pin || !editField || !checkEdit()) return
    const props = { [editField]: editText.value.trim() }
    if (!get('edit-link-row').hidden) props[editField.replace('Label', 'Href')] = normalizeCtaHref(editLink.value)
    patchSection({ props })
  })
  async function savePin(textarea) {
    const note = textarea.value.trim()
    if (pin && note && await mutate('pins', 'POST', { ...pin, note })) {
      textarea.value = ''
      dismissEdit()
      get('notes-drawer').hidden = false
      get('notes-toggle').setAttribute('aria-expanded', 'true')
    }
  }
  noteForm.addEventListener('submit', (event) => {
    event.preventDefault()
    savePin(noteText)
  })
  get('drawer-pin-form').addEventListener('submit', (event) => {
    event.preventDefault()
    savePin(drawerNote)
  })
  addEventListener('message', (event) => {
    const data = event.data
    if (frameOrigin !== previewOrigin || event.source !== frame.contentWindow || event.origin !== previewOrigin ||
        data?.pinNonce !== pinNonce || !state || data.candidateId !== candidateId) return
    if (data.type === 'sitebrew:open-media-guide' && Object.hasOwn(currentView().assets, data.assetId)) {
      openGuide(data.assetId)
      return
    }
    if (data.baseRevision !== state.revision) return
    const page = currentView().pages.find(({ id }) => id === data.pageId)
    if (!page) return
    if (data.type === 'sitebrew:preview-ready') {
      route = page.route
      loaded = frameKey(state.revision)
      routeSelect.value = route
      setPinMode()
    }
    if (data.type === 'sitebrew:pin-select' && pinMode && typeof data.sectionId === 'string' &&
        typeof data.elementId === 'string' && typeof data.label === 'string') openEdit(data, page)
  })
  history.replaceState(null, '', location.pathname + (config.advanced ? '?advanced=1' : ''))
  const events = new EventSource('/api/events')
  events.addEventListener('revision', () => {
    if (busy) refreshPending = true
    else refresh().catch(report)
  })
  events.addEventListener('connected', () => refresh().catch(report))
  events.addEventListener('l2-preview', () => refresh().catch(report))
  events.addEventListener('pin', () => { if (!busy) refreshPins().catch(report) })
  events.addEventListener('approval', () => refreshApprovals().catch(report))
  addEventListener('pagehide', () => events.close(), { once: true })
  refresh().catch(report)
  refreshPins().catch(report)
  refreshApprovals().catch(report)
}
