const install = 'RUN npm install --ignore-scripts --no-audit --no-fund'
const amplify = (server) => `version: 1
frontend:
  phases:
    preBuild:
      commands:
        - nvm install ${server ? '24.13.0' : '22.12.0'}
        - nvm use ${server ? '24.13.0' : '22.12.0'}
        - npm install --ignore-scripts --no-audit --no-fund
    build:
      commands:
        - npm run build
  artifacts:
    baseDirectory: ${server ? '.next' : 'out'}
    files:
      - '**/*'
`
function dockerfile(server) {
  const base = server ? 'node:24.13.0-bookworm-slim' : 'node:22.12.0-bookworm-slim'
  return `FROM ${base} AS build
WORKDIR /app
COPY package*.json ./
${install}
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

${server ? 'FROM ' + base + `
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0"]
` : `FROM nginxinc/nginx-unprivileged:1.28-alpine
COPY --from=build /app/out /usr/share/nginx/html
COPY <<'NGINX' /etc/nginx/conf.d/default.conf
server {
    listen 8080;
    root /usr/share/nginx/html;
    location / { try_files $uri $uri.html $uri/ =404; }
}
NGINX
EXPOSE 8080
`}`
}

export const aws = {
  async deploy({ outputMode, writeExport }) {
    const isServer = outputMode === 'server'
    const plan = { outputMode, hosting: isServer ? 'AWS Amplify Hosting compute' : 'S3 + CloudFront',
      ...(isServer ? { buildSpec: 'amplify.yml' } : { artifactDirectory: 'out', defaultRootObject: 'index.html',
        originAccess: 'CloudFront Origin Access Control', bucketPublicAccess: 'blocked',
        routeRewrite: 'Use an origin request rewrite from extensionless routes to .html files.' }) }
    return { status: 'exported', files: writeExport({
      'deploy/aws-s3-cloudfront.json': JSON.stringify(plan, null, 2) + '\n',
      'amplify.yml': amplify(isServer),
    }) }
  },
}

export const docker = {
  async deploy({ outputMode, writeExport }) {
    return { status: 'exported', files: writeExport({
      Dockerfile: dockerfile(outputMode === 'server'),
      '.dockerignore': ['**', '!package*.json', '!next.config.mjs', '!postcss.config.mjs', '!tsconfig.json',
        ...['app', 'components', 'lib', 'public'].flatMap((dir) => ['!' + dir + '/', '!' + dir + '/**']), ''].join('\n'),
    }) }
  },
}
