# ---- Base ----
FROM node:20-alpine AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci

# ---- Dev target (Vite HMR) ----
FROM base AS dev
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

# ---- Build stage ----
FROM base AS builder
# Install buf & protobuf for proto generation
RUN apk add --no-cache protobuf \
    && wget -qO- https://github.com/bufbuild/buf/releases/download/v1.75.0/buf-Linux-x86_64.tar.gz | tar xz -C /usr/local/bin buf \
    && chmod +x /usr/local/bin/buf
COPY . .
# Generate TS protos (butuh node_modules & buf)
RUN cd protos && buf generate --template buf.gen.yaml
RUN npm run build

# ---- Prod target (Nginx) ----
FROM nginx:alpine AS prod
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]