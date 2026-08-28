ARG POSTGRES_BASE_IMAGE=postgis/postgis:18-3.6-alpine@sha256:4f8df0958dd321f520f917be5d0b338802928e4e1ebc4720f774168f4bbc2836
FROM ${POSTGRES_BASE_IMAGE}

ARG PGBACKREST_PACKAGE_VERSION=2.58.0-r0
ARG FOUNDRY_PITR_CONTRACT_SHA256
RUN apk add --no-cache "pgbackrest=${PGBACKREST_PACKAGE_VERSION}" \
    && pgbackrest version | grep -F "pgBackRest ${PGBACKREST_PACKAGE_VERSION%-r0}" \
    && printf '%s' "${FOUNDRY_PITR_CONTRACT_SHA256}" | grep -Eq '^[a-f0-9]{64}$'

LABEL io.foundry.postgres-pitr.contract-sha256="${FOUNDRY_PITR_CONTRACT_SHA256}"

COPY --chmod=0755 tools/database/postgres-pgbackrest/foundry-pgbackrest-entrypoint.sh /usr/local/bin/foundry-pgbackrest-entrypoint.sh

ENTRYPOINT ["foundry-pgbackrest-entrypoint.sh"]
CMD ["postgres"]
