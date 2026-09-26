FROM node:22.18.0-bookworm-slim AS build

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app

COPY . .

RUN corepack enable \
  && corepack prepare pnpm@11.18.0 --activate \
  && pnpm install --frozen-lockfile \
  && pnpm --filter @tide/calc-engine build \
  && pnpm --filter @tide/db build \
  && pnpm --filter @tide/shared build \
  && pnpm --filter api build \
  && pnpm deploy --filter api --prod --legacy /tmp/tide-api-runtime \
  && node -e "const fs=require('node:fs'); const path='/tmp/tide-api-runtime/package.json'; const packageJson=JSON.parse(fs.readFileSync(path,'utf8')); delete packageJson.devDependencies; fs.writeFileSync(path, JSON.stringify(packageJson,null,2)+'\\n');"

FROM node:22.18.0-bookworm-slim AS runtime

ARG TIDE_REVISION=unknown

ENV NODE_ENV=production \
    PORT=3000 \
    TIDE_REVISION=$TIDE_REVISION \
    DATABASE_URL=postgresql://localhost:5432/tide \
    KEYCLOAK_ISSUER_URL=http://localhost:8080/realms/tide \
    KEYCLOAK_AUDIENCE=tide-api \
    WORKBOOK_DIRECTORY=/app/var/workbooks \
    EXPORT_DIRECTORY=/tmp/tide-exports
WORKDIR /app

RUN groupadd --system --gid 10001 tide \
  && useradd --system --uid 10001 --gid tide --home-dir /app tide \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
  && rm -rf /opt/yarn-* \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm /usr/local/bin/pnpx \
       /usr/local/bin/yarn /usr/local/bin/yarnpkg

COPY --from=build /tmp/tide-api-runtime ./
COPY tools/provision-pgboss.mjs ./tools/provision-pgboss.mjs
COPY tools/provision-object-store-buckets.mjs ./tools/provision-object-store-buckets.mjs

USER tide

EXPOSE 3000
CMD ["node", "dist/main.js"]
