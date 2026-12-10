# Public PostgreSQL schema

The manifest records the independently versioned public baseline. Use an empty PostgreSQL 18 database with PostGIS and pg_trgm available. Run the edition's `npm run db:schema:apply` from its repository root with a migration connection and a restricted application role. The bootstrap and migrator check the database lineage before applying SQL.

## Existing installations

Earlier publishes used a different schema lineage. Start a new public database while keeping the old database and its backups available for rollback. Apply the public baseline and prepare a reviewed transfer for the data you own and intend to carry over.

Compare source and target tables, columns, and foreign-key dependencies first. Transfer compatible core rows through column- and table-specific mappings. Preserve row identifiers and tenant boundaries. Rebuild or validate derived projections in the new database, and verify sequence heads and tenant isolation before changing the application's connection. Keep the destination's own migration ledger.

Use the original edition to retain access to legacy finance data. The public bootstrap does not adopt a database with a different lineage. Future migrations against an initialized public database can use that edition's normal protected upgrade process.
