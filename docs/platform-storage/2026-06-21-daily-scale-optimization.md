# Platform Storage Daily Log - 2026-06-21 - Scale Optimization

Date: 2026-06-21

This note defines the target direction for large-scale storage work in
`D:\foundry_platform`. It is based on the current PostgreSQL persistence
implementation and on public Palantir Foundry storage concepts:

Current short-form progress and Palantir-inspired design notes are tracked in
[Platform Storage Current Progress](2026-06-21-daily-current-progress.md).

- Foundry datasets are file-backed, versioned by dataset transactions, and use
  `SNAPSHOT`, `APPEND`, `UPDATE`, and `DELETE` transaction types.
- Foundry's Ontology backend separates ontology metadata, object databases,
  Object Set Service reads, Actions writes, Object Data Funnel indexing, and
  Functions on Objects.
- Object Storage V2 moves away from exposing broad low-level database APIs and
  instead syncs objects through a funnel into specialized object databases.
- Media and large binary assets are represented through media references rather
  than being embedded directly in object payloads.
- Incremental pipelines need compaction/snapshot strategies because excessive
  file and transaction counts eventually degrade active-view reads.

Reference links:

- https://www.palantir.com/docs/foundry/data-integration/datasets
- https://www.palantir.com/docs/foundry/object-backend/overview
- https://www.palantir.com/docs/foundry/object-backend/object-storage-v2-breaking-changes
- https://www.palantir.com/docs/foundry/media-sets-advanced-formats/media-in-ontology
- https://www.palantir.com/docs/foundry/building-pipelines/maintaining-incremental-performance
- https://www.palantir.com/docs/foundry/object-edits/materializations

## Current Status

The current PostgreSQL control-plane store is in a good starting position:

- PostgreSQL schema creation is now performance-first and base-schema-first:
  `apps/api/schema/baseline/` contains manifest-ordered destructive base-schema
  modules. Older local databases should be recreated instead of patched
  through older incremental SQL flows.
- The baseline is no longer organized as a small set of broad SQL slabs. The
  manifest now separates Foundry Config, Agent runtime, project resource files,
  Data Connection mirrors, object index, Logic runtime, ontology/asset graph,
  Workflow Lineage, auth/subscriptions, storage parameters, seed data, and RLS
  into distinct base modules. Operational review output remains in status and
  repair-plan commands; it is not treated as an incremental schema history.
- After recreating the local schema from the then-current baseline on 2026-06-19, the
  default `PostgresPlatformPersistenceService` benchmark path repeatedly wrote
  12,000 benchmark operations at roughly 18k-20k+ operations/second locally.
- The baseline now includes project-resource file transaction and manifest
  tables. Existing replace writes are recorded as committed `SNAPSHOT`
  transactions while `platform_project_resource_files` remains the active view
  for current read paths.
- Project-resource file append is now first-class: the service and HTTP route
  write committed `APPEND` transactions, add metadata-only manifest rows, and
  upsert the active view without deleting or rewriting the existing file set.
- Project-resource file compaction is now first-class: the service and HTTP
  route can write a fresh metadata-only `SNAPSHOT` from the active view and
  prune older transaction/manifest history for the resource.
- Project-resource file transaction reads are now first-class: the HTTP route
  can keyset-page committed file transactions and can resolve
  `/files?endTransactionId=...` from manifest history using the latest
  `SNAPSHOT`/`DELETE` reset point.
- Project-resource file branch pointers are now first-class: committed writes
  advance the `master` branch pointer, `GET .../file-branches` pages resource
  branches, `POST .../file-branches` creates a branch that optionally points to
  an existing committed transaction, and `/files?branchName=...` resolves a
  branch view from manifest history without copying files. Branch reads can
  also accept an explicit fallback branch chain, resolving the first requested
  branch that has a committed pointer without silently defaulting to `master`.
- The default benchmark path writes the same 12,000 operations at roughly 20k
  operations/second locally after the APPEND write-path changes.
- Operational storage diagnostics now exist: `db:storage:status` reads
  high-growth table statistics, index sizes, dead-tuple estimates, and
  project-resource file compaction candidates without mutating the database.
- Operational capacity diagnostics now exist: `db:capacity:status` reads
  watched table/index statistics, stale analyze counters, sequential-scan
  pressure, large unused indexes, and optional `pg_stat_statements` slow-query
  pressure without mutating schema, resetting statistics, vacuuming, or
  dropping indexes.
- Generic persistence summary reads no longer run `count/max group by` over
  `platform_records`, `platform_key_values`, or `platform_events`. Record,
  key-value, and event writes maintain tenant-scoped
  `platform_record_summary`, `platform_key_value_summary`, and
  `platform_event_summary` rows, so the control-plane summary endpoint stays on
  bounded projection tables.
- Ontology definition summary reads no longer run `count/max group by` over the
  source projection table. Replace/clear writes refresh the tenant-scoped
  `platform_ontology_definition_summary` table, and persistence summary reads
  use that bounded projection instead of scanning `platform_ontology_definitions`.
- Ontology overlay loading now reads published ontology definitions first and
  falls back to dedicated Foundry Config published-draft persistence, avoiding
  compatibility scans over `platform_records`.
- Project-resource summary reads no longer run `count/max group by` over the
  resource active-view table. Project-resource upserts refresh tenant-scoped
  `platform_project_resource_summary` rows for the affected project IDs, and
  persistence summary reads that bounded projection instead of scanning
  the current canonical/project search surface (now `platform_resources` plus
  `platform_project_resource_search_projection`).
- Project-resource needle lookups are now first-class through
  `PlatformProjectService.getResource(projectId, resourceId, access)`.
  Logic, Agent Studio, Workshop, Pipeline, Data Connection, and shared route
  project-resource validation use that exact lookup instead of reading a
  500-row project resource page and searching it in memory.
- Code repository project-resource sync now uses exact `getResource` for known
  resource ids and `searchResources({ projectId, query: repoId,
  resourceType: CODE_REPOSITORY_RESOURCE_TYPE })` for repo-id binding recovery.
  Creating or updating a repository no longer scans a bounded project resource
  page to find the matching code resource.
- Code repository tree reads now request metadata with a `limit + 1` bounded
  page and mark the returned tree root as `truncated` when more rows exist.
  Large repositories no longer ask the Code file projection for 100,000
  metadata rows just to render a tree.
- Foundry Code checks, builds, and lineage now use metadata-first candidate
  reads: they list only active `.py` and `.json` file metadata with a bounded
  `limit + 1` page, then read content only for that transform-candidate page.
  Code changes use active file metadata for the changed-file list instead of
  enumerating full repository payloads.
- Data Connection scoped connector registry materialization now reads saved
  project source links through project-resource projection search constrained
  by `projectId`, `status: "active"`, and
  `DATA_CONNECTION_SOURCE_RESOURCE_TYPE`. Opening a project-scoped registry no
  longer scans the 500-row project resource page to discover saved connector
  sources.
- Project-resource file summary reads no longer run `count/sum/max group by`
  over the file active-view table. Replace/append/delete active-view writes
  refresh one tenant-scoped `platform_project_resource_file_summary` row per
  project resource, and persistence summary reads aggregate that bounded
  projection instead of scanning `platform_project_resource_files`.
- Logic draft summary reads no longer run `count/max group by` over the draft
  active-view table. Draft upserts read the previous project scope before the
  write, refresh previous and current project scopes into
  `platform_logic_draft_summary`, and persistence summary reads that bounded
  projection instead of scanning `platform_logic_drafts`.
- Workflow Lineage runtime summary reads no longer run runtime-level
  `count/filter/max group by` scans over the relationship and removed-edge
  active-view tables. Relationship and removed-edge upserts, plus overlay
  compaction, refresh `platform_workflow_lineage_runtime_summary` for the
  affected runtime, and persistence summary reads that bounded projection
  instead of scanning `platform_workflow_lineage_relationships` or
  `platform_workflow_lineage_removed_edges`.
- Asset Graph summary reads no longer count latest snapshots, nodes, and edges
  through source-table subqueries. Snapshot writes increment
  `platform_asset_graph_summary` for the namespace and persist the latest
  snapshot id, runtime id, node count, edge count, and persisted timestamp, so
  persistence summary reads avoid `platform_asset_graph_latest`,
  `platform_asset_graph_snapshots`, `platform_asset_nodes`, and
  `platform_asset_edges`.
- Resource Management summary reads now reuse the latest
  `platform_resource_management_summary_snapshots` projection for both
  unrestricted and restricted callers. Restricted responses filter the snapshot
  by project membership and rebuild only the in-memory derived inventory
  sections, avoiding per-request project/resource storage scans.
- Resource Management summary rebuild/fallback now prefers batched
  project-resource projection search with `limitPerProject: 500` for current
  and archived resources. This keeps the old per-project cap semantics while
  avoiding fixed 2N `listResources` calls when the projection search surface is
  available.
- Resource Management AIP usage, cost usage, budget, anomaly detector, and
  queue records now use dedicated PostgreSQL tables instead of generic
  `platform_records`; `db:storage:status` watches those tables for bloat and
  growth pressure.
- Data Connection governed writeback proposals and sync schedules now use
  tenant-scoped PostgreSQL queue tables
  (`platform_data_connection_writeback_proposals` and
  `platform_data_connection_sync_schedules`) instead of generic
  `platform_records`. Project/resource list reads and status/due-time scans stay
  indexed on those tables, and `db:storage:status` watches them for queue growth.
- Data Connection mirror schema drift now uses a dedicated tenant-scoped
  PostgreSQL review table
  (`platform_data_connection_mirror_schema_reviews`) instead of generic records
  or Foundry Config overlay state. Changed mirror fingerprints create
  deterministic pending reviews with project/resource, mirror, status, and
  fingerprint indexes; the service/API can list, filter by indexed governance
  dimensions, and approve/reject those rows.
- Data Connection mirror schema snapshots now use a dedicated tenant-scoped
  immutable evidence table
  (`platform_data_connection_mirror_schema_snapshots`) instead of treating
  schema comparison as transient run payload. Mirror-run writes preserve
  first-seen, unchanged, and changed schema evidence with source, target,
  fingerprint, artifact, and field-count filters; the service/API can list
  those snapshots separately from the human review queue.
- Data Connection mirror governance now exposes a dedicated aggregate API over
  that mirror/checkpoint/review/snapshot state. Operator views can read mirror
  health, pending/decided review counts, changed-schema counts, schema evidence
  totals, artifact/field counts, and latest governance timestamps from indexed
  PostgreSQL aggregates instead of composing multiple paged lists in Node.
- Data Connection mirrored dataset reads now expose a governed query API over
  the active current-row view. `/api/data-connection/mirrored-dataset/query`
  defaults to active rows and attaches the matching source mirror governance
  summary, so product surfaces can read mirrored data and governance posture
  through one backend-owned contract instead of composing row and governance
  lists client-side. The governed query is keyset-pageable with `(updatedAt,
  rowId)` cursors, reusing the same mirrored-row scan posture already used by
  Object Index materialization.
- Data Connection source mirror checkpoints now use a dedicated tenant-scoped
  PostgreSQL current-state table
  (`platform_data_connection_source_mirror_checkpoints`) instead of deriving
  recovery state from run-history scans. Mirror-run writes upsert checkpoint
  status, checkpoint/watermark, replay hints, worker lease, next-run, schema,
  and target binding in the same persistence batch; worker due-page and
  expired-lease recovery reads stay covered by dedicated hot indexes.
- Data Connection source mirror checkpoint drain now has a service/API ingress.
  `POST /api/data-connection/source-mirror-checkpoints/drain` reads due,
  replay-required, or expired-lease checkpoints, resolves a matching connector
  sync from the registry, and triggers the existing non-dry-run sync mirror
  projection path. This is the first executable bridge from durable checkpoint
  state into worker-style mirror ingestion, without introducing a separate
  write path.
- Long-turn Memory ingest jobs and queue pointers now use dedicated tenant-scoped
  PostgreSQL tables (`platform_memory_ingest_jobs` and
  `platform_memory_ingest_job_queue`) instead of generic `platform_records`.
  Status, project/resource, and updated-time reads stay indexed for worker
  claims, replay, metrics, and queue drains.
- Governed write proposals and execution outbox attempts now use dedicated
  tenant-scoped PostgreSQL tables (`platform_governed_write_proposals` and
  `platform_governed_write_execution_outbox`) instead of generic
  `platform_records`. Proposal review, status queues, project/resource filters,
  and retry/drain ordering stay indexed while audit events remain append-only in
  `platform_events`.
- Agent runtime state packets now use dedicated tenant-scoped PostgreSQL tables
  (`platform_agent_context_compactions`,
  `platform_agent_scheduler_fairness`, and
  `platform_agent_provider_usage_state`) instead of generic
  `platform_key_values`. Context compaction lookups, scheduler fairness state,
  and provider usage ledger mutations keep their existing runtime contracts
  while moving hot state onto indexed Agent tables.
- Subscription and checkout intent state now use dedicated tenant-scoped
  PostgreSQL tables (`platform_subscriptions` and
  `platform_subscription_checkout_intents`) instead of generic
  `platform_records`. Current-subscription reads, checkout intent writes,
  Stripe reference tracking, and status/updated-time diagnostics stay on
  indexed billing tables.
- Scoped project search now reuses the latest
  `platform_global_search_documents` projection when a `projectId` is present,
  so project-bound system search and Agent awareness current-project search do
  not rebuild project/resource candidates in request scope. Restricted
  account-wide search resolves the caller's visible active project ids once and
  passes that set into the projection query, so Global Search can return global
  documents plus visible-project documents without opening each project's
  resource list.
- Global Search projection rebuilds and no-snapshot system-search fallback now
  build project-resource candidates through batched
  `searchResources({ projectIds, limitPerProject: 200 })` calls. Per-project
  `listResources` remains only as a compatibility fallback when the projection
  search surface is unavailable.
- Global Search projection rebuilds and no-snapshot system-search fallback now
  include active Data Connection mirrored dataset current rows as
  `data_connection_mirrored_row` documents through `(updatedAt, rowId)` keyset
  pages instead of a fixed row cap. This gives mirrored source rows a first
  governed searchable projection. Core object records now also include active
  mirrored rows, and Object Index rebuilds persist/query them as
  project-scoped `PlatformObjectRecord` records. The mirror projection now also
  contributes the base `DataConnectionMirroredRow` ontology datasource, object
  type, and review query pattern. Non-dry-run connector sync mirror projection
  also writes minimal source-specific ontology definition projections for
  artifact-backed object types into the published ontology projection store.
  Changed mirror fingerprints now also create pending schema review rows in the
  dedicated Data Connection review table and immutable schema snapshot rows in
  the Data Connection schema evidence ledger. The first governed dataset query
  API now exists over active mirrored rows plus mirror governance. The next
  scale step is streaming candidate generation for very large snapshots,
  richer schema-diff UI, and fuller governed dataset semantics.
- Data Connection mirrored dataset current-row and row-event reads now expose
  the governance dimensions required by the mirror data plane: project/resource
  pages, source primary-key lookup, target dataset/object active-row pages, and
  run/operation event history. The base schema keeps dedicated hot indexes for
  those shapes, including an active-row partial index for the current object
  view and a run/operation index for partitioned event replay.
- Data Connection source mirror current-state and run-history reads now use
  dedicated operational filters instead of the generic audit-list shape. Current
  mirrors are indexed for source/status/mode and target dataset/object/schema
  pages; partitioned mirror runs carry matching source/status/mode and
  target/schema started-history indexes. Route, service, memory, and PostgreSQL
  implementations share the same filter contract, and the query-plan probe
  includes rollback-scoped fixtures for both current mirrors and run history.
- Data Connection source mirror checkpoints are now part of the same
  base-schema mirror contract. `platform_data_connection_source_mirror_checkpoints`
  stores worker-recoverable checkpoint state with source/status/mode/next-run
  and expired-lease indexes, and the query-plan status/probe inventory covers
  both due checkpoint scheduling and stale running-lease recovery.
- Account-scoped Agent project-resource inventory now uses one batched
  `PlatformProjectService.searchResources({ projectIds })` projection read
  after resolving visible projects, instead of issuing one `listResources`
  storage read per project. The service layer intersects requested project ids
  with the caller's visible project set before passing them to PostgreSQL.
- Agent awareness account context uses the same batched project-resource
  projection path to populate resource summaries and file-preview candidates.
  It falls back to per-project `listResources` only when projection search is
  unavailable, keeping the normal Agent Studio context build off the N-project
  resource-list pattern.
- Agent Pipeline discovery now resolves account project ids once and searches
  `data-pipeline` resources through the project-resource projection in one
  `searchResources({ projectIds, resourceType: "data-pipeline" })` call,
  falling back to per-project resource lists only for compatibility.
- Conflict-key diagnostics now exist: `db:conflict-keys:status` reads
  PostgreSQL catalogs for the narrow idempotency/ref tables that protect
  partitioned history ledgers. It verifies table presence, required claim
  columns, primary/unique conflict keys, timestamp cursor indexes, and FORCE
  RLS without mutating schema or data.
- On the current configured local PostgreSQL database,
  `db:conflict-keys:status -- --strict` reports `ok`: all 9 watched
  idempotency/ref-table contracts are present, all 9 conflict keys are valid,
  all supporting indexes are valid/ready, and there are zero missing tables,
  missing columns, or invalid indexes.
- Benchmark cleanup is scoped by tenant and namespace and removed all generated
  rows after the 2026-06-19 run.
- Benchmark profiles now cover the default control-plane write mix,
  `control-plane-100k`, `control-plane-1m`, and a `mixed-object-file` workload
  that writes project/resource metadata, project-resource file APPEND
  transactions/manifests, object-index snapshots, indexed objects, object links,
  events, and transactions.
- Benchmark dry-run output now includes `writeImpact`, so 100k, 1m, and mixed
  object/file profiles report estimated operations per batch, database row
  impact per batch, payload bytes per batch, and large-batch transaction-size
  findings before any PostgreSQL write is attempted.
- Benchmark execution now supports `--concurrency`: total batches are divided
  across workers, so concurrency tests measure write contention without
  accidentally multiplying the configured workload.
- A small configured-PostgreSQL concurrent mixed benchmark smoke wrote 64
  operations across four total batches split between two workers, kept all
  batches `impactStatus: ok`, cleaned benchmark rows back to zero, and left
  `db:locks:status:strict` green afterward. This is a smoke signal, not yet a
  representative high-concurrency soak.
- A larger configured-PostgreSQL benchmark soak now exercises the same mixed
  object/file workload at 8 workers: `db:benchmark:soak -- --yes --strict
  --batches 48 --batch-size 100 --concurrency 8 --min-ops-per-second 100`
  wrote 24,048 operations, kept write impact `ok`, reported 11,420.73
  operations/second, passed strict lock diagnostics, cleaned 4,800 project/file
  rows plus object-index/event/transaction rows, and verified zero benchmark
  residual rows after cleanup.
- A 100k configured-PostgreSQL benchmark soak now exercises the same mixed
  object/file workload at 10 workers with hard size gates:
  `db:benchmark:soak -- --yes --strict --batches 100 --batch-size 200
  --concurrency 10 --min-ops-per-second 100 --min-total-operations 100000
  --min-worker-count 10` wrote 100,100 operations, reported 13,705.47
  wall-clock operations/second and 1,440.62 sequential operations/second, kept
  every batch `impactStatus: ok`, passed strict lock diagnostics with zero
  waiting locks/advisory locks/long transactions, cleaned 20,000 project/file
  rows plus object-index/event/transaction rows, repeats scoped cleanup plus
  `VACUUM (ANALYZE)` hygiene, and verified zero benchmark residual rows after
  cleanup.
- A million-operation configured-PostgreSQL benchmark soak now exercises the
  same mixed object/file workload at 10 workers with hard size gates:
  `db:benchmark:soak -- --yes --strict --batches 1000 --batch-size 200
  --concurrency 10 --min-ops-per-second 100 --min-total-operations 1000000
  --min-worker-count 10` wrote 1,001,000 operations, reported 12,048.21
  wall-clock operations/second and 1,218.21 sequential operations/second, kept
  write impact `ok`, passed strict lock diagnostics with zero waiting locks,
  advisory locks, or long transactions, cleaned 200,000 project/file rows plus
  object-index/event/transaction rows, repeated scoped cleanup plus
  `VACUUM (ANALYZE)` hygiene, and verified zero benchmark residual rows after
  cleanup. Immediate follow-up storage, capacity, and lock strict checks stayed
  green with zero dead tuples, zero unused large indexes, zero compaction
  candidates, and zero waiting/advisory/long locks.
- A unified `db:scale:gate` command now composes the readiness, storage,
  capacity, conflict-key, materialization, projection-health, lock, query-plan,
  production-data index review, scheduled-maintenance, recent completed scale-evidence status,
  high-cardinality query-plan probe with rollback-scoped production-review
  proof, archive/export probe, and benchmark soak checks into one dry-run-first
  operational gate. The default real gate uses the same 10k query-plan probe,
  requires at least one fixture production-sized hot read inside that probe,
  uses the same 5k-row-per-family archive probe and 100k mixed object/file soak
  thresholds as the latest configured-database evidence, and also requires a
  completed `multi-hour` scale-evidence artifact within seven days unless the
  operator overrides that scheduled freshness policy. The parent gate now
  rechecks scheduled-maintenance partition coverage directly: parent rebuild
  families, missing child partition ranges, and incomplete child-partition
  statement application must all be zero. It also rechecks archive probe
  coverage and hygiene directly: family ids must match every non-core watched
  retention family, exported rows must meet `fixtureFamilies *
  expectedProbeRowsPerFamily`, residual rows must be zero, and the archive
  probe summary must have no attention reasons. The
  evidence-status child also enforces the required profile's minimum
  query-plan windows, intervals, probe rows, archive/export family and row
  proof, benchmark windows, and aggregate operation floor plus enough ok
  query-plan/benchmark windows, zero attention or critical child windows, zero
  partition parent rebuild families, zero missing child partitions, zero
  planned child-partition statements, zero executed child-partition statements,
  and zero archive/benchmark cleanup residual rows.
  It now checks both the runManifest plan and the completed report's actual
  query-plan windows, ok/attention/critical child-window counters, probe
  windows, partition parent/child coverage counters, archive
  family/export/residual counters, benchmark windows, aggregate operations, and
  worker count, so a failed completed run,
  parameter-shortened artifact, under-collected report, incomplete archive
  export proof, or soak that left rows behind cannot satisfy the
  production-duration gate by carrying the `multi-hour` profile name.
- On the current configured local PostgreSQL database,
  `db:scale:gate -- --yes --strict --scale-evidence-profile smoke
  --scale-evidence-within-ms 86400000` passed on 2026-06-20 after the scale
  evidence status contract began preserving query-plan probe production-review
  counters: all 14 child gates executed successfully (`readiness`, `storage`,
  `capacity`, `conflict-keys`, `materializations`, `projections`, `locks`,
  `query-plans`, `query-plan-production-review`, `maintenance`,
  `scale-evidence-status`, `query-plan-probe`, `archive-probe`, and
  `benchmark-soak`), summary status was `ok`, and there were no findings. That
  real smoke gate included a 10k-row rollback-scoped query-plan probe with one
  required fixture production-sized hot read, a 5k-row-per-family archive probe,
  and a 100k-operation mixed object/file benchmark soak. That live gate evidence
  predates the parent-level archive probe family/row/residual cross-check and
  the expansion to full non-core retention probe coverage. Immediate follow-up
  `db:storage:status:strict` and `db:capacity:status:strict` checks also
  reported `status: ok`: 38/38 watched tables present, zero critical tables,
  zero capacity attention tables/indexes, zero unused large indexes, and zero
  project-resource file compaction candidates. The default scheduled gate still
  requires a completed `multi-hour` scale-evidence artifact within seven days;
  `db:scale:evidence:status -- --strict --require-completed-profile multi-hour
  --require-completed-within-ms 604800000` currently reports attention because
  only smoke artifacts exist.
- Lightweight scale evidence snapshots now exist: `db:scale:snapshot` runs the
  read-only or dry-run readiness, storage, capacity, conflict-key,
  materialization, projection-health, lock, query-plan, production-data index
  review, and scheduled maintenance summaries, writes a timestamped JSON report plus `latest.json`,
  and appends one trend row to `artifacts/db-scale-snapshots/index.jsonl`
  without running high-cardinality probes, archive/export probes, benchmark
  soaks, schema changes, retention deletes, or compaction jobs. The configured
  PostgreSQL run on 2026-06-20 with `--strict --output-dir
  artifacts/db-scale-snapshots` reported `status: ok`: all 9 lightweight checks
  executed, with zero failed, attention, or critical checks.
- Production-duration scale evidence orchestration now exists:
  `db:scale:evidence` is dry-run first and, with explicit `--yes`, composes a
  pre-snapshot, high-cardinality query-plan evidence series with
  rollback-scoped production-review proof, cleanup-after production seed proof,
  full non-core retention archive/export probe, mixed object/file benchmark
  soak series, and post-snapshot into one report under
  `artifacts/db-scale-evidence`. This gives the multi-hour review window a
  single artifact index instead of separate query-plan, archive, and soak
  report trees.
  The query-plan child explicitly carries `--require-production-sized-queries 1`
  by default, and `--query-plan-require-production-sized-queries <n>` raises
  that fixture proof requirement for scheduled evidence runs.
  Top-level scale evidence reports expose those fixture proof counters under
  `queryPlanProbeProductionReview*`, separate from the pre/post snapshot
  production-data index review counters.
  The archive/export child defaults to 5k rows per non-core watched retention
  family and the top-level report records `archiveProbe*` counters for family
  coverage, expected rows per family, exported rows, residual rows, and whether
  the family set matched the full non-core retention probe set.
  `db:scale:evidence:status` can now require those counters through
  `--require-completed-min-query-plan-probe-production-review-sized-queries`,
  can require archive proof through
  `--require-completed-min-archive-probe-families`,
  `--require-completed-min-archive-probe-rows`, and
  `--require-completed-max-archive-probe-residual-rows`,
  and the unified scale gate passes that requirement for the selected evidence
  profile by default.
  The evidence report, latest pointer, index rows, and status summary now carry
  pre/post snapshot production-data index review counters, so long-run review
  shows production-sized query coverage, missing or unused expected indexes,
  stale table statistics, sequential-scan pressure, plan attention queries, and
  critical query counts without opening each nested snapshot report.
  The wrapper has `smoke`, `review`, and `multi-hour` profiles so operators can
  run a quick proof, the default scheduled review, or a 36-window long soak
  without hand-copying long parameter lists. Status checks that require a
  completed profile now validate the completed report's `runManifest` against
  that profile's minimum window, interval, probe-row, benchmark, and cleanup
  proof thresholds, and also validate the actual completed query-plan windows,
  ok/attention/critical child-window counters, probe windows, benchmark windows,
  aggregate operations, and worker count before accepting the artifact.
  A configured PostgreSQL short wrapper smoke with one query-plan snapshot and
  one benchmark snapshot reported `status: ok`: pre/post snapshots were ok,
  query-plan status and probe both checked 37/37 reads with zero attention
  findings, query-plan probe production-review proof covered 36 fixture
  production-sized hot reads, the benchmark wrote 52 mixed object/file
  operations at 316.10 operations/second, and cleanup residual rows were zero.
  The same smoke artifact is intentionally rejected when a scheduler requires
  real production-data coverage:
  `db:scale:evidence:status -- --strict --require-completed-profile smoke
  --require-completed-within-ms 86400000
  --require-completed-min-production-review-sized-queries 1` reports
  `scale_evidence_completed_run_below_production_review_coverage` because the
  current local database has `productionReviewProductionSizedQueriesMax: 0`.
- A rollback-scoped production-review probe now exists:
  `db:query-plans:production-review:probe -- --yes --strict
  --rows 100 --min-actual-rows 10 --production-min-rows 100
  --require-production-sized-queries 1` was run against the configured
  PostgreSQL database and reported `ok`: 37/37 high-cardinality hot reads were
  checked, 27 fixture tables were populated inside one transaction,
  production-review coverage saw 36 fixture production-sized hot reads, the
  required coverage was satisfied, statistics were restored after rollback, and
  residual probe rows were zero. This is a fixture proof for production-review
  mechanics, not a substitute for a strict production-data review or
  multi-hour evidence.
- A persistent representative-data seed now exists for the remaining
  production-sized review gap: `db:query-plans:production-seed` defaults to
  dry-run, and with `--yes` writes the same 27-table hot-read fixture surface
  used by the rollback probe into the isolated
  `platform/platform-default/foundry-query-plan-probe` tenant namespace,
  analyzes the touched tables, and then runs the real production-review logic
  against current PostgreSQL statistics. This is the bridge between fixture
  mechanics and a strict production-data review on a non-production database:
  `db:query-plans:production-seed -- --yes --strict --rows 100000
  --production-min-rows 100000 --require-production-sized-queries 1` creates a
  true row-estimate-backed production-sized hot-read review target, while
  `db:query-plans:production-seed -- --yes --cleanup-after --rows 100000
  --production-min-rows 100000 --require-production-sized-queries 1` performs
  the same review and deletes only that seed namespace in the same command.
  `db:scale:evidence` now includes this cleanup-after proof as
  `query-plan-production-seed`; `db:scale:gate` runs the same proof directly and
  requires completed scale-evidence artifacts to expose
  `queryPlanProductionSeed*` counters with zero cleanup residual rows. The tool
  has not replaced the required `multi-hour` scale-evidence artifact; it makes
  that artifact prove a real production-sized catalog surface instead of only
  rollback-scoped fixture mechanics.
- A real mixed object/file benchmark smoke after this change wrote 26 operations
  in one batch and reported `impactStatus: ok`, 46 estimated rows, and 17,883
  estimated payload bytes before cleanup returned the benchmark namespace to
  zero rows.
- After the latest destructive baseline rebuild, a real
  `mixed-object-file` benchmark wrote 16 operations in one batch, reported
  `impactStatus: ok` with 31 estimated rows, and cleanup returned generated
  project, file transaction ref, file transaction, file manifest, object-index,
  event, and transaction rows back to zero.
- The current destructive baseline SQL has checksum
  `48a0ef547ab5e1bd6fac4abadd28feb4c5e79d7a27a517f61d8ce31f00add469`.
  Existing configured databases need a destructive rebuild before live
  schema/index/readiness status reflects the current 83-entry critical index
  contract, including Auth session expiry and audit-event lifecycle indexes.
- Retention pressure diagnostics now exist: `db:retention:status` reports
  retention-window and partition-pressure findings for high-growth history
  tables using row estimates and bounded stale-row probes by default, with
  `--exact` available for explicit stale-row counts. Current retention
  definitions watch 17 families, including Auth session history by `expires_at`
  and Auth audit-event history by `created_at`; Auth users, groups, and API keys
  remain current-state tables rather than retention-delete families.
- On the current configured local PostgreSQL database, `db:retention:status`,
  `db:retention:status:strict`, and `db:retention:status -- --exact` all report
  `ok`: 15 watched retention families were present at that time, with zero
  estimated watched retention rows, zero stale families, and zero partition
  recommendations after the latest destructive rebuild. This live snapshot
  predates the Auth session/audit retention-watch expansion to 17 families.
- Bounded retention enforcement now exists: `db:retention:enforce` is dry-run
  by default, uses exact stale-row counts, deletes with explicit `--yes` in
  small guarded batches, and keeps core events/transactions ledgers behind
  `--include-core-ledgers`.
- Retention archive/export now exists: `db:retention:archive` is dry-run by
  default, uses the same retention family definitions and core-ledger guardrails
  as enforcement, and with explicit `--yes` writes stale rows to bounded JSONL
  files plus `manifest.json` under `artifacts/db-retention-archive`. It runs in
  a read-only transaction and is the review artifact before retention pruning.
- Retention lifecycle policy review now exists: `db:retention:policy` is
  read-only, reuses retention status/archive/enforcement planning, marks every
  watched family archive-before-delete, keeps core event and transaction
  ledgers behind manual archive/replay review, and only lets non-ledger history
  families become enforcement candidates after a retained archive manifest is
  available. The configured PostgreSQL `--strict` run on 2026-06-20 reported
  `status: ok`: the then-current 15/15 watched families were covered, 2 core
  ledger families stayed manual-review-only, 13 non-ledger families were
  archive-manifest-gated enforcement candidates, and there were zero stale,
  missing, attention, or critical families. Current definition-level coverage is
  17 watched families after adding Auth session and audit-event lifecycle
  checks.
- Retention archive high-cardinality validation now exists:
  `db:retention:archive:probe` defaults to dry-run and, with explicit `--yes`,
  writes stale fixture rows for every non-core watched retention family inside
  one transaction: Auth session/audit, project-resource file
  transaction/manifest, Data Connection operation/sync, Agent
  run/harness/terminal history, Logic run/eval history, and Workflow Lineage
  tombstones. It exports them through the archive path, verifies JSONL/manifest
  probe-row counts, rolls back fixture rows, and checks zero residual rows
  across both namespace-scoped operational history and tenant-scoped Auth
  tables.
- On the current configured local PostgreSQL database,
  `db:retention:archive:probe -- --yes --strict --rows 5000 --limit 5000`
  reported `ok`: 6 representative archive families, 30,000 stale fixture rows,
  30,000 exported JSONL probe rows, about 25.7 MB of exported archive data,
  `archive.status: ok`, zero residual probe rows after rollback, and temporary
  archive artifacts cleaned by default. That evidence predates the full
  non-core retention probe expansion to 15 archive families.
- On the current configured local PostgreSQL database, `db:retention:archive`
  dry-run reported `noop` across the same pre-Auth-expansion 15 watched
  families, and
  `db:retention:archive -- --yes --family logic-runs --limit 5 --output-dir
  artifacts/db-retention-archive-live` generated a `manifest.json` with zero
  exported rows because there are no stale logic-run rows.
- On the current configured local PostgreSQL database, `db:retention:enforce`
  dry-run and `db:retention:enforce -- --yes` both reported `noop` before the
  Auth lifecycle expansion: 15 watched families, zero stale rows, zero eligible
  families, and zero deletions.
- Partition review planning now exists: `db:partition:plan` reads PostgreSQL
  partition catalogs and retention-family thresholds, marks ordinary high-growth
  parents as `requires_parent_rebuild`, verifies expected rolling monthly child
  ranges, and emits child partition DDL only for missing ranges on tables that
  are already range-partitioned parents. A partitioned parent is `ready` only
  when every reviewed monthly child table already exists; otherwise the plan is
  `needs_child_partitions`. Auth sessions and audit events are now
  retention-watch families but are still review-only parent-rebuild candidates
  until a later destructive baseline or explicit schema rebuild makes those parents
  range-partitioned.
- Partition child maintenance now exists: `db:partition:maintain` is dry-run by
  default and, with explicit `--yes`, creates only the missing monthly child
  partitions for already-partitioned watched parents. It also applies child
  storage settings, enables and forces row-level security, and creates the
  tenant-isolation policy if missing.
- Scheduled storage maintenance now exists: `db:maintenance:run` is dry-run by
  default and combines storage diagnostics, capacity/stale-statistics/index-usage diagnostics, materialization queue pressure,
  projection checkpoint/lease health, lock/long-transaction pressure, hot query-plan diagnostics, bounded retention
  enforcement planning, and missing child-partition range planning into one JSON summary. With explicit `--yes`, it applies retention
  enforcement and child-partition maintenance through the same guarded helpers,
  while keeping core ledgers behind `--include-core-ledgers` and parent-table
  rebuilds review-only. Dry-run summaries report missing child partitions as
  attention; executed summaries require every planned child-partition statement
  to be applied. With
  `--yes --enqueue-project-resource-compactions`, the same pass converts
  project-resource file compaction candidates into tenant-scoped
  `project_resource_compaction` materialization jobs and skips resources that
  already have queued/running compaction work. With
  `--yes --enqueue-projection-compactions`, it also converts storage pressure on
  object-index, workflow-lineage, resource-summary, and global-search
  projection tables into deduplicated queued materialization jobs.
- Materialization queue pressure diagnostics now exist:
  `db:materializations:status` is read-only, sets the requested tenant context
  for FORCE RLS, and reports queued/running/failed jobs, expired running leases,
  oldest queued age, per-kind backlog, and bounded queue samples from
  `platform_materialization_jobs`. Worker terminal success/failure writes are
  fenced by the running row's worker id and lease token, so a stale worker cannot
  overwrite a job after another worker reclaims it.
- Projection health diagnostics now exist:
  `db:projections:status` is read-only, sets the requested tenant context,
  unions projection checkpoint and lease keys, resolves each stream head through
  a lateral latest-transaction lookup, and reports ready, lagging, leased, and
  stale-lease projections without exposing checkpoint payload state. Strict
  mode fails scheduled gates when projection lag or stale leases appear.
- Capacity diagnostics now exist:
  `db:capacity:status` is read-only and reports production-growth pressure from
  `pg_stat_user_tables`, `pg_stat_user_indexes`, relation sizes, and optional
  `pg_stat_statements`. It catches stale statistics, dead tuple pressure,
  sequential-scan pressure, large tables, large indexes, unused large indexes,
  and slow platform queries. Development databases without
  `pg_stat_statements` stay green by default; scheduled production gates can
  require it with `--require-pg-stat-statements`.
- Benchmark soak orchestration now exists: `db:benchmark:soak` is dry-run by
  default and, with explicit `--yes`, runs the concurrent mixed object/file
  benchmark, follows with `db:locks:status:strict`, cleans benchmark rows, and
  verifies cleanup with a final dry-run count. It also supports `--iterations`,
  `--interval-ms`, and `--min-series-total-operations`, writing compact
  `soak-series-latest.json` and `soak-series-index.jsonl` artifacts under
  `artifacts/db-benchmark-soak-series` for multi-window soak evidence. It turns
  the ad hoc concurrency smoke into a repeatable storage gate.
- Read-only query-plan status now covers 68 watched read paths, including
  project/project-resource pages, project-resource search, generic
  record/key-value/event summaries, auth user/group/service-account/API-key
  directory and count reads, identity-source realm counts, membership-projection
  group counts, bounded auth session pages, auth audit event pages, and session
  user-batch resolution, Code file tree/search metadata reads, files, project-resource file transaction history,
  transaction-resolved and branch-resolved manifest views, project-resource file
  manifest blob-ref lookup, materialization job
  queue/lease/project/target reads, Global Search projections, connector
  operation/sync/source mirror current-state/checkpoint/run-history reads, mirrored dataset current rows,
  source-key current-row lookup, target dataset/object active-row pages,
  row-event project history, and row-event run/operation history, Agent/Logic histories, Object
  Index/Object Links/ObjectSet, Ontology, and Workflow Lineage
  runtime/tombstone reads.
- High-cardinality read-plan probing now covers all 49 high-growth watched read paths:
  `db:query-plans:probe` defaults to dry-run and, with explicit `--yes`,
  inserts scoped fixture rows for object index/search, object links, ObjectSet
  members, project/project-resource lists, project-resource search,
  project-resource files, project-resource file transactions/branches/manifests,
  and manifest blob-ref lifecycle lookups,
  materialization job queue/lease/project/target reads, Data Connection
  operation/sync/source mirror current-state/checkpoint/run-history reads, mirrored dataset current rows,
  source-key current-row lookup, target dataset/object active-row pages,
  row-event project history, and row-event run/operation history, Agent run/harness/terminal histories, Logic
  run/eval histories, published Ontology definitions, and Workflow Lineage
  runtime/tombstone reads. It refreshes planner statistics for the probe, runs
  `EXPLAIN (ANALYZE, FORMAT JSON, BUFFERS)`, rolls back, refreshes persistent
  stats back to the real rows, and verifies zero residual probe rows.
- Long-horizon query-plan evidence snapshots now exist:
  `db:query-plans:evidence` records read-only query-plan status into
  timestamped JSON, `latest.json`, and `index.jsonl` artifacts, compares
  checked-query and attention-query counts with the previous snapshot, and can
  include rollback-scoped high-cardinality probe evidence only when
  `--include-probe --yes` is supplied. Included probe evidence now carries
  rollback-scoped production-review proof by default, uses `--probe-rows` as
  the fixture production-size threshold, and surfaces production-review
  coverage counters in the evidence artifacts. A configured PostgreSQL strict
  evidence run on 2026-06-20 checked 37/37 read-only status plans and 37/37
  rollback-scoped high-cardinality probe plans with zero attention findings and
  zero residual probe rows, then wrote ignored local artifacts under
  `artifacts/db-query-plan-evidence`. The same command now supports
  `--iterations` and `--interval-ms` for production-duration sampling and
  writes series-level `series-latest.json` plus `series-index.jsonl` artifacts
  alongside the individual evidence snapshots. A configured PostgreSQL short
  series on 2026-06-20 with `--iterations 3 --include-probe --yes --strict`
  reported 3/3 ok snapshots, 37/37 read-only status plans per snapshot, 37/37
  rollback-scoped high-cardinality probe plans per snapshot, zero attention
  queries, and zero residual probe rows. Future probe-enabled series artifacts
  also include production-review fixture proof counters.
- Read-filter inventory coverage now exists before live `EXPLAIN` runs:
  `db:query-plans:coverage` verifies 13 required hot-filter families without
  touching PostgreSQL. It checks tenant scope, materialized text-search
  candidates, Object Index/ObjectSet/link traversal, project-resource status/
  type/search, versioned project-resource file active/manifest/transaction/
  branch views, materialization queue/lease filters, Global Search, Data
  Connection history, Agent history, Logic history, Ontology published-list,
  and Workflow Lineage runtime/tombstone filters. The root persistence gate now
  runs this static coverage check before query-plan tests so missing read-filter
  families cannot hide behind the raw number of watched queries.
- Empirical production-data index review now has a first-class read-only entry:
  `db:query-plans:production-review` runs the same 42 hot query-plan
  diagnostics and joins each hot read path with current `pg_stat_user_tables`,
  `pg_stat_user_indexes`, and `pg_index` state. It reports production-sized
  table coverage, stale analyze counters, sequential-scan pressure,
  missing/invalid/not-ready expected indexes, and expected indexes with zero
  scans on production-sized tables. `--require-production-sized-queries` now
  lets production review and the unified scale gate reject small-catalog audit
  runs that never touched production-sized hot read paths; the scale evidence
  status path has the matching
  `--require-completed-min-production-review-sized-queries` check for completed
  long-run artifacts. `db:query-plans:production-review:probe` reuses the
  rollback-scoped high-cardinality fixture rows and injects their known insert
  counts into the production-review summary before rollback, giving developers
  a repeatable way to test the review mechanics without leaving probe data
  behind. A strict run against representative production data is still needed
  before this becomes production evidence.
- Projection health now has a storage-owned readiness surface:
  `GET /api/runtime/persistence/projections` is platform-admin gated and
  reports projection checkpoint sequence, latest stream transaction sequence,
  pending transaction lag, active or stale lease status, and non-payload
  diagnostics from PostgreSQL projection tables. The PostgreSQL query reads the
  latest stream head through per-projection lateral lookups instead of
  aggregating the full transaction ledger.
- On the current configured local PostgreSQL database, `db:benchmark:soak --
  --yes --strict --batches 4 --batch-size 5 --concurrency 2` wrote 104 mixed
  object/file operations across two workers, reported 662.21 operations/second,
  kept write impact `ok`, passed strict lock diagnostics, and verified zero
  benchmark residual rows after cleanup.
- On the current configured local PostgreSQL database, `db:benchmark:soak --
  --yes --strict --batches 48 --batch-size 100 --concurrency 8
  --min-ops-per-second 100` wrote 24,048 mixed object/file operations across
  eight workers, reported 11,420.73 wall-clock operations/second and 1,839.98
  sequential operations/second, kept every batch `impactStatus: ok`, passed
  `db:locks:status:strict` with zero waiting locks/advisory locks/long
  transactions, cleaned the benchmark namespace, and verified zero residual
  rows.
- On the current configured local PostgreSQL database, `db:benchmark:soak --
  --yes --strict --batches 100 --batch-size 200 --concurrency 10
  --min-ops-per-second 100 --min-total-operations 100000 --min-worker-count 10`
  wrote 100,100 mixed object/file operations across ten workers, reported
  13,705.47 wall-clock operations/second and 1,440.62 sequential
  operations/second, kept every batch `impactStatus: ok`, passed
  `db:locks:status:strict` with zero waiting locks/advisory locks/long
  transactions, cleaned 20,000 projects, 20,000 project resources, 20,000 active
  file rows, 20,000 file transaction refs, 20,000 file transactions, 20,000 file
  manifests, four object-index snapshots/providers, 800 indexed objects, 796
  object links, 20,000 events, and 20,000 transactions, then verified zero
  residual benchmark rows.
- On the current configured local PostgreSQL database, `db:benchmark:soak --
  --yes --strict --batches 1000 --batch-size 200 --concurrency 10
  --min-ops-per-second 100 --min-total-operations 1000000
  --min-worker-count 10` wrote 1,001,000 mixed object/file operations across
  ten workers, reported 12,048.21 wall-clock operations/second and 1,218.21
  sequential operations/second, kept write impact and lock diagnostics green,
  cleaned 200,000 rows per main benchmark family, and verified zero residual
  benchmark rows.
- On the current configured local PostgreSQL database, a short soak series
  `db:benchmark:soak -- --yes --strict --iterations 2 --batches 4
  --batch-size 5 --concurrency 2 --min-series-total-operations 200` reported
  `ok`: 2/2 snapshots were ok, total operations were 208, per-snapshot
  throughput ranged from 213.98 to 643.45 operations/second, cleanup residual
  rows were zero, and the series artifacts were written under
  `artifacts/db-benchmark-soak-series`.
- Before the transaction/branch manifest-view query-plan expansion, the
  configured local PostgreSQL database ran
  `db:query-plans:probe -- --yes --strict --rows 10000 --min-actual-rows 10`
  and inserted rollback-scoped fixture rows across all 25 probe fixture tables:
  10,000 rows for most watched families, 20,000 object links for source/target
  traversal, and 20,000 Ontology definitions so the 2,000-row published-list
  page proves the intended index under higher cardinality. All 34 watched read
  paths reported `ok`, including object-type keyset reads on
  `platform_indexed_objects_type_updated_idx`, object search and ObjectSet
  materialization search on `platform_indexed_objects_search_scope_gin_idx`,
  project-resource search on `platform_project_resources_project_search_gin_idx`,
  project-resource file manifest blob-ref lookups on
  `platform_prf_manifest_blob_ref_idx`, materialization job lifecycle reads on
  `platform_materialization_jobs_queue_idx`,
  `platform_materialization_jobs_lease_idx`,
  `platform_materialization_jobs_project_updated_idx`, and
  `platform_materialization_jobs_target_idx`,
  Global Search snapshot/document projection reads on
  `platform_global_search_snapshots_latest_idx`,
  `platform_global_search_documents_search_gin_idx`, and
  `platform_global_search_documents_scope_idx`,
  source/target link traversal, project and project-resource list pages,
  project file metadata pages, Data Connection operation/sync histories, Agent
  histories, Logic histories, Ontology published lists, and Workflow Lineage
  runtime/tombstone reads. Rollback
  residual rows were zero across all fixture tables.
- After the transaction/branch manifest-view query-plan expansion and the
  latest destructive local baseline rebuild, the configured PostgreSQL database
  ran `db:query-plans:status:strict` and
  `db:query-plans:probe -- --yes --strict --rows 100 --min-actual-rows 10`.
  Both reported `ok`: all 37 then-current watched read paths used their expected exact,
  parent, or partition-child indexes, and the probe verified zero residual
  fixture rows after rollback; that live proof predates the source mirror-run
  history check added to the current definition. The probe now raises sparse search families above
  the caller's requested row count when needed: 2,000 indexed-object rows,
  20,000 project-resource rows for scoped resource search, 2,000 Global Search
  document rows, and 20,000 Ontology definitions.
- Object text search now resolves the latest object-index snapshot before the
  search query and passes it as a normal `snapshot_id` parameter. The 10,000-row
  probe caught that `latest_object_index_snapshot_id(...)` inside the search
  predicate let PostgreSQL choose an ordinary updated-order index; the split
  snapshot lookup restores stable trigram GIN candidate usage for sparse search.
  ObjectSet member materialization now uses the same split-snapshot shape for
  its batch candidate scan, so `snapshot_id = $6` remains a plain equality
  predicate before the text search filter. On tiny local catalogs, the read-only
  status check may accept a bounded `platform_indexed_objects_pkey` small-table
  fallback, but the high-cardinality probe still has to prove the trigram GIN
  path.
- `platform_indexed_objects`, `platform_project_resource_search_projection`, and
  `platform_global_search_documents` now keep tenant policies and explicit
  tenant predicates but do not force RLS. PostgreSQL will not push trigram
  `LIKE` into GIN behind the RLS security barrier, so FORCE RLS on those
  internal search projections degrades sparse text search into tenant btree
  scans plus filters.
- The latest destructive baseline now creates the core append ledgers
  (`platform_events`, `platform_transactions`), project-resource file history
  ledgers (`platform_project_resource_file_transactions`,
  `platform_project_resource_file_manifests`), and Data Connection history
  ledgers (`platform_data_connection_operations`,
  `platform_data_connection_sync_runs`,
  `platform_data_connection_sync_snapshots`), Agent history ledgers
  (`platform_agent_runs`, `platform_agent_harness_runs`,
  `platform_agent_job_terminal_history`,
  `platform_agent_runtime_dynamic_node_terminal_history`), and Logic history
  ledgers (`platform_logic_runs`, `platform_logic_eval_runs`) plus Workflow
  Lineage tombstone ledgers
  (`platform_workflow_lineage_relationship_tombstones`,
  `platform_workflow_lineage_removed_edge_tombstones`) as physical
  range-partitioned parents, with rolling monthly partitions around install time
  plus default partitions. Duplicate-submit detection lives in narrow ref tables
  for generic transactions, file-resource transaction IDs, Data Connection
  operation IDs, sync-run IDs, sync-snapshot IDs, Agent run IDs, Agent
  harness-run IDs, Logic run IDs, and Logic eval-run IDs. Agent terminal job
  history and terminal dynamic-node evidence are append-style terminal ledgers
  keyed by terminal time, while the current `platform_agent_jobs` and
  `platform_agent_runtime_dynamic_nodes` tables stay hot-current/active-queue
  projections.
- A live Data Connection partition/idempotency probe wrote duplicate
  operation/run/snapshot IDs with different requested timestamps and verified
  one ref plus one history row per family, landing in the June 2026 child
  partitions before rolling back.
- A live Agent history partition/idempotency probe wrote duplicate Agent run and
  harness-run IDs through `PostgresPlatformPersistenceService.writeBatch` with
  different requested generated timestamps and verified one ref plus one history
  row per family, landing in the June 2026 child partitions before cleaning up
  the probe rows.
- A live Logic history partition/idempotency probe wrote duplicate Logic run and
  eval-run IDs through `PostgresPlatformPersistenceService.writeBatch` with
  different requested started timestamps and verified one ref plus one history
  row per family, landing in `platform_logic_runs_p_202606` and
  `platform_logic_eval_runs_p_202606` before cleaning up the probe rows.
- A live Workflow Lineage tombstone probe wrote a deleted relationship and an
  inactive removed edge through the PostgreSQL Workflow Lineage helper in a
  rollback transaction. The current projection tables each received one row,
  and the tombstones landed in `platform_wlr_tombstones_p_202606` and
  `platform_wlre_tombstones_p_202606`.
- A live Agent terminal-history probe wrote a completed owner job through the
  compiled PostgreSQL Agent helper in a rollback transaction. The current job
  table received one current row, terminal job history landed in
  `platform_agent_job_term_p_202606`, active dynamic-node queue rows stayed at
  zero for that owner, and terminal dynamic-node evidence landed in
  `platform_agent_node_term_p_202606`.
- Lock pressure diagnostics now exist: `db:locks:status` reports read-only
  `pg_locks`, `pg_stat_activity`, advisory-lock, long-transaction,
  idle-in-transaction, timeout-setting, and write-batch lock-guard evidence for
  high-growth persistence tables.
- On the current configured local PostgreSQL database, `db:locks:status` and
  `db:locks:status:strict` report `ok`: 38 watched high-growth tables, zero
  watched relation locks, zero waiting locks, zero advisory locks, zero active
  transactions, zero long transactions, and zero idle-in-transaction sessions.
- Before the transaction/branch manifest-view query-plan expansion, the
  configured local PostgreSQL database's `db:maintenance:run`
  now reports one combined scheduled-maintenance summary with storage,
  materialization queue, lock pressure, hot query plans, retention, and
  partition maintenance all `ok` or `noop`: query plans are 34/34 `ok`, lock
  pressure has zero waiting locks/long transactions, and the materialization
  queue has zero jobs.
- A real configured-PostgreSQL smoke on 2026-06-19 ran
  `--assume-schema-current --profile mixed-object-file --batches 1 --batch-size 5`,
  wrote 26 operations across the mixed storage paths, then cleanup removed the
  generated project, file, object-index, event, and transaction rows back to
  zero.

This proves that the current control-plane store is no longer blocked on basic
readiness. It does not yet prove long-horizon production-scale object, file,
lineage, or connector workloads.

## Storage Principles

### 1. Split control plane from data plane

PostgreSQL remains the authoritative control-plane store for projects,
resources, jobs, agent state, ontology definitions, application metadata,
governed writes, audit, and projection checkpoints.

Large source rows, external system tables, heavy media, and generated analytical
datasets should not become generic PostgreSQL JSON blobs. They need data-plane
storage:

- source systems remain authoritative for connector-owned rows;
- file and media payloads move behind a blob/media store contract;
- indexed object read models are generated projections, not primary source
  truth;
- bulk exports use materialized datasets or export artifacts rather than API
  pagination over live object databases.

### 2. Treat transactions as the first-class version boundary

Dataset-like resources should use an explicit transaction log with committed
views. A transaction should define what changed, not force the platform to
rewrite and rescan every row.

Target patterns:

- append for normal incremental ingestion;
- snapshot for compaction, replacement, and long-running cleanup;
- update/delete only when unavoidable and visible in downstream invalidation;
- checkpointed projection consumers, not "scan everything every time".

### 3. Use specialized read models for objects

The Ontology should expose semantic objects, links, object sets, and actions.
The storage implementation behind those APIs should be specialized for query
shape:

- object metadata and ontology definitions in relational tables;
- object index rows optimized for object type, updated cursor, text search,
  link traversal, and project/resource scoping;
- object set membership tables for large sets, with cursor pagination;
- materialized/export views for "download all objects" workflows.

Avoid exposing low-level database flexibility as product API. Query power should
come through object-set APIs, search APIs, and governed materializations.

### 4. Actions own writes

Object writes should flow through governed action/proposal contracts, not direct
table mutation from UI or runtime helpers. This gives one place for:

- permission checks;
- validation;
- dry-run and preview;
- audit and replay;
- materialization and projection invalidation.

### 5. Avoid file-count and transaction-count traps

Foundry's public guidance calls out excessive file counts and transaction
counts as a source of active-view slowness. The equivalent risks here are:

- too many project resource files under one resource;
- too many small object-index snapshots;
- too many tiny append transactions without compaction;
- deep offset pagination over large tables;
- offset-only scans through generic record/value storage helpers;
- `count(*) over()` in hot object queries;
- large JSONB payloads used as a universal escape hatch.

The platform needs snapshot/compaction jobs and cursor-based APIs before data
volumes become large enough to make these problems expensive.

## Optimization Workstreams

### A. Project resource file store

Current risk:

- `replacePostgresProjectResourceFiles` base64-encodes every file into JSON
  batches before database-side decode.
- `listFiles` now uses cursor pagination and lower-bound totals. It must not
  run exact `count(*)` scans on `platform_project_resource_files`.
- Persistence summary reads now aggregate `platform_project_resource_file_summary`
  instead of scanning the active view. The remaining scale risk is per-resource
  summary refresh cost on very large resources, which should be revisited with
  delta-aware APPEND accounting if one resource grows to millions of files.

Target:

- Add a `PlatformBlobStore` abstraction with local filesystem and S3/MinIO
  implementations.
- Keep PostgreSQL as the metadata manifest and transaction/audit store.
- Store large content by blob reference, hash, size, MIME type, and lifecycle
  state.
- Keep cursor pagination and lower-bound totals on `listFiles`.
- Keep `streamFile` as the read contract, but allow it to stream from blob
  storage instead of `bytea`.

First implementation slice:

1. Add `limit` and `cursor` to project-resource file list APIs. Done.
2. Add a metadata-only list test proving no unbounded list. Done; the
   PostgreSQL path now uses `limit + 1` lower-bound pagination and exposes
   `totalMode: "lower_bound"` instead of exact counting.
3. Keep full file metadata out of persisted project-resource payloads. Done.
4. Add a blob-reference column/model while keeping current `bytea`
   compatibility. Done.
5. Add the first `PlatformBlobStore` implementation. Done for local
   content-addressed blob storage. Project file uploads now write the file bytes
   to `local://platform-blobs/...`, while PostgreSQL stores only the manifest,
   hash, size, and blob reference. `postgres-bytea` remains only as a narrow
   fallback path for explicitly bytea-backed records.

### B. Dataset transaction model

Current risk:

- Project resource files now have snapshot and append transaction-manifest
  writes. Compaction operations are available both as direct resource
  maintenance calls and as queued materialization jobs. Storage-pressure
  diagnostics remain read-only, scheduled maintenance can explicitly turn
  compaction candidates into deduplicated background materialization jobs, and
  transaction history reads now expose the same manifest layer for current
  project-resource file APIs.

Target:

- Introduce dataset/resource transactions with states: `open`, `committed`,
  `aborted`.
- Separate file manifests from committed active views.
- Support append and snapshot semantics explicitly.
- Add compaction/snapshot operations for resources with many file entries or
  transaction entries.

First implementation slice:

1. Add transaction tables for project resource file manifests. Done:
   `platform_project_resource_file_transactions` records transaction type,
   status, commit time, actor, file count, and payload; `platform_project_resource_file_manifests`
   stores metadata-only file references per transaction.
2. Preserve existing replace behavior as snapshot compatibility. Done:
   `project-resource-files.replace` writes a committed `SNAPSHOT` transaction,
   writes metadata-only manifest rows, and refreshes the active view.
3. Add append/snapshot manifest write APIs. Done: `POST /api/projects/:projectId/resources/:resourceId/files`
   appends uploaded files through `project-resource-files.append`, which writes
   a committed `APPEND` transaction and upserts only the appended active-view
   rows.
4. Add compaction/snapshot operations for resources with many file entries or
   transaction entries. Done: `POST /api/projects/:projectId/resources/:resourceId/files/compact`
   writes a `project-resource-files.compact` operation, which rebuilds the
   resource's manifest as one committed `SNAPSHOT` from the active view and
   removes older project-resource file transaction/manifest rows for that
   resource.
5. Add transaction-history reads and transaction-resolved views. Done:
   `GET /api/projects/:projectId/resources/:resourceId/file-transactions`
   lists committed file transactions with lower-bound keyset pagination, and
   `GET /api/projects/:projectId/resources/:resourceId/files?endTransactionId=...`
   resolves the manifest-backed file view at that transaction from the latest
   `SNAPSHOT`/`DELETE` reset point. This gives the current project file storage
   model a Foundry-style transaction history surface.
6. Add dataset-style branch pointers. Done:
   `platform_project_resource_file_branches` stores branch pointers separately
   from transaction manifests. Committed writes move `master`; `GET
   /api/projects/:projectId/resources/:resourceId/file-branches` keyset-pages
   branch pointers; `POST
   /api/projects/:projectId/resources/:resourceId/file-branches` creates a
   branch at a committed transaction; and `GET
   /api/projects/:projectId/resources/:resourceId/files?branchName=...` resolves
   the branch's file view through the same manifest/reset-point path as
   transaction reads. The branch layer is pointer-only and does not duplicate
   file metadata or blob content. Branch reads support explicit fallback chains
   through repeated `fallbackBranchName=...` parameters or a comma-separated
   `fallbackBranchNames=...` value; the SQL resolves the first branch with a
   committed transaction pointer by caller-provided order.
7. Add queue-backed compaction for large resources. Done:
   `POST /api/runtime/persistence/project-resources/compact` enqueues a
   `project_resource_compaction` materialization job, and the worker executes
   the existing project service compaction path under a lease, returning the
   compact transaction id and file count as materialization output. The
   scheduled maintenance runner can also enqueue candidates from
   `db:storage:status` when run with
   `--yes --enqueue-project-resource-compactions`; projection-table pressure is
   handled by the same scheduled maintenance queue path through
   `--yes --enqueue-projection-compactions`.

### C. Object index and object set scale

Current risk:

- Object index queries are capped and indexed. Hot object-index reads now avoid
  `count(*) over()` and return lower-bound totals from `limit + 1` keyset pages.
- Object text search uses a partial trigram GIN candidate index
  (`platform_indexed_objects_search_scope_gin_idx`) rather than mixing
  tenant/snapshot btree semantics into the text index, so search predicates can
  use trigram matching without stealing the ordinary object-type keyset plan. Search pages
  materialize matching object candidates before ordering by
  `(updated_at desc, object_id desc)`, so sparse text search uses the trigram
  path first and only sorts the filtered candidate set.
- ObjectSet ID pagination now rejects `objectIdsOffset` and uses cursor-only
  page continuation.
- Saved ObjectSet detail reads now page materialized membership rows with an
  ordinal cursor, `limit + 1`, and lower-bound totals instead of treating the
  saved row's object-id preview as the full collection.

Target:

- Prefer cursor pagination everywhere in object index and object set APIs.
- Make exact total counts optional or asynchronous for large result sets.
- Add materialized/export workflows for full object downloads.
- Add EXPLAIN plan tests or diagnostics for hot object queries.

First implementation slice:

1. Convert object query APIs to return `nextCursor`. In progress: ObjectSet ID
   pages already return cursor fields, and object-index persistence now uses
   `limit + 1` keyset probes for hot reads.
2. Make `total` optional or estimated for cursor queries. Done for indexed
   object search/ObjectSet ID paths: responses now expose lower-bound totals via
   `totalMode: "lower_bound"` / `objectIdsTotalMode: "lower_bound"` and avoid
   exact-count scans.
3. Remove remaining first-page offset compatibility from ObjectSet ID reads.
   Done: request parsing rejects `objectIdsOffset`; persistence options and SQL
   no longer carry an offset branch.
4. Add cursor-backed saved ObjectSet detail reads. Done: the saved detail route
   accepts `objectIdsLimit` / `objectIdsCursor`, PostgreSQL reads
   `platform_object_set_members` through `ordinal > cursor` plus `limit + 1`,
   responses surface `objectIdsTotalMode: "lower_bound"` and
   `nextObjectIdsCursor`, and focused tests reject offset regressions.
5. Add read-only explain diagnostics for object index, link traversal, and
   object-set membership. Done for the current hot paths:
   `db:query-plans:status` runs `EXPLAIN (FORMAT JSON)` for object-type
   keyset reads, object text search, source/target link traversal, materialized
   ObjectSet member reads, ObjectSet materialization search, project and
   project-resource list pages, project-resource search, project-file metadata
   pages, project-resource file transaction history, transaction-resolved and
   branch-resolved manifest views, project-resource file manifest blob-ref
   lookup, materialization job queue/lease/project/target reads, Data Connection histories, Agent
   run/harness/terminal histories, Logic histories, published Ontology
   definition lists, and Workflow Lineage runtime lists. Before the
   transaction/branch manifest-view expansion, a strict run on 2026-06-20
   reported all 34 checked plans on their expected indexes,
   including Global Search projection, Agent terminal history, materialization
   job lifecycle, and Workflow Lineage tombstone history lookups.

### C2. Generic record/value store

Current risk:

- Generic record/value storage is still used as a compatibility and
  control-plane substrate. Full scans through `listAllPersistenceRecords` used
  offset pagination, which becomes progressively slower on large
  `platform_records` areas.

Target:

- Keep business features on dedicated persistence extensions.
- Preserve generic record/value storage for compatibility, settings, and narrow
  control-plane data only.
- Make internal full scans cursor-first, ordered by `updatedAt desc, id desc`,
  with offset retained only for direct legacy callers.

First implementation slice:

1. Add encoded record/value cursors to generic persistence queries. Done.
2. Make PostgreSQL core-store list queries use keyset predicates when a cursor
   is present. Done.
3. Make `listAllPersistenceRecords` advance with `(updatedAt, recordId)`
   cursors so internal full scans no longer rely on deep offset paging. Done.
4. Add architecture checks covering the cursor continuation contract. Done.
5. Move ontology overlay loading off generic record scans. Done: overlay
   refresh uses ontology-definition projections first and dedicated Foundry
   Config published-draft persistence as the compatibility path.
6. Move Resource Management telemetry and control records off generic record
   scans. Done: PostgreSQL uses dedicated tables for AIP usage, cost usage,
   budgets, anomaly detectors, and resource queues, with a guard rejecting
   `platform_records` routing in the Resource Management Postgres domain.
7. Move Data Connection writeback proposal, sync schedule, and mirror data-plane
   records off generic record scans. Done: PostgreSQL uses dedicated Data
   Connection queue, source-mirror, mirrored row-event, and mirrored current-row
   tables. Storage/index/query-plan checks watch the new tables, architecture
   guards reject generic `platform_records` routing for those queues, and
   connector-backed non-dry-run syncs now project artifact rows into the same
   mirror contracts used by future worker-owned ingestion. Source mirror
   checkpoint drain now reuses that path for due/replay-required checkpoint
   work.
8. Move long-turn Memory ingest job and queue pointer records off generic record
   scans. Done: PostgreSQL uses dedicated Memory ingest tables, expected-status
   updates preserve claim conflict semantics, and storage/index/architecture
   gates watch the new path.
9. Move governed write proposal and execution outbox records off generic record
   scans. Done: PostgreSQL uses dedicated governed-write tables for proposal
   review state and execution retry/drain state, storage/index checks watch the
   new tables, and architecture guards reject generic `platform_records`
   routing for this action-governance path.
10. Move Agent runtime state packets off generic key-value storage. Done:
    PostgreSQL uses dedicated Agent tables for context compactions, scheduler
    fairness windows, and provider usage ledger state, storage/index checks
    watch the new tables, and architecture guards reject generic
    `platform_key_values` routing in the Agent Postgres domain.
11. Move subscription and checkout intent records off generic record storage.
    Done: PostgreSQL uses dedicated billing tables for current subscription
    state and checkout intent state, storage/index checks watch the new tables,
    and architecture guards reject generic `platform_records` routing in the
    subscription Postgres domain.

### D. Projection and materialization layer

Current risk:

- Projection checkpoints, health, and materialization job state now exist as
  storage-owned contracts, but large operational views still need rebuild
  workers and cleanup/compaction policies.

Target:

- Treat object index, lineage views, global search, and resource management
  summaries as projections.
- Store projection checkpoints and health separately from source truth.
- Provide materialization jobs for bulk export or download workflows.
- Add stale projection detection and rebuild commands.
- Feed storage-pressure diagnostics into scheduled materialization jobs rather
  than making operators run large compactions inline.

First implementation slice:

1. Define materialization records and job state. Done: `PlatformMaterializationPersistence`
   and `platform_materialization_jobs` provide tenant-scoped queued/running/
   terminal job state, priority ordering, project/target filters, bulk
   `jsonb_to_recordset` upserts, and `for update skip locked` lease claims.
2. Add projection health/readiness endpoint. Done:
   `GET /api/runtime/persistence/projections` reports checkpoint lag, stream
   watermarks, active/stale leases, and readiness diagnostics without exposing
   checkpoint payload state.
3. Add a materialization queue diagnostics endpoint. Done:
   `GET /api/runtime/persistence/materializations` exposes the current
   namespace job page and status summary for platform admins.
4. Add rebuild and compact commands for object index and lineage projections.
   Started: `POST /api/runtime/persistence/projections/rebuild` now accepts
   platform-admin object index and Workflow Lineage rebuild requests and writes
   them to the materialization queue as tenant-scoped jobs.
   `POST /api/runtime/persistence/materializations/worker/run` can claim the
   next queued job and execute registered handlers through the same
   skip-locked lease path. Object index rebuilds refresh the persisted object
   index snapshot. Workflow Lineage rebuilds now page through relationship and
   removed-edge overlay rows, merge them into the latest relationship snapshot,
   and write a rebuild audit event. Unsupported job kinds are still marked
   failed instead of being reported as successful. Object Index projection
   compaction is now separate from rebuild: the same compact route can queue
   `object_index_compaction`, and the worker prunes stale object index
   snapshots through bounded snapshot-id deletes while retaining the latest
   snapshot plus the configured recent history window. The inline cleanup that
   runs after object-index replacement uses the same retention-window ranking
   and `for update ... skip locked` selection instead of offset pagination.
   Workflow Lineage
   projection compaction is also separate from rebuild: compact requests queue
   `workflow_lineage_compaction`, and the worker deletes bounded
   relationship/removed-edge overlay rows only through the latest snapshot
   `updatedAt` cutoff while preserving tombstone and event history. Resource
   Summary now uses the same queue-backed projection path: rebuild requests
   queue `resource_summary_rebuild`, the worker writes a latest PostgreSQL
   summary snapshot for unrestricted admin reads, and compact requests queue
   `resource_summary_compaction` to prune stale summary snapshots in bounded
   batches. Global Search now uses the same storage-worker pattern: rebuild
   requests queue `global_search_rebuild`, the worker writes latest
   `platform_global_search_snapshots` and row-backed
   `platform_global_search_documents`, the generated document set is
   deterministically deduplicated by `kind:id` before persistence, document
   rows are inserted through bounded JSONB recordset batches, active Data
   Connection mirrored dataset current rows are scanned through keyset pages and
   included as `data_connection_mirrored_row` documents with source primary keys
   and project/resource scope, so one snapshot cannot self-conflict during bulk
   upsert, unrestricted admin search can read the latest physical projection,
   and compact requests queue
   `global_search_compaction` to delete stale search documents and snapshots in
   bounded snapshot-id batches. Project-resource file compaction uses the same
   worker path: `POST /api/runtime/persistence/project-resources/compact`
   creates a `project_resource_compaction` job for one concrete resource, and
   the materialization worker runs the project service compaction method instead
   of doing heavy history cleanup in the request thread. Scheduled maintenance
   can now enqueue project-resource and projection compaction jobs from storage
   diagnostics with tenant context and queued/running-job deduplication through
   `--enqueue-project-resource-compactions` and
   `--enqueue-projection-compactions`.
5. Add materialization queue pressure diagnostics. Done:
   `db:materializations:status` reports tenant-scoped backlog, expired leases,
   failed jobs, oldest queued age, per-kind pressure, and bounded queued/
   running/failed samples without claiming or mutating jobs.
6. Add projection health CLI diagnostics. Done:
   `db:projections:status` reports tenant-scoped checkpoint lag, stream heads,
   active leases, and stale projection leases through the same storage-owned
   health model as `GET /api/runtime/persistence/projections`, and it is now
   part of scheduled maintenance and the unified scale gate.
7. Feed lock-pressure diagnostics into the scheduled maintenance gate. Done:
   `db:maintenance:run` now includes the same read-only relation-lock,
   advisory-lock, long-transaction, and idle-in-transaction summary as
   `db:locks:status` unless `--skip-locks` is supplied.
8. Feed hot query-plan diagnostics into the scheduled maintenance gate. Done:
   `db:maintenance:run` now includes the same read-only expected-index and
   watched-sequential-scan summary as `db:query-plans:status` unless
   `--skip-query-plans` is supplied.

### E. Partitioning, retention, and operational readiness

Current risk:

- The schema has critical indexes, first strict query-plan and lock-pressure
  gates, retention diagnostics, a bounded retention enforcement entrypoint,
  archive/export workflow plus high-cardinality archive probe, a partition
  review plan, a concurrent benchmark execution path, a repeatable benchmark
  soak runner with a 1,001,000-operation / 10-worker local evidence run, a
  3-snapshot high-cardinality query-plan evidence series with rollback-scoped
  production-review proof, and a unified `db:scale:evidence` wrapper for long
  review windows. It also now has a
  production-data query-plan/index review entrypoint plus a rollback-scoped
  fixture probe for that review path, but still does not yet have a real
  multi-hour production soak dataset, a strict representative production-data
  review artifact, or longer wall-clock production-duration query-plan evidence
  at production cardinality. The core event
  and transaction ledgers, project-resource file transaction/manifest ledgers,
  Data Connection operation/sync history ledgers, Agent run/harness histories,
  Agent terminal job history, Agent terminal dynamic-node evidence, Logic
  run/eval-run ledgers, and Workflow Lineage tombstone ledgers are now physical
  partitioned parents in the latest destructive baseline.

Target:

- Partition high-growth ledgers by tenant and time where useful.
- Define retention for events, transactions, runs, audit, dynamic-node terminal
  evidence, and benchmark artifacts.
- Add per-table cardinality, bloat, index size, and slow-query diagnostics.
- Make large-batch lock behavior observable before calling the system
  production-grade.

First implementation slice:

1. Add `db:storage:status` that reports table counts, size, index size, and
   high-growth tables. Done: the command reads PostgreSQL size/statistics
   catalogs for watched high-growth persistence tables and reports
   project-resource file compaction candidates without mutating schema or data.
   The companion `db:capacity:status` now covers the production-growth side:
   table/index bytes, dead tuples, stale analyze counters, sequential-scan
   pressure, large unused indexes, and optional `pg_stat_statements` slow-query
   pressure. It is also wired into scheduled maintenance and the unified scale
   gate.
2. Add read-only EXPLAIN diagnostics for selected hot queries. Done for the
   first project/project-resource, project-file, Data Connection, Agent history, Logic history, Object Index/Object
   Links/ObjectSet, Ontology, Global Search, and Workflow Lineage slice:
   `db:query-plans:status` covers 72 read-only status checks, now including
   generic record/key-value/event summary reads, auth user/group/service-account
   directory reads, identity-source realm counts, membership-projection group
   counts, API-key/session count and list reads, bounded auth session pages,
   auth audit event pages, session user-batch resolution, Code file tree metadata and
   `search_text` search reads, project-resource file transaction history,
   transaction-resolved and branch-resolved manifest views,
   project-resource file manifest blob-ref lookup, and materialization job
   queue/lease/project/target reads. The companion
   `db:query-plans:probe` now adds rollback-scoped high-cardinality fixtures
   and `EXPLAIN ANALYZE BUFFERS` evidence for all 54 watched
   object/project/file, transaction/branch manifest-view, manifest blob-ref,
   materialization-job, Global Search
   projection, connector operation/sync/source mirror current-state/checkpoint/run-history reads, mirrored dataset current rows and row-event history, Agent, Logic, Ontology, and Workflow Lineage
   reads. After syncing the configured database to the current destructive
   baseline, the earlier read-only status check reported 54/54 `ok` and the
   rollback-scoped probe reported 37/37 `ok`; that live query-plan status
   snapshot predates the Auth audit-event recent-page check that expanded the
   definition-level status coverage to 55 checks; later definitions added
   source mirror current-state/run-history reads plus mirrored dataset
   current-row and row-event reads; source mirror checkpoint scheduling,
   expired-lease recovery, mirror schema snapshot history, and schema-review
   health queues now bring status coverage to 72 checks and probe coverage to
   54 watched reads. The
    branch-view check joins
   the branch primary key with the partition-child transaction and manifest
   indexes.
3. Add larger benchmark profiles. Done: the benchmark tool supports
   `control-plane-100k`, `control-plane-1m`, and `mixed-object-file`; dry-run
   generation is covered by tests and a small real mixed write/cleanup smoke has
   been run against the configured local PostgreSQL database.
4. Add read-only retention and partition-pressure diagnostics. Done:
   `db:retention:status` watches append-only ledgers, project-resource file
   history, Auth session and audit-event history, Data Connection histories,
   agent run/job history, logic run history, and Workflow Lineage tombstones. It
   reports stale retention windows, estimated row pressure, and partition
   recommendations without deleting data. Auth sessions are aged by `expires_at`
   so unexpired sessions are not treated as stale history.
5. Add benchmark write-impact diagnostics. Done: benchmark dry-runs and real
   benchmark batch details now report estimated row impact, payload bytes, and
   large-batch transaction-size findings. The 1m control-plane dry-run remains
   `ok` under the current thresholds because it is split into 250 batches of
   4,000 operations and 4,000 estimated rows each.
6. Add read-only lock-pressure diagnostics. Done: `db:locks:status` watches
   high-growth persistence tables for waiting relation locks, advisory locks,
   long transactions, idle-in-transaction sessions, and timeout-setting drift
   without canceling sessions or modifying schema.
7. Add bounded retention enforcement. Done: `db:retention:enforce` reuses the
   same watched retention families and exact stale-row counts, defaults to
   dry-run, deletes only with `--yes`, runs small `ctid` batches under
   transaction-local lock guards, and requires `--include-core-ledgers` before
   pruning root events/transactions ledgers.
8. Add concurrent benchmark execution. Done: `db:benchmark` accepts
   `--concurrency`, divides the total batch count across workers, reports a
   `concurrencyPlan`, wall-clock throughput, sequential batch-duration
   throughput, and per-worker batch detail.
9. Add physical partition review planning. Done: `db:partition:plan` combines
   retention thresholds with PostgreSQL partition metadata, reports parent
   tables that need destructive range-partitioned baseline rebuilds, and
   verifies monthly child range coverage for tables that are already
   partitioned parents. It generates monthly child partition DDL only for
   missing ranges, so a fully covered parent reports `ready` with zero child
   statements while an uncovered parent reports `needs_child_partitions`.
10. Add dry-run-first child partition maintenance. Done:
   `db:partition:maintain` reuses the partition review and retention family
   metadata, defaults to dry-run, requires `--yes` before modifying schema, and
   applies create-table, storage settings, RLS, force-RLS, and tenant-policy SQL
   only for missing monthly child partitions.
11. Add a scheduled PostgreSQL storage maintenance entrypoint. Done:
   `db:maintenance:run` reuses the storage, capacity, materialization queue,
   lock-pressure, hot query-plan, retention, and partition helpers, defaults to
   dry-run, supports `--yes --strict` for scheduled apply gates, reports missing
   child partition ranges as storage maintenance attention, and keeps
   core-ledger pruning plus parent-table rebuilds behind explicit review.
12. Add a repeatable benchmark soak runner. Done: `db:benchmark:soak` wraps
    benchmark generation, current-schema concurrent writes, lock diagnostics, and
    cleanup verification into one dry-run-first command. It repeats scoped
    cleanup plus `VACUUM (ANALYZE)` hygiene before final verification, and now supports hard
    `--min-total-operations` and `--min-worker-count` gates so scheduled soaks
    cannot accidentally pass as small smokes. A configured local PostgreSQL
    `--yes --strict --batches 100 --batch-size 200 --concurrency 10
    --min-total-operations 100000 --min-worker-count 10` run wrote 100,100
    mixed object/file operations, kept write impact and lock diagnostics green,
    and cleaned back to zero residual benchmark rows. A follow-up configured
    local PostgreSQL `--yes --strict --batches 1000 --batch-size 200
    --concurrency 10 --min-total-operations 1000000 --min-worker-count 10`
    run wrote 1,001,000 mixed object/file operations, reported 12,048.21
    wall-clock operations/second, kept write impact and lock diagnostics green,
    cleaned 200,000 rows per main benchmark family, and left zero residual
    benchmark rows. The runner now also supports repeated soak series through
    `--iterations` and `--interval-ms`, writes a start manifest, progress JSONL,
    `soak-series-latest.json`, and `soak-series-index.jsonl`, and can enforce
    aggregate operation floors with `--min-series-total-operations`.
    Interrupted series resume with the original output directory, original
    command options, and `--resume-started-at`, reusing only successful completed
    windows after validating the benchmark/lock/cleanup command plan. A
    configured local PostgreSQL short series
    with `--iterations 2 --batches 4 --batch-size 5 --concurrency 2` reported
    2/2 ok snapshots, 208 total operations, per-snapshot throughput between
    213.98 and 643.45 operations/second, zero cleanup residual rows, and green
    follow-up storage/capacity/lock strict checks.
13. Add retention archive high-cardinality validation. Done:
   `db:retention:archive:probe` writes stale rollback-scoped fixtures for
   every non-core watched retention family: Auth session/audit,
   project-resource file transaction and manifest history, connector operation
   and sync history, Agent run/harness/terminal history, Logic run/eval history,
   and Workflow Lineage tombstones. It exports them through the archive path,
   verifies the JSONL probe rows and manifest counts, rolls back, refreshes
   touched-table statistics, and checks zero residual rows across both
   namespace-scoped operational history and tenant-scoped Auth tables.
   A configured local PostgreSQL `--yes --strict --rows 5000 --limit 5000`
   probe exported all 30,000 inserted fixture rows across the six
   representative families, produced about 25.7 MB of JSONL archive data, and
   left zero residual probe rows after rollback; that live evidence predates
   the full non-core retention probe expansion to fifteen archive families.
   Future work is now longer wall-clock query-plan evidence collected through
   the evidence series path and multi-hour soak datasets rather than
   parent-table rebuild design, one-off child partition invocation, or current
   watched-read probe coverage for the watched families.
14. Add materialization queue status diagnostics. Done:
   `db:materializations:status` watches the storage-owned materialization queue
   for backlog, expired leases, failed jobs, and old queued work so compaction
   and rebuild jobs are observable after they leave request threads. The same
   read-only queue status is now included in `db:maintenance:run` by default,
   with `--skip-materializations` available only for separately scheduled queue
   health checks.
15. Add projection health status diagnostics. Done:
   `db:projections:status` watches storage-owned projection checkpoints and
   leases for lagging read models or stale workers, and the same read-only
   status is now included in `db:maintenance:run` and `db:scale:gate` by
   default.
16. Add conflict-key status diagnostics. Done: `db:conflict-keys:status`
   verifies the narrow transaction/idempotency ref tables, their unique
   conflict keys, supporting timestamp cursor indexes, required claim columns,
   and FORCE RLS. This closes the specific conflict-key review item without
   forcing global uniqueness constraints onto partitioned history ledgers.
17. Add a unified storage scale gate. Done: `db:scale:gate` keeps the large
   storage readiness path dry-run-first, then with `--yes --strict` composes
   database readiness, storage pressure, conflict-key contracts, materialization
   queue health, projection health, lock pressure, hot query plans,
   production-data index review, scheduled maintenance, recent completed scale-evidence status, high-cardinality query-plan probe with rollback-scoped production-review proof,
   retention archive/export probe, and the 100k mixed object/file benchmark soak
   into one command. It now cross-checks the maintenance child for zero parent
   partition rebuilds, zero missing child partition ranges, and complete child
   partition statement application. It also cross-checks the archive probe child
   for complete non-core retention family coverage, expected exported probe rows,
   zero residual rows, and no probe attention reasons. The gate summary now also
   surfaces maintenance partition counters, archive probe family/row/residual
   counters, the required completed scale-evidence profile/status, actual
   evidence contract status, and query-plan/benchmark ok/attention/critical
   window counters, so a scheduler can alert on storage hygiene and long-run
   window quality from the parent gate report alone. This turns the Palantir-style storage operating posture into
   a repeatable gate instead of a hand-run checklist, and it now exposes stale or
   absent `multi-hour` evidence as a strict scheduled failure instead of letting
   short current-state probes stand in for production-duration evidence. The
   configured local PostgreSQL run on 2026-06-20 passed all 12 child gates before
   the long-horizon evidence-status child was added, and immediate storage plus
   capacity strict checks stayed green with zero critical tables, zero capacity
   attention tables/indexes, zero unused large indexes, and zero
   project-resource file compaction candidates.
18. Add lightweight long-horizon scale evidence snapshots. Done:
   `db:scale:snapshot` records the current read-only/dry-run storage posture to
   timestamped JSON, `latest.json`, and `index.jsonl` artifacts without running
   the heavier rollback probes or benchmark soak. This gives scheduled
   operations a cheap trend source between full `db:scale:gate` runs. The
   snapshot now includes the same production-data index review as a read-only
   summary plus maintenance partition parent/child counters, so index usage,
   table-statistics drift, parent partition rebuilds, missing child partition
   ranges, and child-partition statement execution are trendable between full
   gates.
19. Add retention lifecycle policy validation. Done: `db:retention:policy`
   turns the existing retention status, archive plan, and enforcement plan into
   an explicit archive-before-delete policy. It keeps core event/transaction
   ledgers in `manual_core_ledger_review`, treats non-ledger history as
   `archive_manifest_required`, supports scoped family review, and stays
   read-only so it can run before archive/export or pruning windows. The
   configured PostgreSQL `--strict` run on 2026-06-20 reported `status: ok`
   across the then-current 15 watched retention families; the definition-level
   family set now includes Auth session and audit-event history alongside the
   existing connector, Agent, Logic, project-file, and Workflow Lineage
   histories.
20. Add long-horizon query-plan evidence snapshots. Done:
   `db:query-plans:evidence` records read-only query-plan status to
   timestamped JSON, `latest.json`, and `index.jsonl`, compares the current
   checked-query and attention-query counts with the previous latest artifact,
   and can include rollback-scoped high-cardinality probe evidence only with
   explicit `--include-probe --yes`. Probe evidence now includes
   rollback-scoped production-review proof by default, uses `--probe-rows` as
   the fixture production-size threshold, and records production-review
   coverage counters in the evidence artifact; `--skip-production-review-probe`
   is reserved for isolated probe diagnostics. A configured PostgreSQL strict run on
   2026-06-20 checked 37/37 read-only status plans and 37/37 rollback-scoped
   high-cardinality probe plans with zero attention findings and zero residual
   probe rows. The command now supports `--iterations` and `--interval-ms` so a
   scheduled production-duration run writes both individual snapshots and a
   series-level manifest, progress JSONL, report, and index. Interrupted series
   can resume with the same output directory, same command options, and
   `--resume-started-at`; resume validates the saved status/probe command plan,
   appends `series_resumed` and `snapshot_reused`, reuses only successful
   completed windows, and runs missing or failed windows. A configured local
   PostgreSQL short series with
   `--iterations 3 --include-probe --yes --strict` reported 3/3 ok snapshots,
   37/37 status plans and 37/37 probe plans per snapshot, zero attention
   queries, and zero residual probe rows. Future probe-enabled series artifacts
   also carry production-review fixture proof counters, providing the artifact
   stream needed to collect production-duration plan evidence over time.
21. Add static read-filter coverage for the hot query-plan inventory. Done:
   `db:query-plans:coverage` validates the required read-filter families in
   `hotQueryPlanChecks` without connecting to PostgreSQL. It is now part of
   `db:persistence:check`, so deeper read-filter inventory drift fails before
   live `EXPLAIN` status/probe evidence is collected.
22. Add a unified production-duration scale evidence wrapper. Done:
   `db:scale:evidence` composes pre/post `db:scale:snapshot`,
   `db:query-plans:evidence` series with rollback-scoped production-review
   proof, cleanup-after `db:query-plans:production-seed` proof,
   `db:retention:archive:probe` archive/export proof, and `db:benchmark:soak`
   series under one dry-run-first command. With
   `--yes`, it writes a unified report,
   `latest.json`, and `index.jsonl` under `artifacts/db-scale-evidence`, while
   child query-plan, archive probe, and soak tools still own their detailed
   artifacts and cleanup proofs. The query-plan child explicitly carries
   `--require-production-sized-queries 1` by default so the fixture proof
   requirement is visible in the child command plan, and the top-level report
   stores the resulting fixture proof counters under
   `queryPlanProbeProductionReview*` and the cleanup-after seed proof counters
   under `queryPlanProductionSeed*`. The archive probe child records
   `archiveProbe*` counters for family coverage, expected rows per family,
   exported rows, residual rows, and family-set coverage. `db:scale:evidence:status` rejects
   required completed artifacts below
   `--require-completed-min-query-plan-probe-production-review-sized-queries`,
   rejects artifacts below
   `--require-completed-min-query-plan-production-seed-rows`,
   rejects production-seed artifacts above
   `--require-completed-max-query-plan-production-seed-cleanup-residual-rows`,
   rejects archive proof below
   `--require-completed-min-archive-probe-families` or
   `--require-completed-min-archive-probe-rows`, rejects archive residual rows
   above `--require-completed-max-archive-probe-residual-rows`,
   rejects completed benchmark artifacts above
   `--require-completed-max-benchmark-cleanup-residual-rows`, and
   rejects artifacts whose actual completed window, operation, or worker-count
   counters are below the selected profile. `db:scale:gate` passes the selected
   profile's fixture proof, production-seed proof, actual evidence, and
   zero-cleanup residual requirements by default.
   It now has `smoke`, `review`, and `multi-hour` profiles,
   exposed through `--profile`, `db:scale:evidence:smoke`, and
   `db:scale:evidence:multi-hour`, so scheduled runs can pick the intended
   duration without rewriting the full command. Dry-run child command plans
   omit write-confirming `--yes` flags, so copied child commands stay safe by
   default. Executing runs now write a start manifest and progress JSONL before
   child checks run, so interrupted long windows still show the last started
   and completed child check. `--mark-interrupted --started-at <startedAt>`
   appends a `run_interrupted` progress row after an operator stops a long run,
   so status immediately reports the parent run and unfinished nested child
   series as interrupted instead of waiting for the stale deadline.
   `--resume-started-at` resumes the same manifest
   and command options, appends `run_resumed` and `command_reused` progress rows,
   reuses only successful completed child evidence, and reruns missing or failed
   child checks. `db:scale:evidence:status` reads the same artifact
   directory without touching PostgreSQL and summarizes latest, completed,
   running, and interrupted evidence runs. It also surfaces nested query-plan
   evidence and benchmark soak series progress, including started/completed/
   reused window counts and the last snapshot iteration, when child artifacts
   exist. Open runs stay `running` until their
   estimated scheduled delay plus stale grace is exceeded; stricter monitors can
   use `--stale-after-ms`, and `--strict` fails scheduled monitors on missing,
   interrupted, or malformed evidence. Status can also require a recent completed
   run with `--require-completed-within-ms` and can scope that requirement to a
   profile with `--require-completed-profile`, so a smoke proof cannot satisfy a
   stale or absent `multi-hour` requirement. The status summary now lifts
   required completed evidence freshness, run status, profile-contract status,
   and actual-evidence contract status into top-level fields so schedulers and
   control-plane views do not need to parse nested findings to classify the
   long-horizon storage posture. `GET /api/runtime/persistence/summary` now
   includes a read-only `scaleEvidence` section derived from the latest
   scale-evidence artifact, giving platform-admin storage views the same
   freshness/profile/status signal next to PostgreSQL usage, projection, and
   materialization health. Required-profile status also
   validates the completed artifact's `runManifest` against the profile's
   minimum query-plan windows, intervals, high-cardinality probe rows,
   archive/export proof, benchmark windows, aggregate operation thresholds, and
   zero attention/critical child-window requirements, so overridden short runs
   or unhealthy long runs are reported below contract instead of passing by
   profile name. The unified report also includes a `runManifest`
   with the selected profile, estimated scheduled delay, child command ids,
   child artifact roots, evidence window settings, and a redacted database
   target, so long runs remain auditable without exposing credentials. The
   no-database test is included in `db:persistence:check`.
   A configured PostgreSQL one-snapshot smoke on 2026-06-20 proved the wrapper
   end to end with the then-current 4/4 child evidence commands ok, 37/37
   query-plan status and probe reads, 52 benchmark operations, and zero cleanup
   residual rows; that historical artifact predates the archive/export child
   now included in the wrapper.

## Priority Order

1. Keep file metadata pagination, blob-store boundaries, object/ObjectSet
   cursor reads, and generic record/value scans guarded against regressions.
2. Dataset transaction model for file-backed resources.
3. Projection/materialization health, rebuild, and compaction operations.
4. Retention, partitioning, archive/export, and large-benchmark automation.
5. Long-horizon production-like query-plan and soak evidence.

This order removes known unbounded paths first, then moves large payloads out of
PostgreSQL, then hardens read models and operational visibility.

## Non-goals

- Do not add Redis as authoritative storage.
- Do not move source-system rows into PostgreSQL as the new source of truth.
- Do not expose generic SQL-like object database APIs as the product contract.
- Do not optimize by bypassing Actions/governed writes for user-visible object
  edits.

Redis or another cache can be added later behind versioned, tenant-scoped
contracts when measurements show a real hot-read or coordination bottleneck.
It should remain derived acceleration, not primary platform truth.
