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

ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_URL=postgresql://localhost:5432/tide \
    KEYCLOAK_ISSUER_URL=http://localhost:8080/realms/tide \
    KEYCLOAK_AUDIENCE=tide-api \
    WORKBOOK_DIRECTORY=/app/var/workbooks \
    EXPORT_DIRECTORY=/tmp/tide-exports
WORKDIR /app

RUN groupadd --system --gid 10001 tide \
  && useradd --system --uid 10001 --gid tide --home-dir /app tide

COPY --from=build /tmp/tide-api-runtime ./
COPY tools/provision-pgboss.mjs ./tools/provision-pgboss.mjs

USER tide

EXPOSE 3000
CMD ["node", "dist/main.js"]
