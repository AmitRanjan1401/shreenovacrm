FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN npm ci
RUN npm run db:generate
ARG INTERNAL_API_URL=http://127.0.0.1:4000
ENV INTERNAL_API_URL=${INTERNAL_API_URL}
ARG APP
RUN npm run build -w @nova/${APP}
ENV NODE_ENV=production
USER node
