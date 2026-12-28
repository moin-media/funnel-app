# Oberfläche bauen
FROM node:22-alpine AS bau
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY web ./web
RUN npm run check && npm run build

# Ausliefern und Anfragen an Supabase weitergeben
FROM nginx:1.27-alpine
COPY server/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY server/weitergabe.inc /etc/nginx/weitergabe.inc
COPY server/start.envsh /docker-entrypoint.d/16-funnel.envsh
COPY --from=bau /app/dist /usr/share/nginx/html
RUN chmod +x /docker-entrypoint.d/16-funnel.envsh
# Nur diese Werte setzt der Container in die Vorlage ein
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 NGINX_ENVSUBST_FILTER="^(SUPABASE_URL|SUPABASE_URL_BROWSER|NGINX_LOCAL_RESOLVERS)$"
EXPOSE 80 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO /dev/null http://127.0.0.1/ || exit 1
