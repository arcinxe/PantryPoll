FROM node:26-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN npm ci
COPY . .
RUN npm run build --workspace @pantrypoll/contracts && npm run build --workspace @pantrypoll/web
RUN npm prune --omit=dev

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app .
WORKDIR /app/apps/web
USER node
CMD ["node", "build"]
