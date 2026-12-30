FROM node:22-alpine AS build
WORKDIR /src
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build -- --base=/new/

FROM nginx:1.28-alpine
COPY deploy/new/web.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist/ /usr/share/nginx/html/new/
