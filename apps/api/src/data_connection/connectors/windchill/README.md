# Windchill Connector

This directory keeps the API-side Windchill adapter thin and separates the
larger platform integrations by responsibility.

- `adapter.ts`: Data Connection adapter entrypoint and service-mode selection.
- `windchill_connector_*`: local catalog, config, health, and snapshot fallback.
- `windchill_incremental.ts`: metadata-gated, entity-scoped composite cursor and
  ordered WRS keyset-query contract for incremental upserts (not CDC).
- `artifact_projection/`: object and ontology projections from persisted sync artifacts.
- `writeback/`: governed action definitions and Windchill write executor.
