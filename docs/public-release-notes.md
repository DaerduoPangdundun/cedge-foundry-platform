# Cedge Foundry Platform public release notes

See the [installation guide](deployment/en-US/source-deployment.md) and [license](../LICENSE).

## Standalone Public Edition

- The API, web app and PostgreSQL schema have independent public entry points and migrations.
- The drawing engine supports native PDF rendering, text extraction and indexing. Reusable CAD geometry and DXF functions are available through shared package exports.
- Use **Connection settings** to test a PostgreSQL data source without a manual approval request. Diagnostics report when the connector runtime cannot reach the source.
- For an upgrade from an earlier publish, initialize a separate database and follow the [database migration guide](../apps/api/schema/baseline/README.md).
