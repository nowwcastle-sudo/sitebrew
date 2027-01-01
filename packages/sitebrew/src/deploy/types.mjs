export const DEPLOY_TARGETS = Object.freeze({
  'instant-share': { resultType: 'temporary', supportsStatic: true, supportsServer: true, visibilities: ['shared-preview'] },
  vercel: { resultType: 'deployed', supportsStatic: true, supportsServer: true, visibilities: ['production', 'shared-preview'] },
  'cloudflare-pages': { resultType: 'deployed', supportsStatic: true, supportsServer: false, visibilities: ['production', 'shared-preview'] },
  'cloudflare-workers': { resultType: 'deployed', supportsStatic: true, supportsServer: false, visibilities: ['production', 'shared-preview'] },
  'github-pages': { resultType: 'exported', supportsStatic: true, supportsServer: false, visibilities: ['production'] },
  netlify: { resultType: 'deployed', supportsStatic: true, supportsServer: false, visibilities: ['production', 'shared-preview'] },
  aws: { resultType: 'exported', supportsStatic: true, supportsServer: true, visibilities: ['production'] },
  docker: { resultType: 'exported', supportsStatic: true, supportsServer: true, visibilities: ['local', 'production'] },
})
