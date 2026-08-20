FROM node:22.18.0-bookworm-slim AS build

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app

COPY . .

RUN corepack enable \
  && corepack prepare pnpm@11.18.0 --activate \
  && pnpm install --frozen-lockfile \
  && pnpm --filter web build

FROM nginx:1.27-alpine AS runtime

ARG TIDE_REVISION=unknown

RUN addgroup -S tide \
  && adduser -S -G tide tide \
  && mkdir -p /var/cache/nginx /var/log/nginx /tmp/client_temp /tmp/proxy_temp /tmp/fastcgi_temp /tmp/uwsgi_temp /tmp/scgi_temp \
  && chown -R tide:tide /var/cache/nginx /var/log/nginx /tmp/client_temp /tmp/proxy_temp /tmp/fastcgi_temp /tmp/uwsgi_temp /tmp/scgi_temp /usr/share/nginx/html

COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY apps/web/nginx.conf /etc/nginx/nginx.conf
COPY apps/web/entrypoint.sh /usr/local/bin/tide-web-entrypoint.sh

RUN chmod 755 /usr/local/bin/tide-web-entrypoint.sh \
  && sed -i "s/__TIDE_REVISION__/${TIDE_REVISION}/g" /etc/nginx/nginx.conf

USER tide

EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/tide-web-entrypoint.sh"]
CMD ["nginx", "-c", "/tmp/tide-nginx.conf", "-g", "daemon off;"]
