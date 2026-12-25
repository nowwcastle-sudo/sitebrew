import { join } from 'node:path'
import { errorWithCode } from '../core/project.mjs'
import { atomicWriteFileSafe } from '../core/safe-path.mjs'
import { buildNext, publicUrl } from './runner.mjs'

const workflow = `name: Deploy Sitebrew to GitHub Pages
on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1
        with:
          node-version: 22.12.0
      - run: npm install --ignore-scripts --no-audit --no-fund
      - run: npm run build
      - uses: actions/upload-pages-artifact@7b1f4a764d45c48632c6b24a0339c27f5614fb0b
        with:
          path: out
  deploy:
    runs-on: ubuntu-latest
    needs: build
    permissions:
      pages: write
      id-token: write
    environment:
      name: github-pages
      url: \${{ steps.publish.outputs.page_url }}
    steps:
      - name: Publish
        id: publish
        uses: actions/deploy-pages@d6db90164ac5ed86f2b6aed7e0febac5b3c0c03e
`
const netlifyConfig = '[build]\n  command = "npm run build"\n  publish = "out"\n'

export const githubPages = {
  async deploy({ writeExport }) {
    return { status: 'exported', files: writeExport({ '.github/workflows/deploy-pages.yml': workflow }) }
  },
}

export const netlify = {
  // One upload makes one deployment of identical content, so a retry after an interruption cannot publish anything new.
  redeploySafe: true,
  async deploy(options) {
    const { cwd, env, runner, dryRun, visibility, writeExport } = options
    const files = { 'netlify.toml': netlifyConfig }
    if (dryRun) return { status: 'deployed', files: writeExport(files) }
    const id = env.NETLIFY_SITE_ID
    if (!id) {
      if (visibility === 'production') return { status: 'exported', files: writeExport(files) }
      throw errorWithCode('NETLIFY_SITE_REQUIRED', 'Set NETLIFY_SITE_ID to the site id of an existing Netlify site (Site configuration, Site ID), run netlify login, restart this session, and prepare a fresh approval.')
    }
    await buildNext(options)
    atomicWriteFileSafe(cwd, 'netlify.toml', netlifyConfig, 'utf8')
    options.markRemoteStarted(id)
    const { stdout } = await runner('netlify', ['deploy', '--no-build', '--dir', join(cwd, 'out'), '--site', id, '--json',
      ...(visibility === 'production' ? ['--prod'] : [])], { cwd, env })
    let url
    try {
      const response = JSON.parse(stdout)
      url = publicUrl(response.deploy_url ?? response.url, '.netlify.app')
    } catch {
      throw errorWithCode('DEPLOY_URL_MISSING', 'Netlify did not return a public deployment URL.')
    }
    return { status: 'deployed', remoteProjectId: id, url, files: writeExport(files) }
  },
}
