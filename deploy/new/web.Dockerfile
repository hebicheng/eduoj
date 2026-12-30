FROM node:22-alpine AS build
WORKDIR /src
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build -- --base=/new/
# Git releases are extracted under umask 077. Vite copies public files with
# their source modes, so make only the published output readable by nginx.
RUN find dist -type d -exec chmod 755 {} + && find dist -type f -exec chmod 644 {} +

FROM nginx:1.28-alpine
COPY deploy/new/web.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist/ /usr/share/nginx/html/new/
