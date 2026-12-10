# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS build
ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/
ENV NPM_CONFIG_REGISTRY=${NPM_CONFIG_REGISTRY} NPM_CONFIG_REPLACE_REGISTRY_HOST=always
WORKDIR /app

COPY .npmrc package.json package-lock.json tsconfig.base.json tsconfig.json tsconfig.node.json ./
COPY packages ./packages
COPY apps/api/package.json apps/api/package-lock.json ./apps/api/
COPY apps/foundry-web/package.json apps/foundry-web/package-lock.json ./apps/foundry-web/
RUN npm ci --no-audit --no-fund \
    && npm --prefix apps/api ci --no-audit --no-fund \
    && npm --prefix apps/foundry-web ci --no-audit --no-fund \
    && npm --prefix packages/drawing-document-engine ci --no-audit --no-fund

COPY apps ./apps
COPY config ./config
COPY tools ./tools
RUN npm run build \
    && test -f apps/api/dist/server_public.js \
    && test -f apps/api/dist/functions_deployment_worker.js \
    && test -f apps/foundry-web/dist/index.html \
    && npm prune --omit=dev --ignore-scripts --no-audit --no-fund \
    && npm --prefix apps/api prune --omit=dev --ignore-scripts --no-audit --no-fund \
    && npm --prefix packages/drawing-document-engine prune --omit=dev --ignore-scripts --no-audit --no-fund \
    && node tools/deployment/sync_api_workspace_dependencies.mjs --edition public

FROM docker:29.7.2-cli@sha256:000bb62ff495f986c9f5578eb67cc2cb98b91138eda81d7762d5371eb8a497fe AS docker-cli

FROM node:22-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS runtime
ENV NODE_ENV=production \
    PLATFORM_API_HOST=0.0.0.0 \
    PLATFORM_API_PORT=8790 \
    PLATFORM_APP_ROOT=/app \
    PLATFORM_DATASET_DIR=/data/ai_dataset \
    FOUNDRY_DRAWING_DOCUMENT_PYTHON=/opt/foundry-python/bin/python
WORKDIR /app

COPY apps/api/src/presets/core/drawing_document_requirements.txt /tmp/drawing_document_requirements.txt
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates python3-venv \
    && python3 -m venv /opt/foundry-python \
    && /opt/foundry-python/bin/pip install --no-cache-dir --only-binary=:all: -r /tmp/drawing_document_requirements.txt \
    && rm -rf /var/lib/apt/lists/* /tmp/drawing_document_requirements.txt

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/schema ./apps/api/schema
COPY --from=build /app/apps/foundry-web/dist ./apps/foundry-web/dist
COPY --from=build /app/config ./config
COPY tools/database/apply_foundry_platform_db_schema.mjs \
     tools/database/check_foundry_platform_db_schema.mjs \
     tools/database/check_foundry_platform_db_storage*.mjs \
     tools/database/foundry_platform_db_baseline_adoption.mjs \
     tools/database/foundry_platform_db_connection.mjs \
     tools/database/foundry_platform_db_roles.mjs \
     tools/database/foundry_platform_db_schema_order.mjs \
     tools/database/foundry_platform_db_schema_rebuild_protection.mjs \
     tools/database/foundry_platform_db_schema_safety.mjs \
     tools/database/foundry_platform_db_secret_config.mjs \
     tools/database/platform_postgres_backup_continuity.mjs \
     tools/database/postgres_sequence_resume.mjs \
     ./tools/database/
COPY tools/storage/data_connection_retention_policy.mjs \
     tools/storage/prepare_data_connection_retention_requests.mjs \
     ./tools/storage/

RUN mkdir -p /app/.platform /app/.foundry /data/ai_dataset /var/lib/foundry-functions \
    && chown node:node /app/.platform /app/.foundry /data/ai_dataset /var/lib/foundry-functions \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm /usr/local/bin/pnpx /usr/local/bin/yarn /usr/local/bin/yarnpkg \
    && find / -xdev -type f \( -perm -4000 -o -perm -2000 \) -exec chmod a-s {} + 2>/dev/null

USER node
EXPOSE 8790
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PLATFORM_API_PORT||'8790')+'/api/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "apps/api/dist/server_public.js"]

FROM runtime AS functions-worker
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
HEALTHCHECK NONE
CMD ["node", "apps/api/dist/functions_deployment_worker.js"]

FROM runtime AS app
