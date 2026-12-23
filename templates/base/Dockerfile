# syntax=docker/dockerfile:1
# 대시보드 이미지 (Node 22, adapter-node)
#
#   docker build --secret id=npm_token,env=NPM_TOKEN -t __DASH_SLUG__-dashboard .
#   docker run -p 3000:3000 __DASH_SLUG__-dashboard      → http://localhost:3000/__DASH_SLUG__/
#
# NPM_TOKEN(@wiax 레지스트리 읽기 토큰)은 빌드 비밀(secret)로만 넘긴다. 이미지 층에 남지 않는다.
# 앱 경로를 바꾸려면 --build-arg BASE_PATH=/다른경로 (루트는 --build-arg BASE_PATH=).

FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml* .npmrc ./

FROM base AS build
RUN --mount=type=secret,id=npm_token,env=NPM_TOKEN pnpm install --frozen-lockfile
COPY . .
ARG BASE_PATH=/__DASH_SLUG__
RUN BASE_PATH="$BASE_PATH" pnpm build

FROM base AS deps
RUN --mount=type=secret,id=npm_token,env=NPM_TOKEN pnpm install --frozen-lockfile --prod

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
ARG BASE_PATH=/__DASH_SLUG__
ENV BASE_PATH=$BASE_PATH
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY package.json ./
# 로그 폴더(logs/). node 사용자가 쓸 수 있게 만들어 두며, 볼륨을 연결해도 된다
RUN mkdir -p /app/logs && chown node:node /app/logs
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + process.env.BASE_PATH + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "build"]
