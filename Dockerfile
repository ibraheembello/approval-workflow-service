# Build stage. Dev dependencies live here and never reach the final image.
FROM node:22-alpine AS builder

WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN pnpm build

# Runtime stage. Production dependencies and compiled output only.
FROM node:22-alpine AS runtime

WORKDIR /app
RUN corepack enable

ENV NODE_ENV=production

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod

COPY --from=builder /app/dist ./dist

# Run as the unprivileged user the base image already provides, so a process
# escape does not land on root.
USER node

EXPOSE 3000

# Migrations run against the compiled data source before the service accepts
# traffic, so the container is never live against an out of date schema.
CMD ["sh", "-c", "pnpm migration:run:prod && node dist/main"]
