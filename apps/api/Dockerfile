FROM node:26-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN npm ci
COPY . .
RUN npm run build --workspace @pantrypoll/contracts && npm run build --workspace @pantrypoll/api
RUN npm prune --omit=dev

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app .
RUN mkdir -p /var/lib/stocksy/uploads && chown -R node:node /var/lib/stocksy
WORKDIR /app/apps/api
USER node
CMD ["sh", "-c", "npm run db:migrate && exec node dist/main.js"]
