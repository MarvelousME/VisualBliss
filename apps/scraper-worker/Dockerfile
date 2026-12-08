FROM mcr.microsoft.com/playwright:v1.55.1-noble AS runtime
WORKDIR /app
COPY package*.json ./
COPY apps/scraper-worker/package.json apps/scraper-worker/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN npm ci --workspace apps/scraper-worker --workspace packages/shared --include-workspace-root
COPY packages/shared packages/shared
COPY apps/scraper-worker apps/scraper-worker
RUN npm run build --workspace packages/shared && npm run build --workspace apps/scraper-worker
USER pwuser
ENV NODE_ENV=production
ENV SCRAPER_PORT=4050
EXPOSE 4050
CMD ["node", "apps/scraper-worker/dist/index.js"]
