# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS deps
ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/
ENV NPM_CONFIG_REGISTRY=${NPM_CONFIG_REGISTRY}
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm config set registry "${NPM_CONFIG_REGISTRY}" && npm ci

# The Functions worker needs only the client binary to talk to an external
# container runtime. It must never carry a Docker daemon package.
FROM docker:29.7.2-cli@sha256:000bb62ff495f986c9f5578eb67cc2cb98b91138eda81d7762d5371eb8a497fe AS docker-cli

FROM deps AS build
COPY tsconfig.base.json tsconfig.json tsconfig.node.json ./
COPY apps ./apps
COPY packages ./packages
COPY tools ./tools
COPY config ./config
RUN printf '#!/bin/sh\nexec node --stack_size=65500 /app/node_modules/typescript/bin/tsc "$@"\n' > /usr/local/bin/tsc-with-stack \
    && chmod +x /usr/local/bin/tsc-with-stack \
    && rm -f node_modules/.bin/tsc \
    && ln -s /usr/local/bin/tsc-with-stack node_modules/.bin/tsc \
    && mkdir -p node_modules/@foundry-platform \
    && ln -sfn ../../packages/shared node_modules/@foundry-platform/shared \
    && npm run build

FROM node:22-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS runtime
ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/
ENV NODE_ENV=production \
    PLATFORM_API_HOST=0.0.0.0 \
    PLATFORM_API_PORT=8790 \
    PLATFORM_DATASET_DIR=/data/ai_dataset

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm config set registry "${NPM_CONFIG_REGISTRY}" && npm ci --omit=dev --ignore-scripts && npm cache clean --force
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm /usr/local/bin/pnpx /usr/local/bin/yarn /usr/local/bin/yarnpkg \
    && find / -xdev -type f \( -perm -4000 -o -perm -2000 \) -exec chmod a-s {} + 2>/dev/null

COPY --from=build /app/build ./build
COPY config ./config
COPY apps/api/schema ./apps/api/schema
COPY tools/database/apply_foundry_platform_db_schema.mjs ./tools/database/apply_foundry_platform_db_schema.mjs
COPY tools/database/foundry_platform_db_secret_config.mjs ./tools/database/foundry_platform_db_secret_config.mjs
COPY tools/database/foundry_platform_db_roles.mjs ./tools/database/foundry_platform_db_roles.mjs
COPY tools/database/foundry_platform_db_schema_safety.mjs ./tools/database/foundry_platform_db_schema_safety.mjs
COPY tools/database/foundry_platform_db_schema_rebuild_protection.mjs ./tools/database/foundry_platform_db_schema_rebuild_protection.mjs
COPY --from=build /app/apps/foundry-web/public ./apps/foundry-web/public
COPY --from=build /app/apps/foundry-web/dist ./apps/foundry-web/dist

RUN mkdir -p /app/.platform /app/.foundry /data/ai_dataset \
    && chown -R node:node /app/.platform /app/.foundry /data
USER node

EXPOSE 8790
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "const port=process.env.PLATFORM_API_PORT||8790; fetch('http://127.0.0.1:'+port+'/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "build/apps/api/src/server.js"]

FROM runtime AS functions-worker
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
USER node
CMD ["node", "build/apps/api/src/functions_deployment_worker.js"]

# Keep the default image target least-privileged. The Docker-enabled Functions
# worker is built only through the explicit `functions-worker` target.
FROM build AS runtime-full
ENV NODE_ENV=production \
    PLATFORM_API_HOST=0.0.0.0 \
    PLATFORM_API_PORT=8790 \
    PLATFORM_DATASET_DIR=/data/ai_dataset

RUN mkdir -p /app/.platform /app/.foundry /data/ai_dataset \
    && chown -R node:node /app/.platform /app/.foundry /data
USER node

EXPOSE 8790
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "const port=process.env.PLATFORM_API_PORT||8790; fetch('http://127.0.0.1:'+port+'/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "build/apps/api/src/server.js"]

# The default application image keeps the complete source tree, operational
# tooling, development dependencies, package manager, and compiled artifacts.
FROM runtime-full AS app
