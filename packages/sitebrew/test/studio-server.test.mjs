import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import test from 'node:test'
import { callTool } from '../src/cli/facade.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { resolveCandidate } from '../src/core/ir.mjs'
import { dialPatch, startStudioServer } from '../src/studio/server.mjs'
import { renderPreviewHtml } from '../src/studio/shell.mjs'
import { assertPortClosed, cli, multiPageArgs, withTemp } from './helpers.mjs'

const fetchLocal = (url, options) => fetch(url, { signal: AbortSignal.timeout(5000), ...options })

test('concurrent Studios keep independent sessions in the same host cookie jar', async () => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  mkdirSync(join(root, 'photos'))
  writeFileSync(join(root, 'photos/workshop.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  assert.equal((await callTool('sitebrew_compose_candidates', multiPageArgs(projectId), registry)).ok, true)

  const studios = []
  const cookies = new Map()
  const getIr = async (studio, entries = cookies.values()) => {
    const response = await fetchLocal(studio.controlOrigin + '/api/ir', {
      headers: { Cookie: [...entries].join('; '), 'Sec-Fetch-Site': 'same-origin' },
    })
    await response.arrayBuffer()
    return response.status
  }
  try {
    for (let i = 0; i < 2; i++) {
      const studio = await startStudioServer({ projectId, registry })
      studios.push(studio)
      const response = await fetchLocal(studio.launchUrl)
      await response.arrayBuffer()
      assert.equal(response.status, 200)
      const cookie = response.headers.get('set-cookie').split(';')[0]
      const name = cookie.split('=')[0]
      assert.equal(name, `sb_session_${studio.ports.control}`)
      cookies.set(name, cookie)
      assert.equal(await getIr(studio), 200)
    }
    assert.equal(cookies.size, 2, 'both Studio sessions survive in the same host cookie jar')
    const [first, second] = studios
    const [firstCookie, secondCookie] = cookies.values()
    assert.equal(await getIr(first), 200)
    assert.equal(await getIr(second), 200)
    assert.equal(await getIr(first, [secondCookie]), 401)
    assert.equal(await getIr(second, [firstCookie]), 401)
  } finally {
    await Promise.all(studios.map((studio) => studio.close()))
  }
}))

function hostStatus(origin, method) {
  return new Promise((resolve, reject) => {
    const req = request(origin, { method, headers: { Host: 'studio.invalid' }, signal: AbortSignal.timeout(5000) }, (res) => {
      res.resume().once('end', () => resolve(res.statusCode))
    })
    req.once('error', reject).end()
  })
}

test('Studio isolates origins, authenticates requests and streams revision and pin events until cleanup',
  async () => withTemp(async (root) => {
    const registry = new ProjectRegistry()
    const { projectId } = registry.registerProject({ projectDir: root })
    mkdirSync(join(root, 'photos'))
    writeFileSync(join(root, 'photos/workshop.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    const result = await callTool('sitebrew_compose_candidates', multiPageArgs(projectId), registry)
    assert.equal(result.ok, true, JSON.stringify(result.blockers))
    const studio = await startStudioServer({ projectId, registry })
    const { controlOrigin, previewOrigin, sessionToken, csrfNonce } = studio
    const auth = { 'X-Sitebrew-Token': sessionToken }
    const csrf = { 'X-Sitebrew-Nonce': csrfNonce, Origin: controlOrigin }
    const get = (path, headers = auth) => fetchLocal(controlOrigin + path, { headers })
    const send = (path, method, data, headers = csrf) => fetchLocal(controlOrigin + path, {
      method, headers: { ...auth, 'Content-Type': 'application/json', ...headers },
      body: typeof data === 'string' ? data : JSON.stringify(data),
    })
    const preview = (path) => fetchLocal(previewOrigin + path)
    let reader
    const expectStatus = async (promise, status) => {
      const res = await promise
      await res.arrayBuffer()
      assert.equal(res.status, status)
    }
    try {
      assert.notEqual(controlOrigin, previewOrigin)
      for (const method of ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS']) {
        assert.equal(await hostStatus(controlOrigin, method), 403)
      }
      assert.equal(await hostStatus(previewOrigin, 'GET'), 403)
      await expectStatus(get('/', {}), 401)
      await expectStatus(get('/api/ir', {}), 401)
      const launch = await fetchLocal(studio.launchUrl)
      assert.equal(launch.status, 200)
      const cookie = launch.headers.get('set-cookie')
      assert.ok(cookie.startsWith(`sb_session_${studio.ports.control}=`))
      assert.match(cookie, /; HttpOnly; SameSite=Strict; Path=\/$/)
      const controlHtml = await launch.text()
      assert.match(controlHtml, /<html lang="ko"/)
      assert.doesNotMatch(controlHtml, /id="dial"|data-axis=|Apply changes|id="advanced"/)
      assert.match(controlHtml, /id="inline-edit-popover"/)
      assert.equal([...controlHtml.matchAll(/data-choice="palettes"/g)].length, 5)
      assert.equal([...controlHtml.matchAll(/data-choice="fonts"/g)].length, 4)
      const guide = /<dialog id="media-key-guide"[\s\S]+?<\/dialog>/.exec(controlHtml)?.[0]
      assert.ok(guide)
      assert.doesNotMatch(guide, /<input\b/)
      assert.match(guide, /신규 발급 제한 가능/)
      for (const url of ['https://aistudio.google.com/apikey', 'https://platform.openai.com/api-keys',
        'https://console.x.ai', 'https://www.pexels.com/api/']) {
        assert.ok(guide.includes('href="' + url + '" target="_blank" rel="noopener noreferrer"'))
      }
      assert.match(launch.headers.get('content-security-policy'), /font-src 'self' data: https:\/\/fonts.gstatic.com https:\/\/cdn.jsdelivr.net/)
      const debug = await fetchLocal(studio.launchUrl + '&advanced=1')
      assert.match(await debug.text(), /<pre id="debug-data"/)
      assert.ok(controlHtml.includes('src="' + previewOrigin + '/preview/a/?revision=1"'))
      assert.match(controlHtml, /event.origin !== previewOrigin/)
      assert.match(controlHtml, /data\?\.pinNonce !== pinNonce/)
      await expectStatus(get('/api/ir', { Cookie: cookie.split(';')[0] }), 200)
      await expectStatus(get('/api/ir', { Cookie: cookie.split(';')[0], 'Sec-Fetch-Site': 'same-site' }), 401)
      await expectStatus(get('/api/ir', { Authorization: 'Bearer ' + sessionToken }), 200)
      const dial = { expectedRevision: 1, patch: { brand: { colors: { primary: '#1f6456' }, radius: 'lg' },
        sectionOverrides: { hero: { props: { headline: '새 공방 소식' } } } } }
      for (const headers of [
        { 'X-Sitebrew-Nonce': csrfNonce }, { ...csrf, Origin: previewOrigin }, { Origin: controlOrigin },
        { ...csrf, 'X-Sitebrew-Nonce': '1'.repeat(64) },
      ]) await expectStatus(send('/api/ir/dial', 'PATCH', dial, headers), 403)
      await expectStatus(send('/api/ir/dial', 'PATCH', '{'), 400)
      await expectStatus(send('/api/ir/dial', 'PATCH', ' '.repeat(1024 * 1024 + 1)), 413)
      await expectStatus(send('/api/ir/dial', 'PATCH', { expectedRevision: 1, patch: { brand: {
        fonts: { body: 'system-ui; color: blue' },
      } } }), 400)

      const page = await preview('/preview/a/')
      assert.equal(page.status, 200)
      assert.equal(page.headers.get('set-cookie'), null)
      assert.ok(page.headers.get('content-security-policy').includes('frame-ancestors ' + controlOrigin + ';'))
      assert.match(await page.text(), /오늘의 공예/)
      await expectStatus(preview('/api/ir'), 404)
      await expectStatus(preview('/preview/c/missing'), 404)
      await expectStatus(preview('/media/.sitebrew/site.ir.json'), 404)
      await expectStatus(preview('/media/%2e%2esitebrew%2fworkshop.svg'), 404)
      await expectStatus(preview('/media/%2e%73itebrew%2fworkshop.svg'), 404)
      const asset = await preview('/media/photos/workshop.svg')
      assert.equal(asset.headers.get('content-type'), 'image/svg+xml')
      assert.match(asset.headers.get('content-security-policy'), /sandbox/)
      assert.match(await asset.text(), /^<svg/)

      const events = await fetch(controlOrigin + '/api/events', { headers: auth, signal: AbortSignal.timeout(20000) })
      reader = events.body.getReader()
      assert.equal(events.status, 200)
      const decoder = new TextDecoder()
      let messages = ''
      const waitFor = async (event) => {
        while (!messages.includes('event: ' + event + '\n')) {
          const { value, done } = await reader.read()
          assert.equal(done, false, 'SSE closed before receiving ' + event)
          messages += decoder.decode(value, { stream: true })
        }
      }
      await waitFor('connected')
      const changed = await send('/api/ir/dial', 'PATCH', dial)
      assert.equal(changed.status, 200)
      assert.equal((await changed.json()).revision, 2)
      await waitFor('revision')
      const updated = await (await preview('/preview/a/')).text()
      assert.match(updated, /새 공방 소식/)
      assert.match(updated, /--sb-primary: #1f6456/)
      assert.match(updated, /--sb-radius: 1rem/)
      await expectStatus(send('/api/ir/dial', 'PATCH', dial), 409)
      const pin = { candidateId: 'a', pageId: 'home', sectionId: 'hero', elementId: 'headline',
        baseRevision: 2, note: 'Review this wording' }
      await expectStatus(send('/api/pins', 'POST', { ...pin, elementId: 'unknown' }), 400)
      const saved = await send('/api/pins', 'POST', pin)
      assert.equal(saved.status, 201)
      const { pin: { pinId } } = await saved.json()
      await waitFor('pin')
      const listed = await callTool('sitebrew_pins_list', { projectId }, registry)
      assert.equal(listed.data.pins[0].pinId, pinId)
      const ack = await callTool('sitebrew_pins_ack', { projectId, pinIds: [pinId], appliedRevision: 2 }, registry)
      assert.equal(ack.data.pins[0].status, 'acked')
      assert.equal((await (await get('/api/pins')).json()).pins[0].status, 'acked')
      const start = performance.now()
      const undone = await send('/api/undo', 'POST', { expectedRevision: 2 })
      assert.equal(undone.status, 200)
      const restored = await undone.json()
      assert.equal(restored.revision, 3)
      assert.equal(restored.ir.restoredFromRevision, 1)
      assert.ok(performance.now() - start < 1000)
      assert.match(await (await preview('/preview/a/')).text(), /오늘의 공예/)
      const pick = await send('/api/pick', 'POST', { expectedRevision: 3, candidateId: 'b' })
      assert.equal((await pick.json()).ir.selectedCandidate, 'b')
      const editB = await send('/api/ir/dial', 'PATCH', { ...dial, expectedRevision: 4 })
      assert.equal(editB.status, 200)
      await editB.arrayBuffer()
      assert.match(await (await preview('/preview/b/')).text(), /새 공방 소식/)
      await expectStatus(send('/api/deploy/approve', 'POST', {
        expectedRevision: 5, approvalId: 'approval-local', target: 'vercel',
      }), 404)
    } finally {
      const start = performance.now()
      await studio.close()
      await reader?.cancel().catch(() => {})
      reader?.releaseLock()
      assert.ok(performance.now() - start < 200)
    }
    for (const origin of [controlOrigin, previewOrigin]) await assertPortClosed(origin)
  }))

test('Design Dial isolates candidate copy, colors, fonts, layouts, visibility and asset removal', () => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  const { data: { ir } } = await callTool('sitebrew_compose_candidates', multiPageArgs(projectId), registry, { env: {} })
  const colors = { accent: '#164e63', light: { background: '#ffffff', foreground: '#111111' },
    dark: { background: '#111111', foreground: '#ffffff' } }
  const fonts = { display: 'Young Serif', displayKo: 'Song Myung', body: 'Pretendard', mono: 'IBM Plex Mono' }
  const next = dialPatch(ir, { candidateId: 'a', recipeId: 'r13-folio', axes: { radius: 'R2' },
    brand: { colors, fonts, mode: 'dark', density: 'airy', radius: 'md' },
    copyDelta: { ctaLabel: 'Find out more' },
    sectionOverrides: { hero: { topologyId: 'hero/twin-panels', props: {
      headline: '편집한 제목 <script>plain text</script>', subheadline: '새 문구', ctaHref: ' /pricing ',
      secondaryCtaLabel: '도움말', secondaryCtaHref: '#help',
    } }, footer: { hidden: true } }, assets: { workshop: null },
  })
  assert.deepEqual(next.brand, ir.brand)
  assert.deepEqual(next.sections, ir.sections)
  assert.deepEqual(next.assets, ir.assets)
  for (const id of ['b', 'c']) assert.deepEqual(resolveCandidate(next, id), resolveCandidate(ir, id))
  const edited = resolveCandidate(next, 'a')
  assert.deepEqual(edited.brand.fonts, fonts)
  assert.equal(edited.brand.colors.accent, colors.accent)
  assert.equal(edited.recipeId, 'r13-folio')
  assert.equal(edited.sections.hero.props.ctaHref, '/pricing')
  assert.equal(edited.sections.footer.hidden, true)
  assert.deepEqual(edited.sections.hero.assetIds, [])
  const html = renderPreviewHtml(next, { candidateId: 'a' })
  assert.match(html, /data-sb-topology="hero\/twin-panels"/)
  assert.match(html, /&lt;script&gt;plain text&lt;\/script&gt;/)
  assert.doesNotMatch(html, /<script>plain text|<footer/)
  for (const bad of ['javascript:alert(1)', 'java\nscript:alert(1)', '//outside.test/', '/\\outside.test/']) {
    assert.throws(() => dialPatch(ir, { sectionOverrides: { hero: { props: { ctaHref: bad } } } }), { code: 'INVALID_INPUT' })
  }
  assert.throws(() => dialPatch(ir, { sectionOverrides: { hero: { props: { headline: '   ' } } } }), { code: 'INVALID_INPUT' })
  assert.throws(() => dialPatch(ir, { sectionOverrides: { hero: { topologyId: 'pricing/tier-matrix' } } }), { code: 'INVALID_INPUT' })
  assert.throws(() => dialPatch(ir, { brand: { colors: { light: { foreground: '#ffffff', background: '#ffffff' } } } }),
    { code: 'INVALID_INPUT' })
}))

test('Studio mtime polling reloads a separate CLI media import and announces it over SSE', () => withTemp(async (root) => {
  const registry = new ProjectRegistry()
  const { projectId } = registry.registerProject({ projectDir: root })
  const composed = await callTool('sitebrew_compose_candidates', multiPageArgs(projectId), registry, { env: {} })
  assert.equal(composed.ok, true)
  assert.deepEqual(composed.data.missingMediaSlots, [{
    assetId: 'workshop', slotType: 'real-required', alt: '공방 내부', sectionIds: ['hero'],
    recommendedAspect: '16:9', promptHint: '공방 내부',
  }])
  const studio = await startStudioServer({ projectId, registry })
  let stream
  try {
    assert.match(await (await fetchLocal(studio.previewOrigin + '/preview/a/')).text(), /data-sb-empty-media="true"/)
    const events = await fetchLocal(studio.controlOrigin + '/api/events', { headers: { 'X-Sitebrew-Token': studio.sessionToken } })
    stream = events.body.pipeThrough(new TextDecoderStream()).getReader()
    assert.match((await stream.read()).value, /event: connected/)
    writeFileSync(join(root, 'new.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>')
    const imported = spawnSync(process.execPath, [cli, 'media-import', '--project', root, '--slot', 'workshop',
      '--file', 'new.svg', '--alt', '새 공방 사진', '--expected-revision', '1', '--json'],
    { encoding: 'utf8', timeout: 5000, windowsHide: true })
    assert.equal(imported.status, 0, imported.stderr + imported.stdout)
    assert.equal(JSON.parse(imported.stdout).data.revision, 2)
    let message = ''
    while (!message.includes('\n\n')) {
      const { value, done } = await stream.read()
      assert.equal(done, false)
      message += value
    }
    assert.match(message, /event: revision\ndata: {"revision":2}/)
    assert.equal(studio.revision, 2)
    const preview = await (await fetchLocal(studio.previewOrigin + '/preview/a/')).text()
    assert.doesNotMatch(preview, /data-sb-empty-media=/)
    assert.match(preview, /alt="새 공방 사진"/)
  } finally {
    await stream?.cancel().catch(() => {})
    await studio.close()
  }
}))
