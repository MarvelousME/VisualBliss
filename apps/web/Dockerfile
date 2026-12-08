FROM node:24-alpine AS dependencies
WORKDIR /app
COPY package*.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/importers/package.json packages/importers/package.json
COPY packages/design-intelligence/package.json packages/design-intelligence/package.json
COPY packages/motion/package.json packages/motion/package.json
COPY packages/exporters/package.json packages/exporters/package.json
COPY packages/agents/package.json packages/agents/package.json
COPY packages/library/package.json packages/library/package.json
COPY packages/integrations/package.json packages/integrations/package.json
COPY prisma/schema.prisma prisma/schema.prisma
RUN npm install --workspaces --include-workspace-root
RUN npx prisma generate

FROM node:24-alpine AS build
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=dependencies /app/apps/web/node_modules ./apps/web/node_modules
COPY . .
RUN npm run build --workspace apps/web

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN mkdir -p /data/assets && chown -R node:node /app /data/assets
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
