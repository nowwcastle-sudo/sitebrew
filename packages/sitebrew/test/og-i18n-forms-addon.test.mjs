import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import test from 'node:test'
import { submitStaticForm } from '../src/compiler/forms.mjs'
import { applyLaunchAddon, launchAddonManifest, validateLaunchAddonPreflight } from '../src/compiler/launch-addon.mjs'
import { compileSiteToNextjs } from '../src/compiler/nextjs.mjs'
import { composeSiteIRFromBrief } from '../src/core/ir.mjs'
import { ProjectRegistry } from '../src/core/project.mjs'
import { assertPortClosed, composeArgs, withTemp } from './helpers.mjs'

const read = (root, path) => readFileSync(join(root, path), 'utf8')
const codes = (result) => result.blockers.map(({ code }) => code)

function project(projectDir, contentCore) {
  const registry = new ProjectRegistry()
  const info = registry.registerProject({ projectDir })
  const ir = composeSiteIRFromBrief({ ...composeArgs(info.projectId), contentCore })
  registry.commitRevision({ projectRoot: info.projectRoot, expectedRevision: 0, nextIR: ir })
  return { ...info, registry, expectedRevision: 1, ir, outputMode: 'static' }
}

test('OG card XML, locale alternate routes, crawl skeleton and Optbrew handoff', () =>
  withTemp((root) => {
    const opts = project(root, { locales: ['ko', 'en'], headline: '<script> & a "share" https://media.invalid/art',
      brand: { name: 'Studio <foreignObject> & "Sol"' }, verifiedFacts: { phone: '+82 2 555 0123' } })
    const result = compileSiteToNextjs({ ...opts, siteUrl: 'https://studio.invalid/workshop/' })
    assert.equal(result.ok, true)
    assert.deepEqual(result.data.routes, ['/', '/en'])
    const sitemap = read(root, 'app/sitemap.ts')
    const robots = read(root, 'app/robots.ts')
    for (const route of [sitemap, robots]) assert.match(route, /export const dynamic = 'force-static'/)
    assert.match(sitemap, /"url":"https:\/\/studio\.invalid\/workshop\/"/)
    assert.match(sitemap, /"url":"https:\/\/studio\.invalid\/workshop\/en"/)
    assert.match(robots, /"rules":\{"userAgent":"\*","allow":"\/"\},"sitemap":"https:\/\/studio\.invalid\/workshop\/sitemap\.xml"/)
    assert.ok(!existsSync(join(root, 'public/sitemap.xml')) && !existsSync(join(root, 'public/robots.txt')))
    const card = read(root, 'public/og-card.svg')
    assert.match(card, /Studio &lt;foreignObject&gt; &amp; &quot;Sol&quot;/)
    assert.match(card, /&lt;script&gt; &amp; a &quot;share&quot;/)
    assert.doesNotMatch(card, /<(?:script|foreignObject)|https:\/\/media.invalid/i)
    const models = JSON.parse(read(root, 'lib/site-model.json'))
    assert.deepEqual(models[1].alternates, { ko: '/', en: '/en' })
    assert.deepEqual(models.map(({ locale }) => locale), ['ko', 'en'])
    assert.equal(existsSync(join(root, 'app/layout.tsx')), false)
    assert.match(read(root, 'app/(ko)/layout.tsx'), /import '\.\.\/utilities\.css'[\s\S]*<html lang=\{"ko"\}/)
    assert.match(read(root, 'app/en/layout.tsx'), /import '\.\.\/utilities\.css'[\s\S]*<html lang=\{"en"\}/)
    assert.ok(existsSync(join(root, 'app/(ko)/page.tsx')))
    assert.doesNotMatch(read(root, 'app/en/page.tsx'), /<div lang=/)
    assert.match(read(root, 'app/en/page.tsx'), /"languages":\{"ko":"https:\/\/studio.invalid\/workshop\/","en":"https:\/\/studio.invalid\/workshop\/en"\}/)
    const { optbrew } = opts.registry.readProject(root).manifest.handoff
    assert.deepEqual(optbrew, { siteDir: '.', siteUrl: 'https://studio.invalid/workshop', locale: 'ko', locales: ['ko', 'en'],
      routes: ['/', '/en'], brandEntity: { name: 'Studio <foreignObject> & "Sol"', archetypePreset: 'general' },
      verifiedFacts: { phone: '+82 2 555 0123' }, readyForAudit: true, truthGatePassed: true })
    assert.equal(existsSync(join(root, 'public/llms.txt')), false)
  }))

test('without a site URL canonical and alternate links use clean paths; one locale creates one route', () =>
  withTemp((root) => {
    const opts = project(root, { headline: 'Workshop', locales: ['ko'] })
    assert.equal(compileSiteToNextjs(opts).ok, true)
    assert.match(read(root, 'app/layout.tsx'), /import '\.\/utilities\.css'[\s\S]*<html lang=\{"ko"\}/)
    assert.match(read(root, 'app/sitemap.ts'), /"url":"\/"/)
    assert.match(read(root, 'app/robots.ts'), /"sitemap":"\/sitemap\.xml"/)
    assert.match(read(root, 'app/page.tsx'), /rel="canonical" href=\{"\/"\}/)
    assert.doesNotMatch(read(root, 'app/page.tsx'), /hrefLang/)
    assert.equal(existsSync(join(root, 'app/en/page.tsx')), false)
    const { ir } = opts.registry.readProject(root)
    opts.registry.commitRevision({ projectRoot: root, expectedRevision: 2, nextIR: { ...ir, locales: ['ko', 'en'] } })
    assert.equal(compileSiteToNextjs({ ...opts, expectedRevision: 3 }).ok, true)
    assert.equal(existsSync(join(root, 'app/layout.tsx')), false)
    assert.equal(existsSync(join(root, 'app/page.tsx')), false)
    assert.match(read(root, 'app/(ko)/layout.tsx'), /<html lang=\{"ko"\}/)
    assert.match(read(root, 'app/en/layout.tsx'), /<html lang=\{"en"\}/)
    assert.ok(existsSync(join(root, 'app/(ko)/page.tsx')))
    assert.doesNotMatch(read(root, 'app/en/page.tsx'), /<div lang=/)
    assert.match(read(root, 'app/en/page.tsx'), /rel="alternate" hrefLang=\{"en"\} href=\{"\/en"\}/)
  }))

test('static form adapters send live POST bodies and surface validation and HTTP failures', async () => {
  const requests = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    requests.push({ method: req.method, type: req.headers['content-type'], text: Buffer.concat(chunks).toString() })
    const status = req.url === '/failed' ? 503 : 200
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ success: status === 200 }))
  })
  let origin
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    origin = 'http://127.0.0.1:' + server.address().port
    const payload = { email: 'visitor@studio.invalid', message: 'Wheel class availability?' }
    for (const provider of ['cf-worker', 'formspree', 'web3forms', 'launch-addon']) {
      const result = await submitStaticForm({ provider, endpoint: origin, accessKey: 'public-form-id' }, payload, { fetchFn: fetch })
      assert.equal(result.ok, true)
      assert.equal(requests.at(-1).method, 'POST')
      assert.ok(requests.at(-1).text.includes(payload.message))
    }
    assert.match(requests[0].type, /^application\/json/)
    assert.match(requests[1].type, /^multipart\/form-data/)
    assert.match(requests[2].text, /name="access_key"\r\n\r\npublic-form-id/)
    assert.equal((await submitStaticForm({ provider: 'cf-worker', endpoint: origin }, { ...payload, email: 'invalid' })).code, 'FORM_INVALID')
    assert.equal(requests.length, 4)
    assert.equal((await submitStaticForm({ provider: 'cf-worker', endpoint: origin + '/failed' }, payload)).code, 'FORM_DELIVERY_FAILED')
  } finally {
    await new Promise((resolve) => { server.close(resolve); server.closeAllConnections() })
  }
  await assertPortClosed(origin)
})

test('generated contact component and Worker provide status UI, CORS and a honeypot', () =>
  withTemp(async (root) => {
    const opts = project(root, { headline: 'Workshop', forms: {
      contactLink: { type: 'tel', value: '+82 2 555 0123' },
      submitForm: { provider: 'cf-worker', enabled: true, endpoint: 'https://forms.studio.invalid/contact' },
    } })
    assert.equal(compileSiteToNextjs(opts).ok, true)
    assert.match(read(root, 'app/layout.tsx'), /import '\.\/utilities\.css'[\s\S]*<html lang=\{"ko"\}/)
    const component = read(root, 'components/sitebrew/ContactForm.tsx')
    assert.match(component, /'idle' \| 'pending' \| 'success' \| 'error'/)
    assert.match(component, /aria-live="polite"/)
    assert.doesNotMatch(component, /action="(?:mailto|tel):/)
    const [{ contactLink }] = JSON.parse(read(root, 'lib/site-model.json'))
    assert.match(contactLink.href, /^tel:/)
    const source = read(root, 'workers/contact-form.js')
    const { default: worker } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
    const url = 'https://forms.studio.invalid/contact'
    const env = { CONTACT_FORM_ORIGIN: 'https://studio.invalid' }
    const options = await worker.fetch(new Request(url, { method: 'OPTIONS', headers: { Origin: env.CONTACT_FORM_ORIGIN } }), env)
    assert.equal(options.status, 204)
    assert.equal(options.headers.get('access-control-allow-origin'), env.CONTACT_FORM_ORIGIN)
    const payload = { email: 'visitor@studio.invalid', message: 'Class availability?' }
    const submit = (body) => worker.fetch(new Request(url, { method: 'POST',
      headers: { Origin: env.CONTACT_FORM_ORIGIN }, body: JSON.stringify(body) }), env)
    assert.equal((await submit({ ...payload, website: 'filled-by-bot' })).status, 200)
    assert.equal((await submit(payload)).status, 503)
  }))

test('Launch Add-on checks Node, host and database and preserves existing pages and L2 files', () =>
  withTemp((root) => {
    const addons = ['auth', 'billing', 'database']
    const base = { outputMode: 'server', launchAddons: addons, env: {} }
    assert.deepEqual(codes(validateLaunchAddonPreflight({ ...base, nodeVersion: '24.12.0', target: 'github-pages' })),
      ['SERVER_REQUIRES_NODE_24_13', 'TARGET_UNSUPPORTED_FOR_SERVER', 'DATABASE_URL_MISSING'])
    assert.deepEqual(codes(validateLaunchAddonPreflight({ ...base, nodeVersion: '24.13.0', allowMissingDbPlan: true })), [])
    assert.deepEqual(codes(validateLaunchAddonPreflight({ ...base, nodeVersion: '24.13.0', allowMissingDbPlan: true, target: 'docker' })),
      ['DATABASE_URL_MISSING'])

    const opts = project(root, { headline: 'Workshop' })
    const custom = 'components/custom/Workshop.tsx'
    const customSource = 'export default function Workshop() { return <p>Studio workshop</p> }\n'
    const promoted = opts.registry.commitRevision({ projectRoot: root, expectedRevision: 1, nextIR: opts.ir,
      ownerByPath: { [custom]: 'custom' }, filesToWrite: { [custom]: customSource } })
    assert.equal(promoted.ir.revision, 2)
    assert.equal(compileSiteToNextjs({ ...opts, expectedRevision: 2 }).ok, true)
    const originalPage = read(root, 'app/page.tsx')
    mkdirSync(join(root, 'app/studio-notes'))
    writeFileSync(join(root, 'app/studio-notes/page.tsx'), '// Local user page')
    const result = compileSiteToNextjs({ ...opts, expectedRevision: 3, ...base, target: 'vercel',
      nodeVersion: '24.13.0', env: { DATABASE_URL: 'postgres://localhost/studio' } })
    assert.equal(result.ok, true, result.summary)
    assert.equal(read(root, custom), customSource)
    assert.equal(read(root, 'app/page.tsx'), originalPage)
    assert.equal(read(root, 'app/studio-notes/page.tsx'), '// Local user page')
    const manifest = JSON.parse(read(root, '.sitebrew/launch-addon.json'))
    assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
    assert.equal(manifest.composeProduct.export, 'composeProduct')
    assert.deepEqual(manifest.preservePaths, ['app/page.tsx', 'app/studio-notes/page.tsx', custom])
    assert.doesNotMatch(JSON.stringify(manifest), /postgres:\/\//)
  }))

test('Launch Add-on compose bridge detects primary home page inside route group for multilingual sites', () =>
  withTemp(async (root) => {
    const opts = project(root, { headline: 'Workshop', locales: ['ko', 'en'] })
    const lfDir = join(root, 'lf')
    mkdirSync(join(lfDir, 'features'), { recursive: true })
    mkdirSync(join(lfDir, 'scripts', 'compose'), { recursive: true })
    writeFileSync(join(lfDir, 'features/outcomes.generated.json'), JSON.stringify({ outcomes: [{ id: 'signup', requires: [] }] }))
    writeFileSync(join(lfDir, 'scripts/compose/rules.json'), JSON.stringify({ rules: [{ kind: 'layoutMerge' }, { kind: 'mergeDeps' }] }))
    writeFileSync(join(lfDir, 'scripts/compose/compose-product.mjs'), [
      "import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'",
      "import { join } from 'node:path'",
      "export function composeProduct({ siteDir, to }) {",
      "  if (!existsSync(join(siteDir, 'app/page.tsx'))) throw new Error('missing bridged app/page.tsx')",
      "  cpSync(siteDir, to, { recursive: true })",
      "  writeFileSync(join(to, 'bridged-page.txt'), readFileSync(join(siteDir, 'app/page.tsx'), 'utf8'))",
      "}",
    ].join('\n'))
    const result = await applyLaunchAddon({
      ...opts,
      launchAddons: ['auth'],
      launchFactoryDir: lfDir,
      nodeVersion: '24.13.0',
      env: { DATABASE_URL: 'postgres://localhost/studio' },
    })
    assert.equal(result.ok, true, result.summary)
    assert.deepEqual(result.data.launchAddon.preservedPages, ['app/(ko)/page.tsx', 'app/en/page.tsx'])
    assert.equal(read(root, 'bridged-page.txt'), read(root, 'app/(ko)/page.tsx'))
    assert.equal(existsSync(join(root, 'app/page.tsx')), false)
    assert.equal(launchAddonManifest({ projectRoot: root, launchAddons: ['auth'], manifest: opts.registry.readProject(root).manifest, files: {} }).preservePaths.includes('app/(ko)/page.tsx'), true)
  }))
