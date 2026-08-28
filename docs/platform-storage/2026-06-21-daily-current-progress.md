# Platform Storage Daily Log - 2026-06-21 - Current Progress

Date: 2026-06-21

Checkpoint commit: `b61f59076 checkpoint: platform storage scale optimization`

This document is the short, current-state companion to
[Platform Storage Scale Optimization](2026-06-21-daily-scale-optimization.md).
The longer document remains the detailed engineering ledger; this file records
where the storage system stands now, what Palantir-style design ideas we are
copying, and what still needs work.

## Current Verdict

The storage layer is no longer just a basic control-plane persistence store. It
now has the shape of a scalable platform data plane:

- PostgreSQL is base-schema-first through the manifest-ordered destructive
  modules in `apps/api/schema/baseline/`.
- The SQL baseline is split by durable ownership boundaries instead of
  base-schema ownership: core runtime, Foundry Config, Agent runtime, project
  resource files, Data Connection mirrors, AI/memory/code/apps, objects, Logic,
  ontology/asset graph, Workflow Lineage, auth/subscriptions, storage settings,
  seed data, and RLS.
- Hot control-plane reads are increasingly served from bounded projections
  instead of source-table scans.
- Project-resource files have transaction and active-view semantics.
- Data Connection source mirrors now have a first mirrored dataset data plane:
  non-dry-run connector sync artifacts project into source mirror runs,
  partitioned row events for replay/provenance, and compact current rows for
  bounded project/resource reads. Current-row and row-event reads now expose
  governance filters for mirror/source/source primary key, target
  dataset/object type, active current rows, run id, and operation, backed by
  dedicated indexes and hot query-plan checks.
- Data Connection source mirror current-state and run-history reads are now
  operationally filterable by source, source instance, mirror/run id, status,
  mode, target dataset, target object type, and schema digest. These reads no
  longer rely on the generic project audit list shape; PostgreSQL uses
  dedicated source/status/mode and target/schema indexes, and the query-plan
  probe now loads rollback-scoped source mirror fixtures.
- Data Connection source mirror checkpoints now have their own tenant-scoped
  current-state table. Mirror runs atomically upsert replayable checkpoint
  state with worker-oriented status, mode, next-run, lease-expiry, schema, and
  target-object filters, so mirror recovery is a first-class base-schema
  contract rather than inferred from history scans.
- Data Connection source mirror checkpoints now have a first worker drain
  ingress. `POST /api/data-connection/source-mirror-checkpoints/drain` reads due
  or replay-required checkpoints, resolves the matching connector sync, and
  runs the existing non-dry-run sync/mirror projection path so checkpoint-driven
  ingestion shares the same mirror-run, mirrored-row, schema snapshot, and
  schema-review contracts as manual connector syncs.
- Data Connection mirror schema drift now has a durable review queue:
  changed fingerprints create project/resource-scoped
  `platform_data_connection_mirror_schema_reviews` rows that can be listed and
  approved or rejected through the Data Connection service/API. Review list
  reads are filterable by status, change status, mirror, source, source
  instance, and fingerprint, matching the indexed governance hot path.
- Data Connection source mirror health now has a dedicated summary surface:
  the service/API can summarize mirror state, worker checkpoint state, stale
  mirrors, expired leases, and pending schema reviews without pulling large row
  pages into Node. PostgreSQL uses aggregate reads over the dedicated mirror,
  checkpoint, and schema-review tables, backed by status/source review indexes
  and hot query-plan checks.
- Data Connection source mirror governance now has the same aggregate posture:
  `/api/data-connection/source-mirror-governance` combines mirror health,
  schema-review queue counts, latest review timestamps, schema snapshot
  evidence counts, and latest recorded schema evidence without requiring
  operator surfaces to page through mirrors, reviews, or snapshots.
- Data Connection mirrored dataset reads now have a first governed query
  contract: `/api/data-connection/mirrored-dataset/query` returns active
  mirrored current rows by default and attaches the source mirror governance
  summary for the same project/resource/source/target/schema dimensions. This
  gives UI, search, and AI surfaces a product-level read model instead of
  forcing them to compose row pages and governance pages themselves. The query
  is keyset-pageable with `(updatedAt, rowId)` cursors, matching the existing
  mirrored-row object materialization scan path instead of relying on deep
  offsets.
- Data Connection mirror schema snapshots now have a separate immutable
  evidence ledger: `platform_data_connection_mirror_schema_snapshots`. Mirror
  runs write first-seen, unchanged, and changed schema evidence with previous
  and current fingerprints, artifact/field counts, source/target filters, and
  API access through `/api/data-connection/mirror-schema-snapshots`, so review
  state is derived from durable evidence rather than volatile comparison state.
- Materialization and projection health now exist as first-class storage
  concepts.
- Retention, archive/export, partition, lock, query-plan, capacity, benchmark,
  and scale-evidence tooling are part of the normal persistence check surface.
- Control Panel persistence views can expose scale-evidence posture from the
  latest artifact.

The system is meaningfully stronger than before, but it is not yet a proven
Palantir-class data operating system. The remaining gap is less about local
tables and more about long-running data-plane behavior: mirror-first ingestion,
schema evolution UI, CDC/incremental sync, replay, cross-module governance, and
multi-hour evidence.

## Palantir-Inspired Design Thought

Public Foundry documentation points to a consistent product philosophy:
external systems are not treated as the only runtime truth for every user
workflow. Foundry pulls data into governed platform structures, versions it,
indexes it, derives object views from it, and lets ontology/actions/search/AI
operate over those governed platform views.

Useful public references:

- https://www.palantir.com/docs/foundry/data-integration/datasets
- https://www.palantir.com/docs/foundry/data-integration/core-concepts-cdc
- https://www.palantir.com/docs/foundry/object-backend/overview
- https://www.palantir.com/docs/foundry/object-edits/materializations
- https://www.palantir.com/docs/foundry/building-pipelines/maintaining-incremental-performance

The design lesson for this project is:

1. Mirror what the platform needs to serve reliably.
2. Keep raw source references and lineage, but avoid making every page depend
   on live federated reads.
3. Store immutable snapshots or append/change transactions before deriving
   active views.
4. Build ontology objects, object sets, search indexes, and AI context from
   governed projections, not ad hoc source calls.
5. Keep large binaries behind blob/media references instead of embedding them
   into object or record payloads.
6. Treat compaction, retention, archive/export, and partition maintenance as
   part of the product, not as emergency DBA work.
7. Prove scale with repeatable artifacts: query plans, benchmark windows,
   archive residual checks, materialization queue health, and freshness status.

In short: the platform should prefer its own governed, versioned, indexed,
materialized data plane. External systems remain sources of truth, but product
workflows read stable platform views whenever possible.

For Data Connection, this maps to deliberately separate storage contracts:
current mirror state, worker replay checkpoints, immutable mirror-run history,
immutable schema-snapshot evidence, schema-review queues, mirrored current rows,
and mirrored row-event history. Keeping those states separate is the important
architecture decision: each hot path gets its own indexes and query-plan gate
instead of being hidden inside one generic JSON record shape.

## What Is Already In Place

### Base Storage

- Manifest-ordered destructive base-schema modules are now the intended local storage
  reset path.
- PostgreSQL domain stores cover agents, asset graph, code, data connection,
  logic drafts, memory, objects, ontology, project files, project resources,
  resource management, subscriptions, workflow lineage, and write proposals.
- Shared persistence helpers and generic summaries reduce repeated scan-style
  patterns.

### Projection and Materialization

- `PlatformMaterializationPersistence` and the materialization worker introduce
  queued/running/completed/failed job state.
- Object index, project-resource file, resource-management, workflow-lineage,
  and global-search materialization paths exist.
- Persistence summary includes projection/materialization health so operators
  can see whether derived views are drifting.

### Mirror-Like Surfaces Already Started

- Data Connection saved project sources are projected into the platform registry
  instead of being only UI-local discovery records.
- Global Search has a PostgreSQL persistence domain and runtime materialization
  path.
- Project-resource files use transaction history plus an active view, which is
  the same general shape needed for mirrored datasets.
- Object index materialization separates object read/search surfaces from raw
  object writes.
- Data Connection mirror schema evidence is now queryable as an immutable
  snapshot ledger, while the schema review queue remains the human workflow
  surface over that evidence.

These are the right building blocks, but they are not yet a full mirror-first
ingestion layer.

### Operational Scale Evidence

The storage tooling now includes:

- `db:storage:status`
- `db:capacity:status`
- `db:index:status`
- `db:retention:status`
- `db:retention:policy`
- `db:retention:archive`
- `db:retention:archive:probe`
- `db:partition:plan`
- `db:partition:maintain`
- `db:materializations:status`
- `db:query-plans:status`
- `db:query-plans:evidence`
- `db:query-plans:probe`
- `db:benchmark:soak`
- `db:scale:snapshot`
- `db:scale:gate`
- `db:scale:evidence`

The important shift is that performance is now inspectable. The platform can
separate "we hope this is fast" from "we have artifacts showing current query
plans, benchmark cleanup, archive residuals, and evidence freshness."

Latest local rebuild/proof on 2026-06-21:

- `npm run db:schema:rebuild` applied all 15 destructive base modules.
- `npm run db:schema:status` reported 15/15 matched modules; the Data
  Connection mirror baseline checksum is
  `bb9aaeca6a39bbbb1d2f7bfbdb5146c7e92bbf5b3a84dd325048b957c4ce2ebd`.
- `npm run db:readiness:status` reported `ready` with 94/94 critical indexes
  present and no drift.
- `npm run db:query-plans:status` reported 72/72 watched reads `ok`.
- `npm run db:query-plans:coverage` reported 13/13 hot-filter families `ok`.
- `npm run db:query-plans:probe -- --yes --strict` reported 54/54
  high-cardinality probe reads `ok`, including the mirror schema review health
  queues, with zero rollback residual rows across 34 fixture tables.
- `npm run db:persistence:check` and `npm run architecture:check` passed after
  the baseline rebuild and snapshot-ledger wiring.
- `npm run node:build` rebuilt the runtime output that service startup uses,
  and `/api/health` reported PostgreSQL persistence `ready` after restart.
- The seeded local platform admin account is `admin / 1234567890`.

## Remaining Gaps

### 1. Full Mirror-First Data Plane

Current connectors and project-source projections do not yet form a complete
mirror engine. Missing pieces:

- long-running connector worker processes that repeatedly call the checkpoint
  drain contract and claim leases across tenants;
- broader CDC/incremental checkpoint policy and watermark advancement;
- richer schema-diff review UI over the new durable schema snapshot ledger;
- broader connector feeds into the source row journal/current-row data plane
  beyond the current sync-artifact projection path;
- file/object change journals beyond mirrored dataset rows;
- replay after failed or interrupted ingestion;
- source-to-dataset and source-to-ontology binding contracts;
- richer operator UI around mirror lag, stale source health, and schema-review
  pressure.

This is still the biggest Palantir-style gap. The platform now has dedicated
source mirror current state, partitioned mirror-run history, and a
worker-owned service/API ingress that atomically records mirror current state,
run history, and audit events. It also has a first mirrored dataset data plane:
partitioned row events preserve source-row history while current mirrored rows
provide the compact active view for project/resource-scoped reads. The first
real connector bridge now exists: completed non-dry-run connector sync artifacts
project through the same source-mirror and mirrored-row write contracts used by
future workers. Global Search rebuilds and no-snapshot system-search fallback
now index active mirrored current rows as `data_connection_mirrored_row`
documents through keyset-paged mirror-row scans, giving the first governed read
projection over mirrored source data. Global Search snapshot document writes now
enter PostgreSQL in bounded JSONB recordset batches instead of one giant payload.
The core object source now also materializes active mirrored rows as
project-scoped `PlatformObjectRecord` records and Object Index rebuilds can
persist/query them through the existing object-index snapshot path. The mirror
projection now publishes the base `DataConnectionMirroredRow` ontology
datasource, object type, and review query pattern so mirrored data is visible as
a governed generic ontology view. Non-dry-run connector sync mirror projection
now also publishes minimal source-specific ontology definition projections for
artifact-backed object types into the same published ontology projection store
used by Foundry Config overlays. Those published mirror projections now carry
schema governance metadata: schema digest, field fingerprint, artifact ids, run
lineage, publication mode, review state, and evidence. Changed fingerprints now
also create deterministic pending rows in
  `platform_data_connection_mirror_schema_reviews`, with list and approve/reject
  service/API entry points and indexed filters for status, mirror, source, source
  instance, and field fingerprint. Mirror runs now also upsert
  `platform_data_connection_source_mirror_checkpoints`, giving workers a
  bounded source/status/mode/next-run page and an expired-lease recovery page
  without scanning run history. Mirror runs now also upsert immutable
  `platform_data_connection_mirror_schema_snapshots`, so first-seen, unchanged,
  and changed schema evidence can be listed independently of review state. It
  now has an explicit checkpoint drain ingress that runs due/replay-required
  checkpoints through the connector-backed non-dry-run sync path. It still
  needs long-running connector workers, richer CDC/incremental checkpoint
  policies, a richer user-facing schema-diff workflow over that evidence and
  review queue, streaming candidate generation for very large snapshots, and
  fuller governed dataset semantics beyond the first query contract.
Mirrored dataset rows and row events now also support the read dimensions those
surfaces need at scale: project/resource pages, source primary-key lookup,
target dataset/object active-row pages, and run/operation event history. Those
shapes are covered by `db:query-plans:coverage`, `db:query-plans:probe`, and
the critical-index readiness gate.
The projection writer now compares each run against the previous current mirror
by exact `mirrorId`, records `first_seen` / `unchanged` / `changed` schema
state, stores added/removed/changed field summaries, and emits a schema
governance audit event for first-seen or changed schemas. Changed schemas are
flagged `schema_changed_review_recommended` and persisted into the schema
review queue, which gives the approval surface a durable evidence packet
instead of making it infer drift from raw snapshots.
The source mirror operational API now has the same indexed posture as the row
data plane: current mirrors, replay checkpoints, and run history can be
narrowed by source identity, status, mode, target dataset/object, and schema
digest, with hot query-plan checks and rollback probe fixtures covering current
source/status/mode pages, checkpoint due pages, expired checkpoint leases, and
target/schema access paths.

### 2. Dataset Storage Semantics Beyond Project Files

Project-resource file transactions are a strong start, but the platform does
not yet have a complete dataset engine with:

- source snapshot, append, update, and delete transaction families;
- branch and rollback semantics across all mirrored dataset types;
- compacted active views for large source datasets;
- column/statistics metadata for query planning and search;
- file/blob layout strategy for large tabular and media payloads.

### 3. Long-Horizon Proof

The scale-evidence runner exists and has smoke-level proof, but the platform
still needs a current completed `review` or `multi-hour` artifact with:

- repeated query-plan windows;
- benchmark soak windows;
- high-cardinality archive/export probe;
- zero benchmark cleanup residuals;
- zero archive residuals;
- materialization queue health;
- partition readiness;
- required completed evidence freshness.

Until this exists, the system is architecturally improved but not fully
performance-proven.

### 4. Cross-Module Governance Consistency

Ontology, objects, global search, project resources, data connection, workflow
lineage, and AI context should all read from governed platform projections.
There are now good boundaries, but the project still needs ongoing scans for:

- ad hoc page-size scans;
- direct source-table reads in product routes;
- missing tenant/project filters;
- frontend assumptions that bypass backend-owned state;
- search results that do not carry lineage or permission context.

### 5. Cloud Operations and Scheduling

The tools exist, but scheduled operations are not yet fully productized:

- periodic scale snapshots;
- scheduled materialization queue drains;
- scheduled retention/archive windows;
- partition maintenance windows;
- scale evidence status monitors;
- operator dashboards and alerts.

## Recommended Next Work

1. Turn the explicit source mirror checkpoint drain into a scheduled or
   service-hosted worker loop for PostgreSQL or REST API demo data, with
   checkpoint lease claiming and replay policy.
2. Extend the mirror-published source-specific ontology projections with
   schema-diff approval over the recorded mirror governance metadata, richer
   type inference, and governed dataset query/materialization workflows using
   the existing materialization queue.
3. Add Control Panel visibility for source mirror lag and last successful
   ingestion.
4. Run `db:scale:evidence -- --profile review --yes --strict` on a configured
   local PostgreSQL instance and keep the resulting artifact as the next
   checkpoint.

## Design Boundaries

- Do not make Redis or any cache the source of truth.
- Do not put large binary payloads directly into generic records.
- Do not depend on live federated source reads for normal product pages.
- Do not bypass governed writes for user-visible object edits.
- Do not let search or AI context read ungoverned source data without lineage
  and permissions.

The target is not "copy every byte blindly." The target is a governed platform
data plane: mirror hot and operationally important data, preserve lineage back
to source systems, keep large payloads in blob/media references, and serve
product workflows from versioned, indexed, permission-aware platform views.
