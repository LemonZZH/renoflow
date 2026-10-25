FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY config ./config
COPY src ./src
COPY public ./public
COPY tsconfig.json ./
RUN npm run typecheck && npm run build
FROM nginx:stable-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
COPY LICENSE.ant-design-pro /usr/share/nginx/html/LICENSE.ant-design-pro
EXPOSE 80
