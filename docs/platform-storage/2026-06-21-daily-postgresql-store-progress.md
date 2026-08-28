# Platform PostgreSQL Store Progress

Last updated: 2026-06-21

Current status note: this document is still the persistence design/progress
record. During the 2026-06-19 review, `npm run check` passed, including
TypeScript, frontend TypeScript, responsive contract, architecture, i18n, and
strict business-capability validation. See `../architecture/2026-06-19-daily-health-report.md`
before treating the repository as a release freeze, because the worktree still
contains broad active changes outside this persistence note.

This note records the current state of the platform PostgreSQL store work. It is a progress record, not a completion claim.

## Current PostgreSQL Store Issues

The active issues are architectural and operational, not just missing files:

- `platform_persistence_postgres.ts` has been reduced, PostgreSQL core implementation files now live under `core/persistence/postgres/`, domain helpers live under `core/persistence/postgres/domains/`, and PostgreSQL tests live under `core/persistence/postgres/tests/`.
- Backend PostgreSQL schema is intentionally organized as manifest-ordered destructive base-schema modules under `apps/api/schema/baseline/`. Older local databases should be recreated rather than ledger-patched; historical schema compatibility is not a target for the current performance-first development phase.
- The baseline modules are split by durable platform ownership rather than by
  incremental schema history: reset/ledger, core runtime, Foundry Config, Agent
  runtime, project resource files, Data Connection mirrors, AI/memory/code/apps,
  object index, Logic runtime, ontology/asset graph, Workflow Lineage,
  auth/subscriptions, storage parameters, seed data, and RLS. The
  `platform_schema_baseline` status table records which base modules were applied;
  review-only repair output is operational SQL, not a schema history.
- Throughput has been measured on local benchmark paths, but large production-like workloads still need clean-schema benchmark runs after any base-schema rewrite.
- Large replace/upsert operations preserve set-based SQL today and now have query-plan, write-impact, and lock-pressure diagnostics, but they still need concurrent write-contention and long-horizon soak evidence before this should be called production-grade at large scale.
- PostgreSQL is being treated as the platform control-plane store; external connector sources still need to remain authoritative for source-system rows.

Current directory decision:

- The directory reorganization is complete for the current slice: PostgreSQL core files live in `apps/api/src/core/persistence/postgres/`, domain SQL helpers live in `apps/api/src/core/persistence/postgres/domains/`, and PostgreSQL tests live in `apps/api/src/core/persistence/postgres/tests/`.
- `apps/api/src/core/persistence/postgres/README.md` is the local contributor guide for this layout and the verification commands.
- Keep this directory work limited to path/import/script/check/doc updates; do not mix it with SQL body changes, batching behavior changes, baseline execution changes, or benchmark semantic changes.
- `tools/architecture_checks/persistence_checks.mjs` now guards this layout so new `platform_persistence_postgres*` files do not drift back into `core/persistence`, domain helpers do not drift back into the core PostgreSQL directory, and PostgreSQL tests do not drift back into implementation directories.
- A later finer-grained split inside `postgres/domains/` may be useful, but should wait until helper ownership and benchmark work is reviewed.

## Goal

The platform store is moving from mixed filesystem and in-memory persistence toward a PostgreSQL-backed control-plane store. The target shape is:

- `PostgresPlatformPersistenceService` owns connection lifecycle, schema baseline application, transactions, advisory locks, generic records, events, transactions, projection leases, and write-batch orchestration.
- Advisory locks now use bounded `pg_try_advisory_lock` acquisition instead of unbounded session waits. The platform default is 10 seconds, callers can provide a smaller budget, timeout errors are structured and retryable, failed unlocks retire the affected pool client, and `/api/runtime/persistence/summary` exposes process-local active/waiting/acquired/timed-out/failed counts plus average/max wait latency. The Control Panel persistence page renders these counters. A real Docker PostgreSQL contention smoke covers acquisition, timeout, metrics, and release.
- Same-process contenders for one advisory-lock key now enter a FIFO admission queue before touching PostgreSQL. The queue admits at most 64 waiters and fails excess work closed with a structured retryable overload error. Cross-instance contenders use short `pg_try_advisory_lock` attempts and release unsuccessful candidate clients before polling again. Distinct-key work also passes through a process-level FIFO connection-slot admission gate: the eight-client pool exposes six lock slots and reserves two connections for ordinary queries and transactions. Slot waiting shares the caller's original lock deadline, and bounded pool connection acquisition cannot outlive that deadline. Persistence summary and the Control Panel expose rejected work, queue capacity, lock-slot active/waiting/capacity/reserved counters, and connection-pool total/idle/waiting/max counters. Real PostgreSQL smoke coverage uses two independent persistence instances for cross-instance contention and saturates all six distinct-key lock slots while proving a seventh lock waits, ordinary health queries still succeed, and pool waiters remain zero.
- PostgreSQL bootstrap capacity is deployment-configurable through `FOUNDRY_DATABASE_POOL_MAX` (default 8, range 2-64), `FOUNDRY_DATABASE_LOCK_RESERVED_CONNECTIONS` (default 2, range 1 through pool max minus one), and `FOUNDRY_DATABASE_CONNECTION_TIMEOUT_MS` (default 5000, range 100-60000). These values are parsed before the pool is created, invalid values fail startup, and changes require an API restart; they are intentionally not stored behind the same database whose pool they configure. Persistence summary and the Control Panel expose the effective acquisition timeout and whether values came from defaults, environment, or a mixed configuration.
- Persistence summary reads no longer issue concurrent queries through one `pg` client. All tenant-scoped summary views are read sequentially in the same configured tenant session, removing the `pg@9` concurrent-client-query incompatibility while preserving the tenant boundary.
- Domain-specific PostgreSQL reads and writes live in dedicated helper modules such as `platform_persistence_postgres_logic_drafts.ts`, `platform_persistence_postgres_objects.ts`, and `platform_persistence_postgres_workflow_lineage.ts`.
- Bulk paths must stay bulk: high-volume writes should use `jsonb_to_recordset`, set-based SQL, bounded chunking, and transaction-local guard statements instead of row-by-row mutation loops.
- PostgreSQL is control-plane persistence. External source systems and source plugins remain authoritative for source rows.

## Redis Decision

Redis is not a current platform-store dependency. The PostgreSQL store still has unresolved operational work around large replace/upsert paths, lock scope, transaction size, and explain-plan review. Adding Redis before those issues are measured would add cache invalidation, tenant scoping, and dual-write failure modes without proving that PostgreSQL is the bottleneck.

The current decision is to keep PostgreSQL as the source of truth for platform control-plane state and treat Redis as a future optional performance layer only. Redis should be reconsidered when measured evidence shows one of these needs:

- repeated hot metadata reads overwhelm PostgreSQL even after index and query-plan work;
- multi-instance runtime paths need shared short-lived state such as rate limits, sessions, claim tokens, or pub/sub invalidation;
- projection or work-queue coordination outgrows the existing PostgreSQL lease and batch-claim model;
- low-latency derived caches can be invalidated by version/revision keys rather than best-effort TTL alone.

If Redis is introduced later, it should not become authoritative storage for platform control-plane records. Keys must include tenant, namespace/project where applicable, and a version or revision component so cached values can be invalidated deterministically.

## Materialization Job Store

Projection-driven rebuilds and export workflows now reach persistence through
the dedicated `PlatformMaterializationPersistence` extension. The current
PostgreSQL implementation stores current job state in
`platform_materialization_jobs`, a tenant-scoped base-schema table keyed by
`organization_id`, `space_id`, `namespace`, and `job_id`.

This table is for active and recent materialization coordination, not an
unbounded history ledger. It records the materialization identity, job kind,
target kind, project/object/projection scope columns, trigger, priority,
timestamps, worker lease fields, input snapshot/checkpoint hints, optional
output references, progress, diagnostics, and the original payload. Queue reads
use status/priority/queued-time indexes. Worker claims run inside a guarded
transaction and use `for update skip locked` so multiple workers can compete
without blocking the queue. Bulk writes use `jsonb_to_recordset`, and contiguous
`materialization-job.upsert` operations are routed through the same write-batch
dispatcher as other high-volume persistence domains.

`GET /api/runtime/persistence/materializations` exposes a platform-admin
diagnostic page over this queue with namespace, status, kind, target, project,
materialization id, and bounded limit filters. This complements
`GET /api/runtime/persistence/projections`: projection health says whether read
models are caught up, while materialization jobs show the rebuild/export work
that has been queued or claimed.

`POST /api/runtime/persistence/projections/rebuild` is the first rebuild command
surface on top of that queue. It accepts platform-admin requests for the
`object-index` and `workflow-lineage` projections, validates the request body,
derives the tenant from the verified session, and writes a queued
`object_index_rebuild` or `workflow_lineage_rebuild` materialization job. It
does not execute the rebuild inline. `POST
/api/runtime/persistence/materializations/worker/run` runs one materialization
worker pass: it claims a queued or expired-running job through the
`for update skip locked` lease path, invokes the registered job handler, and
persists a terminal `succeeded` or `failed` job record. Object index rebuilds
refresh the persisted object index snapshot. Workflow Lineage rebuilds now use
keyset-paged scans over relationship and removed-edge overlay rows, merge those
rows into the latest relationship snapshot, and append a rebuild audit event.
Unsupported kinds are explicitly marked failed instead of being reported as
successful. `POST /api/runtime/persistence/projections/compact` is the matching
compaction surface for Object Index, Workflow Lineage, and Resource Summary.
Object Index compact
requests queue `object_index_compaction` instead of deleting inline; the worker
retains the latest object index snapshot plus the configured recent history
window, then deletes stale providers, indexed objects, links, and snapshot rows
by bounded snapshot-id batches. Workflow Lineage compact requests queue
`workflow_lineage_compaction`; the worker requires an existing relationship
snapshot, then deletes bounded current overlay rows with `updated_at` through
that snapshot cutoff while preserving tombstone and event history, and appends a
compaction audit event. Resource Summary rebuild requests queue
`resource_summary_rebuild`; the worker writes a PostgreSQL latest-summary
snapshot that unrestricted admin summary reads can serve without scanning every
project/resource. Resource Summary compact requests queue
`resource_summary_compaction` and delete stale summary snapshots through bounded
snapshot-id batches. Global-search rebuild requests now queue
`global_search_rebuild`; the worker builds the same global candidate set used by
online search, stores latest `platform_global_search_snapshots`, and writes
row-backed `platform_global_search_documents` with separate original
`document_text` and indexed `search_text`. Snapshot documents are
deterministically deduplicated by `kind:id` before persistence, preferring the
higher-score and more complete candidate, so bulk upserts cannot self-conflict
when multiple source registries expose the same application/entity. Global-search
compact requests queue `global_search_compaction` and delete stale search
documents plus snapshots through bounded snapshot-id batches.

`POST /api/runtime/persistence/project-resources/compact` is the storage-worker
entrypoint for large file-resource cleanup. It creates a
`project_resource_compaction` materialization job for one concrete
project/resource target. The materialization worker claims that job through the
same skip-locked lease path and calls the project service compaction contract,
so large project-resource file history pruning can run as queued background
maintenance instead of only as an inline resource API call.

## Agent Context Compaction Store

Agent Studio context compaction now reaches persistence through the dedicated `PlatformAgentPersistence` extension (`saveAgentContextCompaction` / `loadAgentContextCompaction`) instead of letting the runtime helper call generic key-value APIs directly. PostgreSQL stores each packet in `platform_agent_context_compactions` keyed by tenant, namespace, and job id, while preserving the external `context-compaction:<jobId>` store pointer for runtime references. This keeps the runtime loop and compaction helper on an agent-owned contract and gives compaction packets their own table, updated-time index, RLS policy, and storage diagnostics.

## Agent Scheduler Fairness Store

The Agent job scheduler recent-project fairness window now reaches persistence through the dedicated `PlatformAgentPersistence` extension (`loadAgentJobSchedulerFairnessState` / `saveAgentJobSchedulerFairnessState`) instead of letting the scheduler helper call generic key-value APIs directly. PostgreSQL stores this small state packet in `platform_agent_scheduler_fairness` keyed by tenant, namespace, and scheduler key, and keeps the existing session advisory lock around each load/save operation. This preserves cross-process protection while moving the state out of generic `platform_key_values`; Redis can still be added later as an optional hot store behind the same agent-owned contract.

## Agent Provider Usage Store

The Agent provider usage ledger now reaches persistence through the dedicated `PlatformAgentPersistence` extension (`loadAgentProviderUsageState` / `withAgentProviderUsageState`) instead of letting the ledger call generic key-value APIs directly. The important contract is `withAgentProviderUsageState`: it loads the current request/token/concurrency/cost/alert-dedupe windows, lets the ledger mutate the normalized state, then writes the state back while the persistence implementation owns the lock. PostgreSQL stores the authoritative state in `platform_agent_provider_usage_state` keyed by tenant, namespace, and usage key, and keeps the existing session advisory lock per provider-usage key. A later Redis hot-counter implementation should attach behind the same mutation contract and remain a derived acceleration layer unless the platform explicitly promotes provider usage to its own authoritative table.

## Governed Write Proposal Store

Governed write proposals and execution outbox records now reach persistence through the dedicated `PlatformWriteProposalPersistence` extension instead of letting `write_proposal_service.ts` call generic record APIs directly. PostgreSQL stores proposal review state in `platform_governed_write_proposals` and execution retry/drain state in `platform_governed_write_execution_outbox`; audit events still append to `platform_events` under the `governed-write` area. This matters for Agent Studio because `agent.apply_action` produces governed proposals; the agent runtime should depend on an action-domain persistence contract, not generic platform records, when carrying ontology-validated write targets across approval, dry-run, execution, retry, and audit paths.

## Subscription Store

Platform subscription state now reaches persistence through the dedicated `PlatformSubscriptionPersistence` extension backed by `PostgresPlatformSubscriptionPersistence`. PostgreSQL stores current user subscription state in `platform_subscriptions` and checkout intent state in `platform_subscription_checkout_intents` instead of routing billing records through generic `platform_records`. The auth subscription service keeps the same current-subscription, manual activation, checkout-intent, and Stripe webhook contract, but the storage layer now owns indexed user/status/reference fields, tenant isolation, and storage diagnostics directly.

## Agent Runtime Dynamic Node Queue

The Agent Studio runtime now exposes dynamic runtime nodes through `PlatformAgentRuntimeDynamicNodeQueueItem`. The current design keeps `platform_agent_jobs` as the current job/queue state table, mirrors completed/failed/canceled jobs into `platform_agent_job_terminal_history`, keeps `platform_agent_runtime_dynamic_nodes` as an active-only queue table for `queued` / `running` rows, and preserves completed/failed/canceled dynamic-node evidence in `platform_agent_runtime_dynamic_node_terminal_history`. This matches the broader storage split: hot current-state projections stay narrow, while retention-heavy terminal history is range-partitioned by `terminal_at`.

`apps/api/schema/baseline/` now contains both the active runtime dynamic-node queue table and the partitioned terminal dynamic-node history table directly as part of the base PostgreSQL schema. PostgreSQL agent-job writes rebuild that job's active dynamic-node rows in the same transaction and write terminal dynamic-node evidence to terminal history when the owning job is terminal. The scoped queue read path treats active rows as schedulable queue entries and only uses bounded owner-job payload projection as a development fallback for databases that have not been rebuilt from the current base. That same read contract is exposed through `GET /api/agents/runtime-dynamic-node-queue` for project-scoped diagnostics and through `GET /api/runtime/agents/jobs/dynamic-node-queue` for platform-admin backlog inspection, so operators can inspect projected dynamic-node work without waiting for a scheduler drain. Queue responses include a lightweight page `summary` over returned active items plus a `backlogSummary` when the persistence layer can provide aggregate diagnostics; PostgreSQL computes that aggregate from active rows in `platform_agent_runtime_dynamic_nodes` instead of raising the page limit. Active metrics remain limited to queued/running work: expired running leases, executable, claimed, standalone-eligible, model-turn, tool-batch, tool-call, payload-missing item counts, oldest/newest queued timestamps, running lease range, and priority range. When backed by PostgreSQL, the response can also include `terminalEvidence`, a bounded list of concrete completed/failed/canceled dynamic-node rows read from `platform_agent_runtime_dynamic_node_terminal_history` with owner job, node id, kind, priority, update time, storage, and terminal authority metadata. The response `health` field is still derived from active work: expired running leases are `critical`, payload-missing work is `warning`, and non-expired running work is `info`. The response-level `lifecycleAuthority` is deliberately explicit: active queue rows are current-state projections, terminal authority remains `owning_agent_run_job`, and `independentLifecycle` is `false`. Worker-owned next-node claim and explicit job dynamic-node claim both use projection rows for indexed candidate selection and row locking before applying the existing owner-job progress lease helper. The owner-payload fallback is only for jobs without projection rows; if projection rows exist but are already locked or running, the claim path does not bypass them. Completion and final claim authority still use the owning `platform_agent_jobs.payload` contract until full row-backed lifecycle authority can be wired and verified. The active queue table shape is:

- tenant columns: `organization_id`, `space_id`, `namespace`
- stable identity: `queue_item_id`, matching the current API identity
- ownership: `owner_job_id`, `agent_id`, `project_id`, `resource_id`, `resource_type`
- node contract: `node_id`, `kind`, `reason`, `work_item jsonb`, `standalone_execution jsonb`
- scheduling: `status`, `priority`, `queued_at`, `available_at`
- lease state: `worker_id`, `lease_token`, `lease_until`, `claimed_at`
- audit: `created_at`, `updated_at`, `payload jsonb`

Terminal dynamic-node evidence uses the same tenant, ownership, node, priority, `queued_at`, `updated_at`, `work_item`, `standalone_execution`, and payload columns, but stores `terminal_at` instead of active lease columns and is range-partitioned by `terminal_at`. `lifecycleAuthority.terminalRows` reports only whether diagnostic terminal row storage is available (`terminal_evidence_row_storage`) or absent (`not_available`). It does not change terminal authority: completed, failed, and canceled dynamic nodes still close through the owning `agent_run` job payload until a later destructive baseline proves a fully independent dynamic-node lifecycle.

The current implementation keeps `platform_agent_jobs` as the source of truth and treats the independent table as a rebuildable projection. Required indexes:

- primary key `(organization_id, space_id, namespace, queue_item_id)`
- project diagnostics `(organization_id, space_id, namespace, project_id, resource_id, resource_type, status, priority desc, queued_at asc, queue_item_id asc)`
- claim path `(organization_id, space_id, namespace, status, priority desc, available_at asc, queued_at asc, queue_item_id asc)`
- owner cleanup `(organization_id, space_id, namespace, owner_job_id, status)`
- terminal evidence project diagnostics on `platform_agent_runtime_dynamic_node_terminal_history` via `platform_agent_node_term_project_idx`:
  `(organization_id, space_id, namespace, project_id, resource_id, resource_type, terminal_at desc, queued_at desc, owner_job_id asc, node_id asc)`
- terminal evidence owner cleanup/diagnostics on `platform_agent_runtime_dynamic_node_terminal_history` via `platform_agent_node_term_owner_idx`:
  `(organization_id, space_id, namespace, owner_job_id, terminal_at desc, queue_item_id asc)`
- optional GIN on `payload jsonb_path_ops` only if later diagnostics need payload predicates

The claim path now uses PostgreSQL row locking (`for update skip locked`) for projection-row candidate selection and must preserve tenant/project filters. Projection-row claims stay gated by the owning `agent_run` job's current worker and live lease. A dynamic node whose row is still `running` becomes claimable again only when its node lease has expired; it stays visible as claimed/running in diagnostics so health can report `expired_running_leases`, but worker claim can recover it instead of leaving it stranded behind a stale queue row. Whole-job claim ordering also treats expired running dynamic nodes as dynamic-subplan-affinity work when `preferRuntimeDynamicSubplans` is enabled, so a replacement worker can reclaim an expired owning job and then refresh the dynamic-node lease before executing. The payload-level ordering predicate deliberately checks generated ISO UTC lease strings by shape and lexical order instead of casting arbitrary JSON strings to `timestamptz`, so malformed historical payload data cannot crash the scheduler claim query. Row-backed claims should only become fully authoritative when the owning job progress and queue-row lifecycle transition are committed as one contract or when a later design explicitly supports cross-worker dynamic-node handoff. Until that handoff is implemented, the row lifecycle should remain `owning_agent_run_job` in API responses and the worker should continue to persist authoritative progress/claim evidence on the owner job.

## Current Completed Scope

The current implementation has moved most domain-specific writes out of `apps/api/src/core/persistence/postgres/platform_persistence_postgres.ts` and into dedicated PostgreSQL helper modules under `apps/api/src/core/persistence/postgres/domains/`.

Dedicated helper coverage currently includes:

- AIP Control settings.
- Code metadata: builds, proposals, repositories, branches, files, commits.
- Connector agent registry rows.
- Data Connection operations, sync runs, sync snapshots, source mirror state,
  source mirror checkpoints, and source mirror runs.
- Foundry Config drafts, published drafts, workspace pointer, audit, and overlay approvals.
- Logic drafts, runs, eval runs, and eval comparisons.
- Agent drafts, runs, sessions, and tool results.
- Platform events and transactions.
- Generic platform records and key-values.
- Projection checkpoints, leases, batch claims, and batch completion.
- Materialization jobs for rebuild/export coordination.
- Memory entries, proposals, settings, and skills.
- Model Studio models and training jobs.
- Model resource registry.
- Object sets, saved object sets, object set policies, object index, object links, object providers, indexed objects, and object index snapshots.
- Project and project-resource rows.
- Project resource file blobs, active-view rows, and transaction manifests.
- Ontology definition projections.
- Scenario runs.
- SQL Studio workspace state.
- Application Workbench apps.
- Marketplace installations, Control Panel approvals, Workshop drafts, and Workshop published apps.
- Workflow Lineage settings, relationship snapshots, relationship states, and removed-edge states.

Recent checkpoint:

- Workflow Lineage writes were moved into `apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_workflow_lineage.ts`.
- The main PostgreSQL persistence service now calls `upsertPostgresWorkflowLineageRelationship`, `upsertPostgresWorkflowLineageRelationships`, `upsertPostgresWorkflowLineageRemovedEdge`, `upsertPostgresWorkflowLineageRemovedEdges`, `upsertPostgresWorkflowLineageSettings`, and `upsertPostgresWorkflowLineageSnapshot`.
- `platform_workflow_lineage_relationships`, `platform_workflow_lineage_removed_edges`, `platform_workflow_lineage_settings`, and `platform_workflow_lineage_snapshots` SQL is kept in the workflow-lineage helper.
- Deleted relationship and inactive removed-edge history now writes into
  dedicated Workflow Lineage tombstone ledgers
  (`platform_workflow_lineage_relationship_tombstones` and
  `platform_workflow_lineage_removed_edge_tombstones`) instead of relying on the
  current-state projection tables as retention history. The current projection
  tables stay optimized for runtime reads, while tombstone tables carry
  retention windows and range partitions on `tombstoned_at`.
- `tools/architecture_checks/persistence_checks.mjs` now guards against those Workflow Lineage table writes moving back into `platform_persistence_postgres.ts`.
- Ontology definition projection writes were moved into `apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_ontology.ts`.
- `platform_ontology_definitions` replace and clear SQL is kept in the ontology helper, including the bulk `jsonb_to_recordset` replace path.
- `tools/architecture_checks/persistence_checks.mjs` now guards against ontology definition projection table writes moving back into `platform_persistence_postgres.ts`.
- Platform event and transaction append writes were moved into `apps/api/src/core/persistence/postgres/platform_persistence_postgres_append.ts`.
- `platform_events` append SQL and `platform_transactions` read/append SQL is kept in the append helper, including contiguous write-batch aggregation, `jsonb_to_recordset`, conflict lookup, `join lateral`, and transaction content validation.
- `tools/architecture_checks/persistence_checks.mjs` now guards against event and transaction SQL moving back into `platform_persistence_postgres.ts`.
- Generic record and key-value writes were moved into `apps/api/src/core/persistence/postgres/platform_persistence_postgres_core_store.ts`.
- `platform_records` reads, list filters, guarded updates, ordinary upserts, `platform_key_values` reads/upserts, and `PlatformPersistenceConflictError` handling are kept in the core-store helper.
- `tools/architecture_checks/persistence_checks.mjs` now guards against generic record/key-value SQL moving back into `platform_persistence_postgres.ts`.
- Projection checkpoint, lease, batch-claim, and batch-completion logic was moved into `apps/api/src/core/persistence/postgres/platform_persistence_postgres_projection.ts`.
- Projection helper ownership includes `platform_projection_checkpoints`, `platform_projection_leases`, transaction-batch CTE reads, transaction guard statements, and rollback/commit behavior for claim/complete flows.
- Projection health now has a storage-owned readiness contract exposed through
  `PlatformPersistenceService.projectionHealth()` and
  `GET /api/runtime/persistence/projections`. PostgreSQL computes each known
  projection's checkpoint lag, latest stream transaction sequence, active or
  stale lease state, and non-payload diagnostics from projection metadata,
  using per-projection latest-transaction lookups instead of a full transaction
  ledger aggregate.
- `tools/architecture_checks/persistence_checks.mjs` now guards against projection write SQL moving back into `platform_persistence_postgres.ts`.
- Materialization job writes and reads now live in
  `apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_materializations.ts`.
  The baseline table, RLS contract, single-operation dispatch, contiguous bulk
  dispatch, memory implementation, platform-admin diagnostics route, and
  projection rebuild enqueue/worker routes are covered by
  focused tests.
- The main service now calls domain helper functions directly for write operations instead of routing through same-file thin `*WithClient` wrappers.
- Foundry Config write helpers now default their transaction appender to `appendPostgresTransaction`, so Foundry Config audit transactions stay transaction-scoped without same-file service adapters.
- Contiguous write-batch bulk dispatch now lives in `apps/api/src/core/persistence/postgres/platform_persistence_postgres_write_batch_dispatch.ts`.
- Single-operation write dispatch now lives in `apps/api/src/core/persistence/postgres/platform_persistence_postgres_write_operation_dispatch.ts`.
- Domain persistence wiring now lives in `apps/api/src/core/persistence/postgres/platform_persistence_postgres_domains.ts`.
- `platform_persistence_postgres.ts` keeps transaction open/commit/rollback, transaction-local guard statements, and calls into bulk and single-operation dispatch helpers.
- Optional real-database write-batch benchmarking is available through `apps/api/src/core/persistence/postgres/platform_persistence_postgres_benchmark.ts`.

## Performance Work Already Considered

The store refactor is not only a file split. Several performance-sensitive paths are intentionally preserved:

- `writeBatch` keeps contiguous operation batching before falling back to single-operation dispatch.
- Contiguous batch detection and bulk helper routing are isolated in `platform_persistence_postgres_write_batch_dispatch.ts`, keeping the high-volume path explicit without making the main service carry every domain branch.
- Single-operation routing is isolated in `platform_persistence_postgres_write_operation_dispatch.ts`, so fallback writes share the same helper ownership model as bulk writes.
- Bulk helpers use `jsonb_to_recordset` for set-based writes instead of per-row SQL.
- Most domain upsert helpers chunk bulk operations at `5000` rows.
- Materialization job upserts use the same set-based `jsonb_to_recordset`
  pattern, while worker claims use bounded leases and `for update skip locked`
  instead of polling or broad queue scans.
- Materialization worker terminal updates are guarded by the claimed worker id
  and lease token, so a worker that loses its lease reports `lost_lease` instead
  of overwriting a reclaimed job.
- Projection rebuild commands enqueue materialization jobs instead of running
  rebuild work in request scope, keeping expensive projection repair behind the
  same queue, tenant, priority, and lease model as other materialized work.
- Application project-resource binding uses
  `PlatformProjectService.getResource(projectId, resourceId, access)` for
  exact resource validation across Logic, Agent Studio, Workshop, Pipeline,
  Data Connection, and shared route project access. Saving or syncing a bound
  app resource no longer scans a bounded project resource list just to find one
  resource id.
- Code repository project-resource sync follows the same storage shape: known
  resource ids use exact `getResource`, while repo-id recovery uses the
  project-resource projection search constrained by project and code resource
  type. The normal create/update path therefore avoids opening the 500-row
  project resource page to rediscover one repository binding.
- Code repository tree reads are metadata-only and bounded. The provider reads
  `CODE_TREE_FILE_METADATA_LIMIT + 1` rows from the Code file projection,
  returns only the bounded page, and marks the tree root as `truncated` when
  more rows exist instead of asking for 100,000 file metadata rows in one
  request.
- Foundry Code checks, builds, and lineage are metadata-first. The high-level
  repository analysis path lists only active `.py` and `.json` metadata
  candidates with a bounded `limit + 1` page before reading candidate content,
  while change summaries build their file list from active metadata instead of
  enumerating every file payload.
- Data Connection scoped connector registry materialization reads saved source
  resources with project-resource projection search constrained by project,
  active status, and the Data Connection source resource type. Project-scoped
  registry assembly therefore stays on the projected resource read path instead
  of scanning a bounded project resource page before applying registry scope.
- Resource Management summary requests reuse the latest summary snapshot when
  available. Restricted callers get an access-filtered view of that projection
  with derived inventory sections recomputed in memory, instead of triggering
  per-request project/resource storage scans.
- When a summary rebuild or fallback is required, Resource Management now reads
  current and archived resources through batched project-resource projection
  search with `limitPerProject: 500`. PostgreSQL ranks rows per project with a
  window function, preserving the previous per-project cap while removing the
  fixed active/archived `listResources` loop from the projection-capable path.
- Resource Management telemetry and control records are no longer stored through
  generic `platform_records` on PostgreSQL. AIP usage, cost usage, budgets,
  anomaly detectors, and resource queues have dedicated tenant-scoped tables,
  indexed for recent reads and watched by `db:storage:status`.
- Data Connection governed writeback proposal, sync schedule, source mirror
  state, source mirror run records, source mirror checkpoint state, and mirrored dataset rows are no longer
  stored through generic `platform_records` on PostgreSQL. Dedicated
  tenant-scoped tables preserve project/resource filters, status queues, retry
  ordering, due-time schedule reads, mirror lag reads, partitioned mirror-run
  replay/audit reads, worker checkpoint due-page and expired-lease recovery,
  partitioned source-row event replay, and compact current-row reads without
  scanning generic JSON records. Mirrored current-row
  and row-event list APIs now also accept mirror/source/source primary-key,
  target dataset/object, active-row, run, and operation filters; PostgreSQL
  keeps matching hot indexes and query-plan checks for source-key lookup,
  target dataset/object active pages, and run/operation event replay.
- Long-turn Memory ingest job state and queue pointers are no longer stored
  through generic `platform_records` on PostgreSQL. The dedicated Memory ingest
  tables preserve expected-status conflict updates for claims/replay and expose
  indexed status, project/resource, and updated-time reads for workers and
  metrics.
- Governed write proposals and execution outbox attempts are no longer stored
  through generic `platform_records` on PostgreSQL. Dedicated governed-write
  tables preserve proposal review state, execution retry/drain state,
  project/resource filters, status reads, and retry-time ordering while audit
  events stay in the append-only event ledger.
- Agent runtime state packets are no longer stored through generic
  `platform_key_values` on PostgreSQL. Dedicated Agent tables now hold context
  compactions, scheduler fairness windows, and provider usage ledger state with
  tenant-scoped keys, updated-time indexes, and storage diagnostics.
- Subscription and checkout intent state are no longer stored through generic
  `platform_records` on PostgreSQL. Dedicated billing tables now hold current
  subscription state and checkout intent state with tenant-scoped keys,
  status/user/reference indexes, and storage diagnostics.
- Scoped project search reuses the latest Global Search projection when the
  caller supplies `projectId`, keeping project-bound search and Agent awareness
  current-project previews on `platform_global_search_documents`. Restricted
  account-wide search now resolves visible active project ids once and sends
  them as a projection filter, so the read path stays on the Global Search
  projection while preserving global documents and avoiding per-project resource
  scans.
- When Global Search has to build or rebuild project-resource candidates, the
  fallback path now uses batched `searchResources({ projectIds, limitPerProject:
  200 })` projection reads instead of opening each project resource list. The
  old per-project `listResources` loop remains only as a compatibility fallback
  for runtimes without project-resource projection search.
- Global Search rebuilds and no-snapshot system-search fallback also read active
  Data Connection mirrored dataset current rows through the dedicated
  `DataConnectionMirrorDatasetPersistence` contract. Rebuilds scan those rows
  with `(updatedAt, rowId)` keyset pages instead of a fixed row cap. Those rows
  become `data_connection_mirrored_row` documents carrying project/resource
  scope, source primary keys, mirrored payload text, and lineage back to the
  mirror source, so mirrored data is searchable through the governed projection
  path instead of a direct connector read.
- Object Index rebuilds now consume the same active Data Connection mirrored
  current rows through the core object source. Mirrored rows become
  `PlatformObjectRecord` records with target object type ids when present,
  source primary keys as stable object ids, project/resource-scoped dataset
  data-source ids for visibility filtering, and mirror/source lineage. The
  existing object-index snapshot writer then persists those records through its
  set-based object/provider/link tables instead of reading connectors directly.
  The same mirror projection publishes the base `DataConnectionMirroredRow`
  ontology datasource, object type, and review query pattern, giving mirrored
  rows a governed generic ontology surface. Non-dry-run connector sync mirror
  projection also writes minimal source-specific ontology definition projections
  for artifact-backed object types into the published ontology projection store,
  so Foundry Config overlays and mirror-published schemas share one read path.
- Account-scoped Agent project-resource inventory resolves visible project ids
  once and then uses a batched `PlatformProjectService.searchResources({ projectIds })`
  projection read. `searchResources` filters requested ids to the caller's
  visible project set before PostgreSQL applies `project_id = any(...)`, so the
  tool no longer opens each project's resource list in the normal path.
- Agent awareness account context uses that same batched project-resource
  projection read for resource summaries and file-preview candidate selection.
  Per-project `listResources` remains only as an unavailable-projection
  fallback, not the normal context-building path.
- Agent Pipeline discovery uses the same project-resource projection search for
  `data-pipeline` resource lookup across visible project ids, then calls graph
  and workspace services for the bounded resources returned. This removes
  another normal-path N-project resource-list scan.
- The materialization worker core terminally records handler success/failure
  back into `platform_materialization_jobs`. Object index rebuild execution is
  handler-backed and refreshes the persisted snapshot; unsupported rebuild kinds
  fail loudly rather than being treated as no-op successes.
- Project resource files chunk manifest and active-view writes at `1000` files. Blob-reference rows keep byte content out of PostgreSQL, while the legacy `postgres-bytea` fallback still uses database-side `decode(rows.content_base64, 'base64')`.
- Project resource file APPEND writes use committed transaction rows plus metadata-only manifest rows and active-view upsert, avoiding a full active-view delete/rewrite for incremental ingestion.
- Project resource file compaction writes a fresh metadata-only SNAPSHOT manifest from the active view, then prunes older transaction and manifest history for that resource without rewriting active-view rows.
- Project resource file reads now expose the dataset-style history layer instead of only the active view. `GET /api/projects/:projectId/resources/:resourceId/file-transactions` lists committed file transactions with `(committed_at desc, transaction_id desc)` keyset pagination, and `GET /api/projects/:projectId/resources/:resourceId/files?endTransactionId=...` resolves the file view at a transaction by reading manifests from the latest SNAPSHOT/DELETE reset point through the requested transaction. `platform_project_resource_file_branches` stores pointer-only branch heads; committed writes advance `master`, `GET /api/projects/:projectId/resources/:resourceId/file-branches` keyset-pages branch pointers, `POST /api/projects/:projectId/resources/:resourceId/file-branches` creates a branch at a committed transaction or copies a parent branch pointer, and `GET /api/projects/:projectId/resources/:resourceId/files?branchName=...` resolves the branch view through manifests without copying file rows. Branch reads can follow an explicit fallback chain from repeated `fallbackBranchName=...` parameters or comma-separated `fallbackBranchNames=...`, returning the first branch with a committed pointer by caller-provided order. These paths keep `limit + 1` lower-bound totals and avoid exact `count(*)` scans.
- Project resource file compaction can also be queued as `project_resource_compaction`; the materialization worker executes the same project-service compaction path and records the compact transaction id as job output.
- Object index replacement and object-set member replacement use dedicated set-based paths instead of generic record writes. Object-index replacement also prunes stale snapshots through a ranked retention window with `for update ... skip locked`, so automatic cleanup does not rely on offset pagination while concurrent replacement/compaction work is active.
- Benchmark profiles cover the default control-plane workload, 100k and 1m control-plane operation generation, and a mixed object/file workload that exercises project-resource file APPEND manifests plus object-index replacement in the same write-batch stream. Dry-run output now includes `writeImpact`, which estimates per-batch operation count, database row impact, payload bytes, and large-batch transaction-size findings before any PostgreSQL write.
- Object index read paths use `limit + 1` keyset pagination and lower-bound totals instead of `count(*) over()` exact-count scans on hot queries. Text-search pages materialize matching candidates before ordering, so the trigram candidate GIN path is used before the page-sort step. ObjectSet ID pagination now rejects offset pagination and only accepts cursor continuation. Saved ObjectSet detail reads now page `platform_object_set_members` with an ordinal cursor, `limit + 1`, and lower-bound totals, so large saved sets are not limited to the saved row's object-id preview.
- Generic record/value full scans now advance with encoded `(updatedAt, recordId)` cursors through `listAllPersistenceRecords`; PostgreSQL core-store list queries use keyset predicates when a cursor is present, leaving offset only as a direct legacy compatibility path.
- Ontology overlay refresh no longer uses generic `platform_records` scans. It reads published ontology definitions from the ontology projection first and falls back to dedicated Foundry Config published drafts in `platform_foundry_config_published_drafts`.
- Resource Management AIP usage, cost usage, budget, anomaly detector, and queue reads/writes now stay on dedicated `platform_resource_management_*` tables while retaining append-only Resource Management audit events.
- Event and transaction append paths remain transaction-scoped and batched.
- Projection readiness reads are metadata-only: checkpoint payload state stays
  private, and the latest stream watermark is read through indexed lateral
  lookups on `platform_transactions` rather than a broad ledger group-by.
- `writeBatchTransactionGuardStatements` keeps transaction-local lock and idle-timeout guard statements before persistence mutations.

Validated gates at the current checkpoint:

- `node tools/quality/check_architecture_boundaries.mjs`
- `npm run architecture:check:test`
- `npm run db:persistence:check` for no-database persistence guard coverage
- `npm run db:persistence:test`
- `npm run db:benchmark:dry-run`
- `npm run db:benchmark:current-schema` when PostgreSQL is configured and the current schema is known to be usable despite schema-baseline-checksum drift
- `npm run db:benchmark:cleanup:dry-run` when PostgreSQL is configured
- `npm run db:benchmark:soak`
- `npm run db:benchmark:soak:series`
- `npm run db:benchmark:soak:test`
- `npm run db:benchmark:help`
- `npm run db:index:status`
- `npm run db:index:repair-plan`
- `npm run db:index:status:help`
- `npm run db:index:status:test`
- `npm run db:readiness:status`
- `npm run db:readiness:repair-plan`
- `npm run db:readiness:status:help`
- `npm run db:storage:status`
- `npm run db:storage:status:strict`
- `npm run db:storage:status:test`
- `npm run db:capacity:status`
- `npm run db:capacity:status:strict`
- `npm run db:capacity:status:test`
- `npm run db:conflict-keys:status`
- `npm run db:conflict-keys:status:strict`
- `npm run db:conflict-keys:status:test`
- `npm run db:retention:status`
- `npm run db:retention:status:strict`
- `npm run db:retention:status:test`
- `npm run db:retention:policy`
- `npm run db:retention:policy:strict`
- `npm run db:retention:policy:test`
- `npm run db:retention:archive`
- `npm run db:retention:archive:test`
- `npm run db:retention:enforce`
- `npm run db:retention:enforce:test`
- `npm run db:partition:plan`
- `npm run db:partition:plan:test`
- `npm run db:partition:maintain`
- `npm run db:partition:maintain:test`
- `npm run db:maintenance:run`
- `npm run db:maintenance:run:test`
- `npm run db:materializations:status`
- `npm run db:materializations:status:strict`
- `npm run db:materializations:status:test`
- `npm run db:projections:status`
- `npm run db:projections:status:strict`
- `npm run db:projections:status:test`
- `npm run db:locks:status`
- `npm run db:locks:status:strict`
- `npm run db:locks:status:test`
- `npm run db:query-plans:status`
- `npm run db:query-plans:status:strict`
- `npm run db:query-plans:status:test`
- `npm run db:query-plans:coverage`
- `npm run db:query-plans:production-review`
- `npm run db:query-plans:production-review:strict`
- `npm run db:query-plans:evidence`
- `npm run db:query-plans:evidence:series`
- `npm run db:query-plans:evidence:test`
- `npm run db:scale:gate`
- `npm run db:scale:gate:test`
- `npm run db:scale:snapshot`
- `npm run db:scale:snapshot:test`
- `npm run db:scale:evidence`
- `npm run db:scale:evidence:smoke`
- `npm run db:scale:evidence:multi-hour`
- `npm run db:scale:evidence:status`
- `npm run db:scale:evidence:test`
- `npm run db:readiness:status:test`
- `npm run db:schema:status`
- `npm run db:schema:repair-plan`
- `npm run db:schema:status:help`
- `npm run db:schema:status:test`
- `npm --prefix apps/api run typecheck`
- `npm --prefix apps/api run build`
- `npm run node:build`

`npm run db:persistence:check` expands to the no-database checks: schema-status comparison tests, critical-index coverage comparison tests, readiness summary tests, storage-status tests, capacity-status tests, conflict-key status tests, retention-status tests, retention-policy tests, retention-archive tests, retention-archive probe tests, retention-enforcement tests, partition planning tests, partition maintenance tests, scheduled maintenance runner tests, materialization queue-status tests, projection health-status tests, lock-status tests, query-plan read-filter coverage, query-plan tests, query-plan evidence artifact tests, benchmark-soak runner tests, scale-gate runner tests, scale-snapshot artifact tests, scale-evidence orchestration tests, all PostgreSQL persistence tests under `postgres/tests/*.test.ts`, benchmark operation-generation dry-run, architecture helper negative tests, and architecture boundary checks.

## Known Remaining Work

This work is not complete.

### Main Service Boundary

`platform_persistence_postgres.ts` is now a comparatively thin service shell. It owns:

- connection and readiness lifecycle;
- schema baseline runner wiring;
- generic record/value operation delegation;
- event and transaction operation delegation;
- projection operation delegation;
- `writeBatch` transaction boundaries and dispatch-helper calls.

Domain persistence construction lives in `platform_persistence_postgres_domains.ts`, while bulk and single-operation write routing live in dedicated dispatch helpers.

### Remaining Structure Work

No generic PostgreSQL table SQL should remain in `platform_persistence_postgres.ts`.

Resolved structure step:

- PostgreSQL core files now live under `apps/api/src/core/persistence/postgres/`.
- PostgreSQL domain helpers live under `apps/api/src/core/persistence/postgres/domains/`.
- PostgreSQL tests live under `apps/api/src/core/persistence/postgres/tests/`.
- The remaining structure question is whether `domains/` should later grow smaller subfolders.

The answer should be based on reviewability and ownership stability, not just line count.

### Real PostgreSQL Load Testing

Current validation proves query shape, type safety, benchmark operation generation, architecture boundaries, local PostgreSQL write-path throughput, and the active/history split for the watched high-growth families. After the base-schema squash, old configured databases should be dropped/recreated instead of repaired through historical schema ledger edits. The 2026-06-19 default benchmark path repeatedly wrote 12,000 operations at roughly 18k+ operations/second after recreating the local schema from the single baseline. The previous live baseline checksum `17770ab1447a440780973b5153974b1c44e65ee01e44b0a3741a27a1eefad6eb` was superseded when `platform_materialization_jobs` was added to the base schema; the current schema-file checksum is `eee1ab588663dc2e29032cd3fb8f4691125ff9d62274bef51e8277998868f02c`. Recreate the configured database from the current single baseline before relying on live readiness or benchmark claims.

Benchmark command:

```powershell
npm run db:benchmark -- --batches 3 --batch-size 1000
npm run db:benchmark:current-schema
npm run db:benchmark -- --profile control-plane-100k
npm run db:benchmark -- --profile control-plane-1m --dry-run
npm run db:benchmark -- --profile mixed-object-file --batches 3 --batch-size 100
npm run db:benchmark -- --assume-schema-current --profile mixed-object-file --batches 6 --batch-size 10 --concurrency 3
```

The command resolves the repository root, loads `.env`, then requires `FOUNDRY_DATABASE_URL` or `DATABASE_URL`. It writes isolated benchmark rows under the `postgres-benchmark` namespace by default and reports wall-clock `operationsPerSecond`, per-batch `operationsPerSecond`, estimated row impact, payload bytes, and impact status. Use `npm run db:benchmark:dry-run` to validate operation generation, write-impact estimates, the `concurrencyPlan`, and the resolved `appRoot` without PostgreSQL.

The default benchmark path uses `PostgresPlatformPersistenceService`, so it validates schema readiness before writing. `npm run db:benchmark:current-schema` runs the same benchmark size with `--assume-schema-current`; this is a benchmark-only escape hatch for local throughput testing against an already-created schema when the schema baseline status table is known to be stale. It does not update `platform_schema_baseline` and it should not be used as a service startup mode. `--profile control-plane-100k` generates 100,000 control-plane operations, `--profile control-plane-1m` generates 1,000,000 control-plane operations, and `--profile mixed-object-file` adds project-resource file APPEND manifests plus object-index snapshot replacement to the workload. `--concurrency` fans out the configured total batch count across workers instead of multiplying the workload, so `--batches 6 --concurrency 3` remains six total write batches.

Use `npm run db:benchmark:help` to list benchmark options.

Schema baseline status command:

```powershell
npm run db:schema:status
npm run db:schema:repair-plan
npm run db:schema:status:help
```

`npm run db:schema:status` is a read-only diagnostic. It compares local schema file checksums with `platform_schema_baseline`, reports summary counts plus missing rows, extra database rows, failed statuses, and checksum drift, then exits non-zero when drift is present.

`npm run db:schema:rebuild` is the explicit destructive base-schema path for local or disposable databases. It runs the same baseline modules from the beginning with `--rebuild`, so the reset module drops platform-owned tables and rebuilds them from the current manifest. Runtime startup does not use this mode.

`npm run db:schema:repair-plan` is also read-only. It runs the same comparison and adds review-only steps for missing status rows, extra status rows, failed statuses, and checksum drift. For checksum drift it prints a status-correction SQL artifact, but the preferred path in this performance-first phase is still a clean database created from the current base schema; the SQL artifact is intentionally labeled for manual review only and should be used only after the live schema has been compared with the current schema file.

Offline schema status test:

```powershell
npm run db:schema:status:test
```

The test command covers the comparison behavior without connecting to PostgreSQL, so it is safe for local and CI checks even when no database is configured.
It also covers repository-root resolution from both the root directory and `apps/api`.

Critical index status command:

```powershell
npm run db:index:status
npm run db:index:repair-plan
npm run db:index:status:help
```

`npm run db:index:status` is a read-only diagnostic. It checks the current PostgreSQL schema for critical indexes used by high-volume persistence paths: generic records/events/transactions, projection leases, materialization jobs, project resources/files, Global Search projections, Data Connection histories, Agent run/harness histories, Object Index traversal/search, ontology definition reads, and Workflow Lineage runtime reads. It also compares present critical index definitions with the canonical SQL and reads PostgreSQL `indisvalid`/`indisready` flags so definition drift or failed concurrent-index artifacts are visible instead of being hidden by matching names. It does not modify schema, does not repair checksum drift, and exits non-zero when a critical index is missing, drifted, invalid, or not ready.

`npm run db:index:repair-plan` is also read-only. It runs the same check and includes `CREATE INDEX CONCURRENTLY` statements for missing critical indexes, concurrent create/drop/rename steps for drifted critical index definitions, and drop/recreate steps for invalid or not-ready critical indexes so the database repair can be reviewed before any schema change is applied. The plan marks these statements with `transactionMode: "no_transaction_block"` because PostgreSQL concurrent index operations require autocommit rather than an explicit transaction block.

Offline critical index test:

```powershell
npm run db:index:status:test
```

The test command covers the critical-index comparison behavior without connecting to PostgreSQL.

Readiness status command:

```powershell
npm run db:readiness:status
npm run db:readiness:repair-plan
npm run db:readiness:status:help
```

`npm run db:readiness:status` is a read-only aggregate diagnostic. It runs the schema status and critical-index status checks, parses their JSON output, and reports one `ready` or `not_ready` summary for the configured PostgreSQL database. It does not repair schema baseline drift, create indexes, or modify schema.

`npm run db:readiness:repair-plan` is also read-only. It runs the schema-baseline and critical-index repair-plan diagnostics, then aggregates the child repair plans into one review artifact with per-check plan-item counts and executable SQL statement counts. It does not execute SQL.

Offline readiness status test:

```powershell
npm run db:readiness:status:test
```

The test command covers readiness summary behavior without connecting to PostgreSQL.

Retention status command:

```powershell
npm run db:retention:status
npm run db:retention:status:strict
npm run db:retention:status -- --exact
```

`npm run db:retention:status` is read-only. It watches high-growth history families such as events, transactions, project-resource file transaction/manifests, Data Connection operation/sync histories, agent runs/jobs/dynamic-node terminal evidence, logic run histories, and Workflow Lineage tombstones. By default it uses `pg_stat_user_tables` row estimates plus bounded stale-row existence probes; `--exact` opts into stale-row counts. It reports stale retention windows, row-pressure thresholds, and partition recommendations without deleting or compacting data.

Retention lifecycle policy command:

```powershell
npm run db:retention:policy
npm run db:retention:policy -- --strict
npm run db:retention:policy -- --exact
npm run db:retention:policy -- --family logic-runs,agent-terminal-jobs
npm run db:retention:policy -- --include-core-ledgers
```

`npm run db:retention:policy` is the long-horizon archive/export policy review. It is read-only and composes `db:retention:status`, `db:retention:archive`, and `db:retention:enforce` planning logic instead of duplicating SQL. Every watched family is marked archive-before-delete. Core event and transaction ledgers are explicitly `manual_core_ledger_review`: `--include-core-ledgers` can show archive commands for review, but the policy still does not produce an automatic enforcement command for those replay roots. Non-ledger history families are `archive_manifest_required`, meaning they can become deletion candidates only after a retained archive manifest exists. Use `--exact` before approving a real archive window when exact stale-row counts are required.

Retention enforcement command:

```powershell
npm run db:retention:enforce
npm run db:retention:enforce -- --yes
npm run db:retention:enforce -- --yes --include-core-ledgers
npm run db:retention:enforce -- --family agent-terminal-jobs --batch-size 5000 --max-batches 4
```

`npm run db:retention:enforce` is dry-run by default. It reuses the same retention families, cutoffs, predicates, and exact stale-row counts as `db:retention:status`, then prints a bounded deletion plan. With `--yes`, it deletes stale rows in small `ctid` batches and wraps each batch in its own transaction with transaction-local `lock_timeout` and `idle_in_transaction_session_timeout` guards. Core append ledgers (`events-ledger` and `transaction-ledger`) are deliberately skipped unless `--include-core-ledgers` is present, so ordinary cleanup can prune terminal job/run/evidence histories without accidentally removing replay roots.

Partition review plan command:

```powershell
npm run db:partition:plan
npm run db:partition:plan -- --all
npm run db:partition:plan -- --family events-ledger --months-back 2 --months-ahead 12
npm run db:partition:plan -- --strict
npm run db:partition:maintain
npm run db:partition:maintain -- --yes
npm run db:partition:maintain -- --family events-ledger --months-ahead 12
npm run db:maintenance:run
npm run db:maintenance:run -- --yes --strict
npm run db:maintenance:run -- --family agent-terminal-jobs --months-ahead 12
npm run db:capacity:status
npm run db:capacity:status -- --strict
npm run db:materializations:status
npm run db:materializations:status -- --strict
npm run db:projections:status
npm run db:projections:status -- --strict
```

`npm run db:partition:plan` is read-only. It combines `db:retention:status` row estimates and partition thresholds with PostgreSQL catalog metadata from `pg_partitioned_table`, `pg_get_partkeydef`, and `pg_inherits`. By default it plans only families whose row estimate reaches the configured partition threshold; `--all` prints the current partition-readiness state for every watched retention family. A table that is already a partitioned parent receives review-only monthly `CREATE TABLE ... PARTITION OF ... FOR VALUES FROM ... TO ...` statements. A table that is still an ordinary parent is marked `requires_parent_rebuild`, because PostgreSQL partitioned-table unique constraints must include the partition key and the parent must be rebuilt in the next destructive baseline rather than patched in place casually.

`npm run db:partition:maintain` is the operational child-partition maintenance path. It defaults to dry-run, looks across every already-partitioned watched family, and emits the full child maintenance SQL for the requested month window. With `--yes`, it executes the reviewed SQL in one guarded transaction with transaction-local `lock_timeout` and `idle_in_transaction_session_timeout`. The maintenance SQL is intentionally fuller than the review-only create statements: it creates the monthly child partition, applies the child storage settings, enables row-level security, forces row-level security, and creates the tenant isolation policy if missing. It does not rebuild parent tables, detach partitions, drop partitions, or delete data.

`npm run db:maintenance:run` is the scheduled PostgreSQL storage maintenance entrypoint. It defaults to dry-run and combines storage status, capacity/stale-statistics/index-usage status, materialization queue status, projection checkpoint/lease health, lock/long-transaction pressure, hot query-plan status, bounded retention enforcement planning, and child-partition maintenance planning into one JSON summary. With `--yes`, it applies retention enforcement and child-partition maintenance through the same guarded helpers. With `--yes --enqueue-project-resource-compactions`, it also turns `db:storage:status` project-resource file compaction candidates into tenant-scoped `project_resource_compaction` materialization jobs, skipping resources that already have queued or running compaction work. It remains explicit about dangerous surfaces: core append ledgers still require `--include-core-ledgers`, parent-table rebuilds are reported for review instead of executed, and `--strict` turns storage, capacity, materialization queue, projection health, lock pressure, query-plan, retention, partition, or compaction-queue attention findings into a failing scheduled gate.

`npm run db:capacity:status` is the read-only capacity diagnostic for production-growth pressure. It reads `pg_stat_user_tables`, `pg_stat_user_indexes`, table/index relation sizes, and optional `pg_stat_statements` data to report large tables, dead tuple pressure, stale analyze statistics, sequential-scan pressure, large unused indexes, and slow platform queries. `pg_stat_statements` is optional by default so development databases without the extension can still run strict capacity checks; pass `--require-pg-stat-statements` when an environment policy requires slow-query statistics to be installed.

`npm run db:conflict-keys:status` is the read-only conflict-key diagnostic for narrow idempotency/ref tables. It checks that generic transaction idempotency, project-resource file transaction refs, Data Connection operation/sync refs, Agent run/harness refs, and Logic run/eval refs still have their required claim columns, primary/unique conflict keys, supporting timestamp cursor indexes, and FORCE RLS. Missing tables, claim columns, unique conflict keys, or FORCE RLS are correctness-critical; missing or invalid supporting timestamp indexes are performance attention findings.

`npm run db:materializations:status` is the read-only materialization queue diagnostic. It sets `foundry.organization_id` and `foundry.space_id` for the requested tenant, then reads `platform_materialization_jobs` for queued/running/failed counts, expired running leases, oldest queued age, per-kind backlog, and bounded queued/running/failed samples. This keeps long-running rebuild and compaction work observable after request threads enqueue jobs and before workers drain them.

`npm run db:projections:status` is the read-only projection health diagnostic. It sets the requested tenant context, unions checkpoint and lease keys from `platform_projection_checkpoints` and `platform_projection_leases`, resolves each stream head through a lateral latest-transaction lookup on `platform_transactions`, and reports ready, lagging, leased, and stale-lease projections without returning checkpoint payload state. `--strict` turns projection lag or stale projection leases into a failing operational gate, which is the CLI companion to `GET /api/runtime/persistence/projections`.

Current configured-database result on 2026-06-19:

- The last configured-database rebuild before the materialization-job table reported one matched schema baseline with checksum `17770ab1447a440780973b5153974b1c44e65ee01e44b0a3741a27a1eefad6eb`, `npm run db:index:status` reported 48/48 critical indexes present with no drift, and `npm run db:readiness:status` reported `ready`. That result is now historical; the current base schema must be recreated before live readiness should be reported again.
- `npm run db:partition:plan -- --all --months-back 0 --months-ahead 1` now reports seventeen ready partitioned families: `events-ledger` and `transaction-ledger` on `created_at`, `project-file-transactions` on `committed_at`, `project-file-manifests` on `transaction_committed_at`, Data Connection operations on `finished_at`, Data Connection sync runs on `started_at`, Data Connection sync snapshots on `finished_at`, Data Connection source mirror runs on `started_at`, Data Connection mirrored dataset row events on `committed_at`, Agent runs on `generated_at`, Agent harness runs on `generated_at`, Agent terminal job history on `terminal_at`, Agent terminal dynamic-node evidence on `terminal_at`, Logic runs on `started_at`, Logic eval runs on `started_at`, Workflow Lineage relationship tombstones on `tombstoned_at`, and Workflow Lineage removed-edge tombstones on `tombstoned_at`. The same review reports zero remaining `requires_parent_rebuild` families and emits monthly child-partition statements for the already-partitioned parents.
- Project-resource file transaction idempotency now lives in the narrow `platform_project_resource_file_transaction_refs` table. The heavy `platform_project_resource_file_transactions` and `platform_project_resource_file_manifests` history tables are range-partitioned by the claimed transaction commit time, so duplicate transaction IDs resolve to the original commit timestamp instead of creating cross-partition duplicates.
- Data Connection operation, sync-run, and sync-snapshot idempotency now live in narrow ref tables (`platform_data_connection_operation_refs`, `platform_data_connection_sync_run_refs`, and `platform_data_connection_sync_snapshot_refs`). The partitioned history tables use those claimed timestamps for their conflict targets, so replaying the same operation/run/snapshot ID cannot create a second row in a later partition.
- Data Connection governed writeback proposals, sync schedules, source mirror state, and source mirror run history now live in dedicated tables (`platform_data_connection_writeback_proposals`, `platform_data_connection_sync_schedules`, `platform_data_connection_source_mirrors`, and `platform_data_connection_source_mirror_runs`). Proposal reads are indexed by project/resource, status, retry time, and created time; schedule reads are indexed by project/resource, sync id, status, and next-run time; mirror state reads are indexed by project/source/status and lag; mirror-run history is partitioned by `started_at` and indexed by mirror, source, project/resource, and status.
- The Data Connection service now exposes the worker-owned source mirror ingress: list current mirrors, list mirror runs, and record a mirror run. Recording a run writes the current mirror row, partitioned run history, and an audit event in one persistence batch while the route layer applies project/resource scope from the authenticated request instead of trusting worker body scope. Connector-backed `runSyncs` also projects completed non-dry-run sync artifacts through the same source-mirror contract, so manual syncs and scheduled drains are no longer only sync-run metadata.
- Mirrored dataset rows now have a separate data-plane persistence contract. `platform_data_connection_mirrored_dataset_row_events` is partitioned by `committed_at` and keyed through `platform_data_connection_mirrored_dataset_row_event_refs`, while `platform_data_connection_mirrored_dataset_rows` stores the compact current active view by `(tenant, namespace, mirror_id, row_id)`. The Data Connection service exposes list/write APIs for row events and current rows, route scope is still applied from authenticated project/resource context rather than worker body scope, and connector sync artifact projection writes row events/current rows with the same `data-connection.mirrored-dataset-rows.write` operation used by future mirror workers.
- Long-turn Memory ingest jobs and queue pointers now live in dedicated queue tables (`platform_memory_ingest_jobs` and `platform_memory_ingest_job_queue`). The job table keeps expected-status update semantics for worker claims, while both tables carry status, project/resource, and updated-time indexes for replay, metrics, and queue drains.
- Agent run and harness-run idempotency now live in narrow ref tables (`platform_agent_run_refs` and `platform_agent_harness_run_refs`). The partitioned history tables use the claimed `generated_at` timestamp for their conflict targets, so replaying the same run ID with a later generated timestamp updates the original partition row instead of creating cross-partition duplicates.
- Agent terminal jobs now mirror into `platform_agent_job_terminal_history`, and terminal dynamic-node evidence now writes to `platform_agent_runtime_dynamic_node_terminal_history`. The hot `platform_agent_jobs` table stays current-state/queue oriented, and `platform_agent_runtime_dynamic_nodes` accepts only active `queued` / `running` rows.
- Logic run and eval-run idempotency now live in narrow ref tables (`platform_logic_run_refs` and `platform_logic_eval_run_refs`). The partitioned history tables use the claimed `started_at` timestamp for their conflict targets, so replaying the same run ID with a later started timestamp updates the original partition row instead of creating cross-partition duplicates.
- Workflow Lineage deleted relationship and inactive removed-edge retention now lives in dedicated tombstone tables partitioned by `tombstoned_at`. Current runtime projection tables keep the latest relationship and removed-edge state without carrying the retention-window burden.

The destructive baseline has therefore moved beyond only the core append ledgers. New schemas create `platform_events`, `platform_transactions`, `platform_project_resource_file_transactions`, `platform_project_resource_file_manifests`, `platform_data_connection_operations`, `platform_data_connection_sync_runs`, `platform_data_connection_sync_snapshots`, `platform_agent_runs`, `platform_agent_harness_runs`, `platform_agent_job_terminal_history`, `platform_agent_runtime_dynamic_node_terminal_history`, `platform_logic_runs`, `platform_logic_eval_runs`, `platform_workflow_lineage_relationship_tombstones`, and `platform_workflow_lineage_removed_edge_tombstones` as physical range-partitioned parents with dynamic monthly partitions around the install month plus default partitions. Narrow ref tables preserve duplicate-submit conflict detection without forcing global uniqueness constraints onto partitioned history ledgers, while Agent current-state and Workflow Lineage runtime reads stay on active projection tables.

Lock status command:

```powershell
npm run db:locks:status
npm run db:locks:status:strict
npm run db:locks:status -- --limit 50
```

`npm run db:locks:status` is read-only. It watches high-growth persistence tables through `pg_locks`, active transaction state through `pg_stat_activity`, and timeout configuration through `pg_settings`. It reports waiting relation locks, advisory locks, long transactions, idle-in-transaction sessions, blocking PIDs, query previews, and the write-batch transaction-local guard settings. Without `--strict`, attention findings are emitted as JSON only; `--strict` turns waiting locks or critical transaction states into a failing operational gate. The command does not modify schema, cancel sessions, terminate sessions, or acquire application locks.

Cleanup command:

```powershell
npm run db:benchmark:cleanup:dry-run
npm run db:benchmark -- --cleanup --yes
```

Cleanup is scoped to the selected tenant and namespace. It deletes project and project-resource rows by benchmark metadata, event and transaction rows by benchmark payload, project-resource file rows by benchmark project/resource prefixes, and object-index rows by the `benchmark-object-index:` snapshot prefix.
Architecture checks guard this cleanup boundary by requiring the tenant/namespace predicates, benchmark metadata/payload markers, project/resource prefixes, and object-index snapshot prefix to remain in the benchmark tool.

Benchmark soak command:

```powershell
npm run db:benchmark:soak
npm run db:benchmark:soak -- --yes --strict
npm run db:benchmark:soak -- --yes --batches 24 --batch-size 50 --concurrency 6
npm run db:benchmark:soak -- --yes --strict --batches 48 --batch-size 100 --concurrency 8 --min-ops-per-second 100
npm run db:benchmark:soak -- --yes --strict --batches 100 --batch-size 200 --concurrency 10 --min-ops-per-second 100 --min-total-operations 100000 --min-worker-count 10
npm run db:benchmark:soak:series -- --yes --strict --batches 24 --batch-size 50 --concurrency 6 --min-series-total-operations 10000
npm run db:benchmark:soak -- --yes --strict --iterations 12 --interval-ms 300000 --batches 24 --batch-size 50 --concurrency 6 --min-series-total-operations 100000
npm run db:benchmark:soak -- --yes --strict --iterations 12 --interval-ms 300000 --batches 24 --batch-size 50 --concurrency 6 --min-series-total-operations 100000 --resume-started-at 2026-06-20T00:00:00.000Z
```

`npm run db:benchmark:soak` is dry-run by default. It builds the mixed object/file benchmark plan and reports write-impact plus the concurrency plan without touching PostgreSQL. With `--yes`, it runs the benchmark against the current schema, then runs `db:locks:status:strict`, performs benchmark cleanup with `--yes`, and verifies cleanup with a final dry-run count. `--strict` fails the scheduled gate on benchmark command failure, lock-pressure findings, cleanup residual rows, critical write-impact findings, an optional `--min-ops-per-second` throughput floor, an optional `--min-total-operations` size floor, or an optional `--min-worker-count` concurrency floor. Use `--iterations` and `--interval-ms` for multi-window soak evidence; series runs write a start manifest, progress JSONL, compact report, `soak-series-latest.json`, and `soak-series-index.jsonl` under `artifacts/db-benchmark-soak-series`, and `--min-series-total-operations` can enforce the aggregate operation floor. Resume an interrupted series with the same output directory, same command options, and `--resume-started-at <startedAt>`; resume validates the saved benchmark/lock/cleanup command plan, appends `series_resumed` and `snapshot_reused`, reuses only successful completed windows, and runs missing or failed windows before writing the final series report.

High-cardinality query-plan probe command:

```powershell
npm run db:query-plans:coverage
npm run db:query-plans:evidence
npm run db:query-plans:evidence -- --strict
npm run db:query-plans:evidence:series
npm run db:query-plans:evidence -- --iterations 12 --interval-ms 300000 --strict
npm run db:query-plans:evidence -- --iterations 12 --interval-ms 300000 --strict --resume-started-at 2026-06-20T00:00:00.000Z
npm run db:query-plans:evidence -- --iterations 3 --include-probe --yes --strict --probe-rows 10000 --min-actual-rows 10
npm run db:query-plans:evidence -- --include-probe --yes --strict --probe-rows 10000 --min-actual-rows 10
npm run db:query-plans:probe
npm run db:query-plans:probe -- --yes --strict
npm run db:query-plans:probe -- --yes --rows 5000 --min-actual-rows 10
npm run db:query-plans:probe -- --yes --strict --rows 10000 --min-actual-rows 10
```

`npm run db:query-plans:coverage` is the no-database inventory review for hot read filters. It verifies that `hotQueryPlanChecks` still covers tenant predicates, materialized text-search candidate filters, Object Index/ObjectSet/link traversals, project/project-resource status and type filters, versioned project-resource file manifest/transaction/branch views, materialization queue and lease filters, Global Search snapshot/document filters, Data Connection history, Agent history, Logic history, Ontology published-list, and Workflow Lineage runtime/tombstone filters. This closes part of the deeper index-review gap before live `EXPLAIN` runs by making missing filter families fail in `db:persistence:check`.

`npm run db:query-plans:production-review` is the empirical production-data index review companion for that same inventory. It runs the read-only hot query-plan diagnostics, then joins every hot read path with current `pg_stat_user_tables`, `pg_stat_user_indexes`, and `pg_index` state for the watched tables and expected indexes. The output reports production-sized table coverage, stale analyze counters, sequential-scan pressure, missing/invalid/not-ready expected indexes, and expected indexes with zero scans on production-sized tables. `--production-min-rows` controls the production-sized table threshold, and `--require-production-sized-queries <n>` turns representative production coverage into a strict requirement. It is read-only and can be run with `--strict` when the target database has representative production data; on small local catalogs it remains useful as an audit shape without pretending to be production evidence.

`npm run db:query-plans:production-review:probe -- --yes --strict --production-min-rows 100 --require-production-sized-queries 1` is the rollback-scoped fixture companion for that review. It reuses the high-cardinality query-plan probe fixture rows, injects the known per-table fixture insert counts into the production-review summary before rollback, then rolls back, refreshes statistics, and verifies zero residual probe rows. This proves that the production-review code path can evaluate representative high-cardinality hot reads without polluting the configured database. It deliberately remains separate from the real production-data review and from multi-hour evidence: lowering `--production-min-rows` for a fixture proof must not be treated as proof that the live catalog is production-sized.

`npm run db:query-plans:evidence` is the long-horizon query-plan evidence wrapper. It always runs the read-only `db:query-plans:status` check and writes a timestamped report, `latest.json`, and `index.jsonl` under `artifacts/db-query-plan-evidence`. When `latest.json` already exists, it compares checked-query counts and attention-query counts against the previous evidence snapshot. Add `--include-probe --yes` when a review window needs rollback-scoped high-cardinality `db:query-plans:probe` evidence in the same artifact; without `--yes`, probe fixture writes are not executed. Included probe evidence now runs rollback-scoped production-review proof by default, uses `--probe-rows` as the fixture production-size threshold, requires at least one fixture production-sized hot read, and surfaces production-review coverage counters in the evidence report and series indexes. Use `--skip-production-review-probe` only for isolated probe diagnostics. Use `--iterations` and `--interval-ms` to collect a production-duration series through the same status/probe path. Series runs still write each individual snapshot, and also write a series start manifest, progress JSONL, `series/series-latest.json`, and `series/series-index.jsonl`; `db:query-plans:evidence:series` is a short three-snapshot convenience profile. Resume an interrupted series with the same output directory, same command options, and `--resume-started-at <startedAt>`; resume validates the saved manifest against the current status/probe command plan, appends `series_resumed` and `snapshot_reused`, reuses only successful completed windows, and runs missing or failed windows before writing the final series report.

`npm run db:query-plans:probe` is dry-run by default. With `--yes`, it writes scoped fixture rows for the watched object index/search, object link, ObjectSet member, project/project-resource list, project-resource search, project-resource file active rows, project-resource file transactions/branches/manifests, Global Search snapshot/document projection, Data Connection history, Agent history, Logic history, Ontology published-list, and Workflow Lineage runtime/tombstone queries inside one transaction, refreshes planner statistics for those fixture rows, runs `EXPLAIN (ANALYZE, FORMAT JSON, BUFFERS)`, rolls back, refreshes persistent statistics back to the real post-probe rows, and verifies residual probe rows are zero. It is the production-like companion to the read-only `db:query-plans:status` gate: status proves index paths are available, while the probe proves those paths still hold against non-empty high-cardinality rows without leaving fixture data behind. Even when invoked with a small `--rows` value, the probe raises sparse search and published-list families to minimum high-cardinality floors: 2,000 object/global search rows, 20,000 project-resource rows for scoped resource search, and 20,000 Ontology definitions.

High-cardinality retention archive probe command:

```powershell
npm run db:retention:archive:probe
npm run db:retention:archive:probe -- --yes --strict
npm run db:retention:archive:probe -- --yes --rows 5000 --limit 5000
```

`npm run db:retention:archive:probe` is dry-run by default. With `--yes`, it writes stale fixture rows for representative Data Connection operation/sync history, Agent terminal job history, Logic run history, and Workflow Lineage relationship tombstones inside one transaction, exports those rows through `db:retention:archive` with `readOnlyTransaction: false`, verifies the JSONL files contain the expected probe namespace rows, rolls the fixture transaction back, refreshes statistics for the touched fixture tables, and checks residual rows are zero. Archive files are temporary by default so routine probes do not dirty the repository; `--keep-artifacts` retains the manifest and JSONL files for review.

Unified scale gate command:

```powershell
npm run db:scale:gate
npm run db:scale:gate -- --yes --strict
npm run db:scale:gate -- --yes --strict --query-plan-rows 10000 --archive-rows 5000 --benchmark-batches 100 --benchmark-batch-size 200 --benchmark-concurrency 10 --min-total-operations 100000 --min-worker-count 10
npm run db:scale:gate -- --yes --strict --scale-evidence-profile multi-hour --scale-evidence-within-ms 604800000
```

`npm run db:scale:gate` is dry-run by default and prints the composed storage gate. With `--yes`, it runs the read-only readiness, storage, capacity, conflict-key, materialization, projection, lock, query-plan, production-data index review, and scheduled-maintenance gates, checks recent completed production-duration scale evidence through `db:scale:evidence:status`, then runs the rollback-scoped high-cardinality query-plan probe with production-review fixture proof, rollback-scoped retention archive/export probe, and benchmark-namespace-scoped mixed object/file soak. The query-plan probe child now carries `--include-production-review`, uses `--query-plan-rows` as the fixture production-size threshold, and requires at least one fixture production-sized hot read by default. By default the long-horizon evidence check requires a completed `multi-hour` run within seven days and passes the profile's minimum query-plan windows, intervals, probe rows, query-plan probe production-review proof, benchmark windows, aggregate operation floor, and zero benchmark cleanup residual-row requirement into the status check; `--scale-evidence-profile` and `--scale-evidence-within-ms` tune that scheduled requirement, and `--skip-scale-evidence-status` is only for emergency isolation when the artifact store itself is under repair. `--require-production-sized-queries <n>` forwards the same representative-data requirement to the current production review, completed scale-evidence status, and rollback-scoped probe proof, so a production gate can fail when the review only ran against small local data. `--strict` fails when any child gate exits non-zero, emits missing/unparseable JSON, reports a child status other than `ok`/`ready`, finds that the required completed evidence itself is not `ok`, finds that the completed evidence is below the required profile contract, or sees completed benchmark soak evidence with cleanup residual rows. This command is the preferred scheduled large-storage gate because it binds the index/readiness, capacity/bloat pressure, archive/export, projection lag, query-plan, empirical production-data index usage, lock-pressure, long-horizon evidence freshness, write-soak, cleanup, and post-probe statistics evidence into one reviewable run.

Lightweight scale snapshot command:

```powershell
npm run db:scale:snapshot
npm run db:scale:snapshot -- --strict
npm run db:scale:snapshot -- --output-dir artifacts/db-scale-snapshots
npm run db:scale:snapshot -- --no-write
npm run db:scale:evidence
npm run db:scale:evidence:smoke -- --yes --strict
npm run db:scale:evidence -- --yes --strict
npm run db:scale:evidence -- --yes --strict --query-plan-iterations 12 --benchmark-iterations 12 --interval-ms 300000
npm run db:scale:evidence:multi-hour -- --yes --strict
npm run db:scale:evidence:multi-hour -- --yes --strict --resume-started-at 2026-06-20T00:00:00.000Z
npm run db:scale:evidence:status
npm run db:scale:evidence:status -- --strict --require-completed-profile multi-hour --require-completed-within-ms 86400000
```

`npm run db:scale:snapshot` is the long-horizon evidence companion to the heavier scale gate. It runs only read-only or dry-run readiness, storage, capacity, conflict-key, materialization, projection, lock, query-plan, production-data index review, and scheduled-maintenance summaries, writes a timestamped JSON report plus `latest.json`, and appends one compact row to `index.jsonl` under `artifacts/db-scale-snapshots`. It intentionally does not run high-cardinality probes, archive/export probes, benchmark soaks, schema changes, retention deletes, or compaction jobs; schedule it more frequently than `db:scale:gate` when the goal is trend evidence rather than pressure testing.

`npm run db:scale:evidence` is the production-duration evidence wrapper. It is dry-run first and does not write artifacts unless `--yes` is supplied; dry-run child command plans also omit write-confirming `--yes` flags so copied child commands remain safe by default. With explicit `--yes`, it runs a pre-snapshot, a query-plan evidence series with rollback-scoped high-cardinality probes plus production-review fixture proof, a benchmark soak series with cleanup proof, and a post-snapshot. The query-plan child explicitly carries `--require-production-sized-queries 1` by default, and `--query-plan-require-production-sized-queries <n>` raises that fixture proof requirement when a scheduled evidence run should demand broader hot-read coverage. It writes a start manifest and progress JSONL before running child checks, then writes one unified report plus `latest.json` and `index.jsonl` under `artifacts/db-scale-evidence`, so query-plan stability and write-soak health can be reviewed together across longer scheduled windows. The report and index row expose query-plan probe fixture proof counters under `queryPlanProbeProductionReview*`, separate from the pre/post snapshot production-data index review counters for real catalog coverage: production-sized query coverage, missing expected indexes, unused expected indexes on production-sized tables, stale table statistics, sequential-scan pressure, plan attention queries, and critical query counts. If a long run is interrupted before the final report is written, the progress JSONL still records `run_started`, `command_started`, and `command_completed` events through the last completed child check. Resume with the same output directory, same command options, and `--resume-started-at <startedAt>`; the runner validates the saved manifest against the current command plan, appends `run_resumed` and `command_reused` rows, reuses only successful completed child evidence, and reruns missing or failed child checks before writing the final unified report. `npm run db:scale:evidence:status` reads those artifacts without touching PostgreSQL and summarizes latest, completed, running, and interrupted evidence runs; use `--strict` when a scheduled monitor should fail on missing, interrupted, or malformed evidence. Status also surfaces nested query-plan evidence, benchmark soak series progress, query-plan probe fixture proof counters, benchmark total operations and cleanup residual rows, and completed-run production-data index review counters, including started/completed/reused window counts and the last snapshot iteration when child artifacts exist. The platform-admin `GET /api/runtime/persistence/summary` response includes the latest artifact-derived `scaleEvidence` status as the control-plane counterpart to the CLI monitor, so operators can inspect evidence freshness and contract status beside PostgreSQL usage, projection, and materialization health. Status treats an open run as `running` until `startedAt + estimated scheduled delay + --stale-grace-ms`; `--stale-after-ms` can override that deadline for stricter scheduled monitors. Status can also enforce completed-evidence freshness with `--require-completed-within-ms` and can scope that requirement to `smoke`, `review`, or `multi-hour` through `--require-completed-profile`, so scheduled monitors can fail when the latest completed long soak is stale or absent. When a required profile is supplied, status validates both the completed report's `runManifest` and the actual completed counters. The manifest must meet the profile's minimum query-plan windows, intervals, high-cardinality probe rows, query-plan probe production-review proof, benchmark windows, aggregate operation thresholds, and cleanup-proof contract; the actual summary must also show enough query-plan windows, high-cardinality probe windows, benchmark windows, aggregate benchmark operations, and benchmark worker count. `--require-completed-max-benchmark-cleanup-residual-rows 0` rejects completed artifacts whose benchmark soak left rows behind. `--require-completed-min-query-plan-probe-production-review-sized-queries <n>` rejects completed artifacts whose query-plan evidence series never proved enough fixture production-sized hot read paths, and `--require-completed-min-production-review-sized-queries <n>` separately rejects completed artifacts whose pre/post snapshots never covered enough real production-sized hot read paths. The profile presets are `smoke` for a one-window live proof, `review` for the default 12-window scheduled review, and `multi-hour` for a 36-window long soak; explicit iteration, interval, probe, and benchmark flags still override the selected profile at run time, but required-profile status checks can reject those shortened artifacts. Every report carries a `runManifest` with the profile, estimated scheduled delay, child command ids, child artifact roots, evidence window settings, and a redacted database target from `FOUNDRY_DATABASE_URL` or `DATABASE_URL`, so a multi-hour run can be audited without exposing credentials.

Current workspace status:

- `npm run db:persistence:check` was rerun on 2026-06-14 and passed: schema-status comparison tests, all PostgreSQL persistence tests, benchmark dry-run, and architecture boundary checks all completed successfully.
- `npm run db:persistence:check` now includes `npm run architecture:check:test`, which covers PostgreSQL persistence layout and README guard negative cases.
- `npm --prefix apps/api run typecheck` was rerun on 2026-06-14 and passed.
- The PostgreSQL directory move to `apps/api/src/core/persistence/postgres/`, domain helper move to `apps/api/src/core/persistence/postgres/domains/`, and test move to `apps/api/src/core/persistence/postgres/tests/` were verified on 2026-06-14 with `npm --prefix apps/api run typecheck`, `npm run db:persistence:check`, `node tools/quality/check_architecture_boundaries.mjs`, and `git diff --check`.
- Architecture checks now enforce the `core/persistence/postgres/`, `core/persistence/postgres/domains/`, and `core/persistence/postgres/tests/` layout.
- `apps/api/src/core/persistence/postgres/README.md` now records local placement rules, bulk-write constraints, and verification commands, and architecture checks enforce that it keeps those topics.
- After the directory move, `npm run db:benchmark:help`, `npm run db:benchmark:cleanup:dry-run`, and `npm run db:schema:status:help` were rerun successfully; cleanup dry-run still reports zero benchmark rows.
- After the benchmark tool was made importable for tests, `npm run db:benchmark:help`, `npm run db:benchmark:dry-run`, and `npm run db:benchmark:cleanup:dry-run` were rerun successfully; cleanup dry-run still reports zero benchmark rows.
- `npm run db:index:status` was added as a read-only critical-index diagnostic for the configured PostgreSQL schema; `npm run db:index:repair-plan` prints reviewable canonical SQL for missing, drifted, invalid, or not-ready critical indexes; the offline comparison test is included in `npm run db:persistence:check`.
- `npm run db:index:status` was run on 2026-06-14 against the configured database and reported `missing_and_definition_drift`: 14 present, 6 missing, 1 definition drift, and 0 invalid/not-ready indexes out of 20 critical indexes.
- `npm run db:index:repair-plan` was run on 2026-06-14 against the configured database and produced six `create_missing` concurrent create statements plus one `recreate_drifted` concurrent create/drop/rename plan without modifying the schema.
- `npm run db:readiness:status` was added as a read-only aggregate over schema-baseline and critical-index status so the default PostgreSQL service-startup blockers can be checked from one command.
- `npm run db:schema:repair-plan` was added as a read-only review plan for schema baseline checksum/status drift, missing status rows, and extra status rows. It does not update `platform_schema_baseline`.
- `npm run db:readiness:repair-plan` was added as a read-only aggregate over the schema-baseline and critical-index repair plans so all current PostgreSQL startup blockers can be reviewed from one command.
- The missing critical indexes in the 2026-06-14 configured database were `platform_projection_leases_expiry_idx`, `platform_object_index_snapshots_latest_idx`, `platform_indexed_objects_type_updated_idx`, `platform_indexed_objects_search_scope_gin_idx`, `platform_object_links_source_idx`, and `platform_object_links_target_idx`.
- The drifted critical index in the configured database is `platform_project_resource_files_resource_created_idx`: the current database orders `created_at desc` while the current baseline expects `created_at asc`.
- `npm run db:benchmark:cleanup:dry-run` can connect to the configured PostgreSQL database and currently reports zero benchmark rows for the default tenant and namespace.
- The active development policy is now base-schema rebuild over ledger repair. If `npm run db:schema:status` reports drift against the ordered baseline modules, recreate the local database and rerun `npm run db:schema:apply` rather than attempting to preserve old rows.
- Historical 2026-06-14 checksum values are intentionally obsolete after the 2026-06-19 base-schema squash.
- Because old databases are disposable in this phase, default-path throughput should be measured only after recreating the configured database from the current manifest-ordered base schema modules. This was done on 2026-06-19 for the local configured database.
- The configured local database was recreated again after adding Agent terminal history partitions. At that point `npm run db:schema:status` reported one matched schema baseline with checksum `17770ab1447a440780973b5153974b1c44e65ee01e44b0a3741a27a1eefad6eb`, `npm run db:index:status` reported 48/48 critical indexes present with no drift or invalid indexes, and `npm run db:readiness:status` reported ready. The materialization-job baseline addition supersedes that live database snapshot.
- A real PostgreSQL smoke wrote a `blob-ref` project resource file through `project-resource-files.replace` and verified all three storage layers: the active view row has `content is null`, `platform_project_resource_file_transactions` has a committed `SNAPSHOT` row, and `platform_project_resource_file_manifests` has the metadata-only file row for the same transaction.
- A real PostgreSQL smoke wrote `project-resource-files.replace` followed by `project-resource-files.append` in one `writeBatch` and verified the active view has two `blob-ref` rows with `content is null`, the transaction table has committed `SNAPSHOT` and `APPEND` rows, and the manifest table has metadata-only rows for both transactions. The smoke cleaned its `storage-append-smoke` namespace afterward.
- A real PostgreSQL smoke wrote `project-resource-files.replace`, `project-resource-files.append`, and `project-resource-files.compact` in one `writeBatch`; it verified old transaction/manifest history was pruned to the single compact `SNAPSHOT`, the compact manifest retained two `blob-ref` rows, and the active view still had two metadata rows with `content is null`. The smoke cleaned its `storage-compact-smoke-*` namespace afterward.
- `npm run db:storage:status:strict` was run against the configured PostgreSQL database on 2026-06-19. It reported status `ok`, 38/38 watched high-growth tables present, and zero project-resource file compaction candidates.
- `db:retention:status` was added on 2026-06-19 as a read-only retention-window and partition-pressure diagnostic. It was run against the configured PostgreSQL database and reported `ok`: 15/15 watched retention families present, zero attention/critical families, zero estimated rows across watched families after the latest destructive rebuild, zero stale families, and zero partition recommendations. `db:retention:status:strict` also passed.
- `db:retention:enforce` was added on 2026-06-19 as the bounded retention enforcement path. It defaults to dry-run, uses exact stale-row counts, deletes in `ctid` batches only when `--yes` is supplied, and keeps core events/transactions ledgers behind a separate `--include-core-ledgers` opt-in. Against the configured local PostgreSQL database, both the dry-run path and `npm run db:retention:enforce -- --yes` reported `noop`: 15/15 watched families present, estimated 76 rows, zero stale rows, zero eligible families, and zero deletions. A follow-up `npm run db:retention:status -- --exact` still reported `ok` with zero stale rows.
- `db:partition:plan` was added on 2026-06-19 as a read-only physical partition review plan. It turns the retention family partition thresholds into catalog-backed parent-table rebuild or child-partition DDL recommendations without modifying schema. After the latest destructive rebuild, `npm run db:partition:plan -- --all --months-back 0 --months-ahead 1` reports seventeen already-partitioned families, zero remaining parent-table rebuild families, and child-partition statements for the next maintenance window. `db:partition:maintain` was added as the dry-run-first execution path for those already-partitioned parents, including child storage settings and RLS/policy setup.
- `db:maintenance:run` was added on 2026-06-19 as the scheduled maintenance aggregation path. It reuses `db:storage:status`, `db:capacity:status`, `db:materializations:status`, `db:projections:status`, `db:locks:status`, `db:query-plans:status`, `db:retention:enforce`, and `db:partition:maintain` helpers instead of duplicating SQL, stays dry-run by default, and only applies retention plus child-partition maintenance when `--yes` is supplied. On 2026-06-20 it gained `--enqueue-project-resource-compactions`, which converts storage-pressure compaction candidates into deduplicated `project_resource_compaction` materialization jobs under the candidate tenant context when combined with `--yes`, and it now includes capacity, materialization queue, projection health, lock-pressure, and hot query-plan diagnostics by default unless `--skip-capacity`, `--skip-materializations`, `--skip-projections`, `--skip-locks`, or `--skip-query-plans` is supplied. The offline test covers default dry-run, explicit apply flags, scoped family filters, capacity attention/critical summaries, materialization queue attention/critical summaries, projection health attention/critical summaries, lock-pressure attention/critical summaries, query-plan attention summaries, project-resource compaction enqueue planning and SQL shape, retention attention summaries, skipped guarded ledger rows, partial retention, and parent-rebuild findings.
- `db:capacity:status` was added on 2026-06-20 as the read-only capacity and bloat-pressure diagnostic for watched high-growth PostgreSQL tables. It reports table/index bytes, dead tuples, stale analyze statistics, sequential-scan pressure, large unused indexes, and optional `pg_stat_statements` slow-query pressure. The root `db:persistence:check` gate now includes `db:capacity:status:test`.
- Against the configured local PostgreSQL database on 2026-06-20, `node tools/database/run_foundry_platform_db_maintenance.mjs` reported `summary.status: ok`: storage `ok`, materialization queue `ok` with zero jobs, lock status `ok` with zero waiting locks or long transactions, hot query plans `ok` with 34/34 checked queries, retention `noop`, and partition maintenance `ready` with 105 child partitions planned for the requested window.
- `db:materializations:status` was added on 2026-06-20 as the tenant-scoped materialization queue diagnostic. It is read-only, reports backlog, expired leases, failed jobs, oldest queued age, per-kind pressure, and bounded samples from `platform_materialization_jobs`, and gives scheduled checks a strict failure mode when rebuild/compaction workers are falling behind.
- `db:projections:status` was added on 2026-06-20 as the tenant-scoped projection health diagnostic. It is read-only, uses checkpoint/lease keys plus lateral latest-transaction stream-head lookups, reports projection lag and stale leases, and gives scheduled checks a strict failure mode when read models are behind or leases have expired.
- `db:conflict-keys:status` was added on 2026-06-20 as the read-only catalog diagnostic for narrow idempotency/ref tables. It verifies required claim columns, primary/unique conflict keys, supporting timestamp cursor indexes, and FORCE RLS for transaction idempotency, project-resource file transaction refs, Data Connection operation/sync refs, Agent run/harness refs, and Logic run/eval refs. The root `db:persistence:check` gate now includes `db:conflict-keys:status:test`.
- Against the configured local PostgreSQL database on 2026-06-20, `node tools/database/check_foundry_platform_db_conflict_keys.mjs --strict` reported `status: ok`: 9/9 conflict-key contracts were ok, with zero missing tables, zero missing columns, zero missing conflict keys, and zero invalid indexes.
- A live idempotency probe wrote the same project-resource file transaction ID twice with different requested commit timestamps and verified that only one transaction ref, one transaction row, and one manifest row were visible, both heavy rows landed in the June 2026 partitions, and the probe transaction rolled back cleanly.
- A live Data Connection idempotency probe wrote the same operation ID, sync-run ID, and sync-snapshot ID twice with different requested timestamps. It verified one ref plus one history row for each family and proved the rows landed in `platform_dco_p_202606`, `platform_dcsr_p_202606`, and `platform_dcss_p_202606`; the probe transaction rolled back cleanly.
- A live Agent history idempotency probe wrote the same Agent run ID and harness-run ID twice through `PostgresPlatformPersistenceService.writeBatch` with different requested generated timestamps. It verified one ref plus one history row for each family and proved the rows landed in `platform_agent_runs_p_202606` and `platform_agent_harness_runs_p_202606`; the probe rows were then cleaned up.
- A live Logic history idempotency probe wrote the same Logic run ID and eval-run ID twice through `PostgresPlatformPersistenceService.writeBatch` with different requested started timestamps. It verified one ref plus one history row for each family and proved the rows landed in `platform_logic_runs_p_202606` and `platform_logic_eval_runs_p_202606`; the probe rows were then cleaned up.
- A live Workflow Lineage tombstone probe wrote a deleted relationship and an inactive removed edge through the PostgreSQL Workflow Lineage helper inside a rollback transaction. It verified one current projection row per family and one tombstone row in `platform_wlr_tombstones_p_202606` and `platform_wlre_tombstones_p_202606`.
- A live Agent terminal-history probe wrote a completed owner job through the compiled PostgreSQL Agent helper inside a rollback transaction. It verified one current job row, one terminal job-history row in `platform_agent_job_term_p_202606`, zero active dynamic-node queue rows for that owner, and one terminal dynamic-node evidence row in `platform_agent_node_term_p_202606`.
- A real `mixed-object-file` benchmark after the rebuild wrote 16 operations in one batch with 31 estimated rows and `impactStatus: ok`; cleanup returned the benchmark project, file transaction refs, file transactions, file manifests, object-index, event, and transaction rows back to zero.
- `db:locks:status` was added on 2026-06-19 as a read-only lock-pressure diagnostic. It was run against the configured PostgreSQL database and reported `ok`: 38 watched high-growth tables, zero waiting locks, zero advisory locks, zero long transactions, and zero idle-in-transaction sessions. `db:locks:status:strict` and `db:locks:status:test` also passed.
- After the lock diagnostic was integrated, `npm run architecture:check:test`, `npm run architecture:check`, `npm run db:persistence:check`, `npm --prefix apps/api run typecheck`, and `git diff --check` were rerun on 2026-06-19 and passed. `git diff --check` still reports only existing CRLF normalization warnings in unrelated frontend CSS files.
- After the bounded retention enforcement command replaced the legacy audit-only retention script, `npm run db:persistence:check`, `npm --prefix apps/api run typecheck`, and `git diff --check` were rerun on 2026-06-19 and passed. The persistence gate now includes `db:retention:enforce:test`; `git diff --check` still reports only existing CRLF normalization warnings in unrelated frontend CSS files.
- After the benchmark concurrency path was added and the real concurrent mixed smoke was cleaned up, `npm run db:persistence:check`, `npm --prefix apps/api run typecheck`, `npm run db:benchmark:cleanup:dry-run`, and `git diff --check` were rerun on 2026-06-19 and passed. The cleanup dry-run reported zero benchmark rows across project, file, object-index, event, and transaction tables.
- Object text search and ObjectSet search materialization now use `platform_indexed_objects_search_scope_gin_idx`, a partial trigram GIN candidate index over `search_text gin_trgm_ops`. Production search resolves the latest snapshot first and passes it as an ordinary `snapshot_id` parameter before applying `search_text <> ''` and materializing the matched candidate set before ordering. ObjectSet member materialization also resolves the latest snapshot once before its batch scan and passes `snapshot_id = $6`, so the hot candidate scan no longer embeds a latest-snapshot subquery. The split snapshot lookup prevents PostgreSQL from treating latest-snapshot resolution as a function/subquery predicate that can drift sparse text search back to the ordinary updated-order index. On tiny local catalogs, the read-only status check may accept a bounded `platform_indexed_objects_pkey` small-table fallback, but the high-cardinality probe still has to prove the trigram GIN path.
- The high-growth text-search projection tables `platform_indexed_objects`, `platform_project_resource_search_projection` (formerly `platform_project_resources`), and `platform_global_search_documents` keep tenant policies and explicit tenant predicates but intentionally do not force RLS. The 2026-06-19 query-plan work proved that PostgreSQL keeps trigram `LIKE` behind the RLS security barrier when FORCE RLS is active, which turns the GIN path into a broad tenant scan plus filter. The architecture guard now rejects reintroducing FORCE RLS on those three search projection tables.
- `db:query-plans:coverage` was added on 2026-06-20 as a no-database read-filter inventory gate. It reports `ok` when all 13 required filter families are represented in `hotQueryPlanChecks`: tenant scope, materialized text search, Object Index/ObjectSet/link traversals, project-resource status/type/search, versioned project-resource file views, materialization queue/lease, Global Search, Data Connection history, Agent history, Logic history, Ontology published-list, and Workflow Lineage runtime/tombstone reads. The root `db:persistence:check` gate now runs this before the query-plan tests, so a missing filter family fails without needing a configured PostgreSQL database.
- `npm run db:query-plans:status:strict` was run against the configured PostgreSQL database on 2026-06-20 and reported `ok`: all 34 project, project-resource, project-resource search, project-file, project-resource file manifest blob-ref, materialization job queue/lease/project/target, Global Search projection, Data Connection history, Agent run/harness/terminal history, Logic history, Object Index/Object Links/ObjectSet, ObjectSet materialization search, Ontology published-list, Workflow Lineage runtime, and Workflow Lineage tombstone-history reads used their expected parent or partition-child indexes with no watched sequential scans.
- `db:query-plans:probe` was added on 2026-06-19 as a dry-run-first high-cardinality read-plan probe. It inserts rollback-scoped fixture rows for all watched object index/search, object link, ObjectSet member, project/project-resource list, project-resource search, project-resource file active rows, project-resource file transactions/branches/manifests, materialization job queue/lease/project/target, Global Search snapshot/document projection, Data Connection history, Agent history, Logic history, Ontology published-list, and Workflow Lineage runtime/tombstone reads, refreshes planner statistics for the probe, runs `EXPLAIN (ANALYZE, FORMAT JSON, BUFFERS)`, refreshes persistent stats after rollback, and checks rollback residual rows. The root `db:persistence:check` gate now includes `db:query-plans:probe:test`.
- `db:query-plans:evidence` was added on 2026-06-20 as the long-horizon query-plan evidence artifact path. It captures read-only query-plan status by default, can include rollback-scoped high-cardinality probe evidence only with explicit probe flags, writes timestamped reports plus `latest.json` and `index.jsonl`, and compares checked-query and attention-query counts with the previous latest artifact. Probe evidence now carries rollback-scoped production-review proof by default and records the fixture production-sized coverage counters in the evidence artifact. The root `db:persistence:check` gate now includes `db:query-plans:evidence:test`. `npm run db:query-plans:evidence -- --include-probe --yes --strict --probe-rows 100 --min-actual-rows 10 --output-dir artifacts/db-query-plan-evidence` was run against the configured PostgreSQL database on 2026-06-20 and reported `ok`: read-only status checked 37/37 hot reads, the rollback-scoped probe checked 37/37 high-cardinality reads, attention findings were zero, residual probe rows were zero, and ignored local evidence artifacts were written under `artifacts/db-query-plan-evidence`.
- `db:query-plans:evidence` now supports repeated production-duration sampling through `--iterations` and `--interval-ms`. A configured PostgreSQL short series was run on 2026-06-20 with `npm run db:query-plans:evidence -- --iterations 3 --include-probe --yes --strict --probe-rows 100 --min-actual-rows 10 --interval-ms 0 --output-dir artifacts/db-query-plan-evidence`. It reported `ok`: 3/3 snapshots were ok, every read-only status snapshot checked 37/37 hot reads with zero attention queries, every rollback-scoped high-cardinality probe checked 37/37 reads with zero attention queries, maximum residual probe rows were zero, and the series report plus `series-latest.json` / `series-index.jsonl` were written under `artifacts/db-query-plan-evidence/series`. Future series artifacts include production-review fixture proof counters when probe evidence is enabled.
- After expanding the query-plan gate to 37 checks and rebuilding the configured local PostgreSQL schema from the current destructive baseline, `npm run db:query-plans:status:strict` reports `ok`: 37/37 watched reads use their expected parent, exact, or partition-child indexes, including project-resource file transaction history, transaction-resolved view, and branch-resolved manifest view.
- `npm run db:query-plans:probe -- --yes --strict --rows 100 --min-actual-rows 10` was run against the rebuilt configured PostgreSQL database on 2026-06-20 and reported `ok`: 37/37 watched reads used their expected parent or partition-child indexes. The probe raised sparse search families to their high-cardinality floors, inserting 2,000 indexed-object rows, 20,000 project-resource rows, 2,000 Global Search document rows, and 20,000 Ontology definitions; project-resource search used `platform_project_resources_project_search_gin_idx`, object search and ObjectSet materialization search used `platform_indexed_objects_search_scope_gin_idx`, Global Search document search used `platform_global_search_documents_search_gin_idx`, branch-resolved project files used the branch pointer pkey plus transaction/manifest indexes, and rollback residual rows were zero across all 27 fixture tables.
- Workflow Lineage runtime list indexes now match production ordering: relationship state reads use `(organization_id, space_id, namespace, runtime_id, updated_at desc, relationship_id desc)`, and removed-edge state reads use `(organization_id, space_id, namespace, runtime_id, updated_at desc, edge_id desc)`. This removes the sort step that appeared when the old indexes placed `state` before `updated_at`.
- `npm run db:benchmark -- --dry-run --profile control-plane-100k` was run on 2026-06-19 and generated 100,000 operations: 25,000 each of project upserts, project-resource upserts, event appends, and transaction appends.
- `npm run db:benchmark -- --dry-run --profile control-plane-1m` was rerun after adding `writeImpact` and generated 1,000,000 operations across 250 batches. The impact summary reported `ok`, with 4,000 operations per batch, 4,000 estimated rows per batch, about 1.9 MB max payload per batch, and zero attention/critical batches under the current thresholds.
- `npm run db:benchmark -- --dry-run --profile mixed-object-file --batches 2 --batch-size 3` was run on 2026-06-19 and generated project/resource upserts, project-resource file APPEND operations, object-index replacement operations, events, and transactions in one benchmark profile.
- After `writeImpact` was added, `npm run db:benchmark -- --dry-run --profile mixed-object-file --batches 2 --batch-size 3` reported `ok`, with 16 operations per batch, 28 estimated rows per batch, about 10.9 KB max payload per batch, and zero attention/critical batches.
- A real configured-PostgreSQL mixed benchmark was rerun after `writeImpact` was added: `npm run db:benchmark -- --assume-schema-current --profile mixed-object-file --batches 1 --batch-size 5` wrote 26 operations in one batch, reported `impactStatus: ok`, 46 estimated rows, and 17,883 estimated payload bytes. Cleanup removed the generated rows and a final cleanup dry-run reported zero benchmark rows.
- `npm run db:benchmark -- --assume-schema-current --profile mixed-object-file --batches 1 --batch-size 5` was run on 2026-06-19 against the configured PostgreSQL database. It wrote 26 operations across project resources, project-resource file transactions/manifests, object-index snapshots/objects/links/providers, events, and transactions. Cleanup removed 5 projects, 5 project resources, 5 active file rows, 5 file transactions, 5 file manifests, 1 object-index snapshot, 5 indexed objects, 4 object links, 1 object provider, 5 events, and 5 transactions; the cleanup result reported zero remaining benchmark rows.
- The benchmark tool now supports `--concurrency` for concurrent write contention smoke. It keeps `--batches` as the total batch count, reports a `concurrencyPlan`, uses wall-clock `operationsPerSecond`, and also reports `sequentialOperationsPerSecond` from the sum of batch durations for comparison.
- A real configured-PostgreSQL concurrent mixed benchmark smoke was run on 2026-06-19 with `npm run db:benchmark -- --assume-schema-current --profile mixed-object-file --batches 4 --batch-size 3 --concurrency 2`. It wrote 64 operations across four total batches split between two workers, reported wall-clock throughput of 202.84 operations/second, kept every batch `impactStatus: ok`, then cleanup removed 12 projects, 12 project resources, 12 active file rows, 12 file transactions, 12 file manifests, 4 object-index snapshots, 12 indexed objects, 8 object links, 4 object providers, 12 events, and 12 transactions back to zero. `npm run db:locks:status:strict` after cleanup reported zero watched locks, zero waiting locks, zero active transactions, and zero advisory locks.
- `db:benchmark:soak` was added on 2026-06-19 as the repeatable concurrent benchmark gate. A real configured-PostgreSQL run with `npm run db:benchmark:soak -- --yes --strict --batches 4 --batch-size 5 --concurrency 2` wrote 104 mixed object/file operations across two workers, reported 662.21 operations/second, derived `writeImpactStatus: ok` from per-batch detail, ran `db:locks:status:strict` successfully, cleaned benchmark rows, and verified `cleanupResidualRows: 0`.
- A larger configured-PostgreSQL benchmark soak was run on 2026-06-19 with `npm run db:benchmark:soak -- --yes --strict --batches 48 --batch-size 100 --concurrency 8 --min-ops-per-second 100`. It wrote 24,048 mixed object/file operations across eight workers, reported 11,420.73 wall-clock operations/second and 1,839.98 sequential operations/second, kept every batch `impactStatus: ok`, passed `db:locks:status:strict` with zero waiting locks/advisory locks/long transactions, cleaned 4,800 projects, 4,800 project resources, 4,800 active file rows, 4,800 file transaction refs, 4,800 file transactions, 4,800 file manifests, four object-index snapshots/providers, 400 indexed objects, 396 object links, 4,800 events, and 4,800 transactions, then verified zero residual benchmark rows.
- A 100k configured-PostgreSQL benchmark soak was run on 2026-06-20 with `npm run db:benchmark:soak -- --yes --strict --batches 100 --batch-size 200 --concurrency 10 --min-ops-per-second 100 --min-total-operations 100000 --min-worker-count 10`. It wrote 100,100 mixed object/file operations across ten workers, reported 13,705.47 wall-clock operations/second and 1,440.62 sequential operations/second, kept every batch `impactStatus: ok`, passed `db:locks:status:strict` with zero waiting locks/advisory locks/long transactions, cleaned 20,000 projects, 20,000 project resources, 20,000 active file rows, 20,000 file transaction refs, 20,000 file transactions, 20,000 file manifests, four object-index snapshots/providers, 800 indexed objects, 796 object links, 20,000 events, and 20,000 transactions, then verified zero residual benchmark rows. The soak runner now repeats scoped cleanup plus `VACUUM (ANALYZE)` hygiene before the final dry-run verification so repeated scale gates do not leave dead-tuple pressure behind.
- A million-operation configured-PostgreSQL benchmark soak was run on 2026-06-20 with `npm run db:benchmark:soak -- --yes --strict --batches 1000 --batch-size 200 --concurrency 10 --min-ops-per-second 100 --min-total-operations 1000000 --min-worker-count 10`. It wrote 1,001,000 mixed object/file operations across ten workers, reported 12,048.21 wall-clock operations/second and 1,218.21 sequential operations/second, kept write impact `ok`, passed strict lock diagnostics with zero waiting locks/advisory locks/long transactions, cleaned 200,000 projects, 200,000 project resources, 200,000 active file rows, 200,000 file branches, 200,000 file transaction refs, 200,000 file transactions, 200,000 file manifests, four object-index snapshots/providers, 800 indexed objects, 796 object links, 200,000 events, and 200,000 transactions, repeated cleanup/vacuum hygiene, and verified zero residual benchmark rows. Immediate follow-up `npm run db:storage:status:strict`, `npm run db:capacity:status:strict`, and `npm run db:locks:status:strict` checks all reported `status: ok`: 38/38 watched tables present, zero critical storage/capacity tables, zero dead tuples, zero unused large indexes, zero project-resource file compaction candidates, and zero waiting/advisory/long locks.
- `db:benchmark:soak` now supports repeated soak series through `--iterations` and `--interval-ms`. A configured PostgreSQL short series was run on 2026-06-20 with `npm run db:benchmark:soak -- --yes --strict --iterations 2 --batches 4 --batch-size 5 --concurrency 2 --min-ops-per-second 100 --min-total-operations 100 --min-series-total-operations 200 --min-worker-count 2 --interval-ms 0 --output-dir artifacts/db-benchmark-soak-series`. It reported `ok`: 2/2 snapshots were ok, total operations were 208, per-snapshot throughput ranged from 213.98 to 643.45 operations/second, every snapshot kept write impact and lock diagnostics `ok`, cleanup residual rows were zero, and `soak-series-latest.json` plus `soak-series-index.jsonl` were written under `artifacts/db-benchmark-soak-series`. Immediate follow-up `npm run db:storage:status:strict`, `npm run db:capacity:status:strict`, and `npm run db:locks:status:strict` checks all reported `status: ok`; storage and capacity still had zero critical tables/indexes, zero unused large indexes, zero project-resource file compaction candidates, and lock pressure remained zero.
- `npm run db:scale:gate -- --yes --strict` was rerun on 2026-06-20 as the unified storage scale gate after the capacity diagnostic addition. It executed 12 child gates successfully: readiness, storage, capacity, conflict-key status, materialization queue status, projection health status, lock status, query-plan status, scheduled maintenance dry-run, 10k-row query-plan probe, 5k-row-per-family retention archive probe, and 100k mixed object/file benchmark soak. The scale-gate summary reported `status: ok`, 12/12 executed checks, zero failed checks, and no findings. Immediate follow-up `npm run db:storage:status:strict` and `npm run db:capacity:status:strict` checks also reported `status: ok`: 38/38 watched tables present, zero critical tables, zero capacity attention tables/indexes, zero unused large indexes, and zero project-resource file compaction candidates.
- `npm run db:scale:snapshot -- --strict --output-dir artifacts/db-scale-snapshots` was run on 2026-06-20 against the configured PostgreSQL database and reported `status: ok`: all 9 lightweight evidence checks executed successfully (`readiness`, `storage`, `capacity`, `conflict-keys`, `materializations`, `projections`, `locks`, `query-plans`, and `maintenance`), zero failed checks, zero attention checks, and zero critical checks. The ignored local artifacts were written under `artifacts/db-scale-snapshots` as a timestamped report, `latest.json`, and `index.jsonl`.
- `npm run db:scale:evidence -- --yes --strict --query-plan-iterations 1 --benchmark-iterations 1 --interval-ms 0 --query-plan-rows 100 --query-plan-min-actual-rows 10 --benchmark-batches 2 --benchmark-batch-size 5 --benchmark-concurrency 2 --min-ops-per-second 1 --min-total-operations 50 --min-series-total-operations 50 --min-worker-count 2 --output-dir artifacts/db-scale-evidence-smoke-fixed` was run on 2026-06-20 against the configured PostgreSQL database and reported `status: ok`: 4/4 child evidence commands executed, pre/post snapshots were `ok`, query-plan status and rollback-scoped probe both checked 37/37 reads with zero attention findings and zero residual probe rows, the benchmark soak wrote 52 mixed object/file operations at 239.07 operations/second, cleanup residual rows were zero, and the unified report was written under `artifacts/db-scale-evidence-smoke-fixed`. This is a real end-to-end smoke of the wrapper, not a multi-hour production-duration dataset.
- `npm run db:query-plans:production-review:probe -- --yes --strict --rows 100 --min-actual-rows 10 --production-min-rows 100 --require-production-sized-queries 1` was run against the configured PostgreSQL database on 2026-06-20 and reported `ok`: 37/37 high-cardinality hot reads were checked, 27 fixture tables were populated inside one transaction, production-review coverage saw 36 fixture production-sized hot reads, the required coverage was satisfied, statistics were restored after rollback, and residual probe rows were zero. This is a rollback-scoped fixture proof for the production-review machinery, not a substitute for a strict review against real production-sized data.
- `db:retention:policy` was added on 2026-06-20 as the read-only long-horizon archive/export policy review. It validates archive-before-delete across the 15 watched retention families, keeps core event and transaction ledgers behind manual archive/replay review, and requires retained archive manifests before non-ledger history families move to enforcement. The root `db:persistence:check` gate now includes `db:retention:policy:test`.
- `npm run db:retention:policy -- --strict` was run on 2026-06-20 against the configured PostgreSQL database and reported `status: ok`: 15/15 watched families are archive-before-delete, 2 core ledger families remain manual review only, 13 non-ledger families are automatic-delete eligible only after an archive manifest exists, and there are zero stale, missing, attention, or critical families.
- `db:retention:archive:probe` was added as the high-cardinality archive/export validation gate. It covers Data Connection operation/sync histories, Agent terminal jobs, Logic run history, and Workflow Lineage tombstones with stale rollback-scoped fixture rows, verifies JSONL probe-row counts through the same archive path operators would use before pruning, rolls back the fixture transaction, and checks residual rows.
- `npm run db:retention:archive:probe -- --yes --strict --rows 5000 --limit 5000` was run against the configured PostgreSQL database on 2026-06-19 and reported `ok`: six representative archive families, 30,000 inserted stale fixture rows, 30,000 exported JSONL probe rows, about 25.7 MB of exported archive data, `archive.status: ok`, zero residual probe rows after rollback, and temporary artifacts cleaned by default (`artifactsKept: false`).
- `npm run db:benchmark:current-schema` was run on 2026-06-14 against the configured database. It wrote 12,000 operations in 626.8982 ms, reporting 19,141.86 operations/second through the benchmark-only current-schema path.
- `npm run db:benchmark -- --batches 3 --batch-size 1000` was rerun after the transaction-manifest baseline rebuild. It wrote 12,000 operations in 624.5228 ms, reporting 19,214.67 operations/second, and cleanup removed all generated benchmark rows.
- `npm run db:benchmark -- --batches 3 --batch-size 1000` was rerun after the APPEND write-path changes. It wrote 12,000 operations in 598.6324 ms, reporting 20,045.69 operations/second.
- Cleanup after that run removed 3,000 projects, 3,000 project resources, 3,000 events, and 3,000 transactions. A final cleanup dry-run reported zero remaining benchmark rows.
- For future service-startup performance validation, recreate the target database from the ordered baseline modules, rerun the default benchmark, record `operationsPerSecond`, then run `npm run db:benchmark:cleanup:dry-run` and cleanup if rows remain.
- For local write-path throughput probing only, `--assume-schema-current` may be used to bypass schema application while still using the same transaction guards and bulk write dispatch helpers.

Still needed:

- multi-hour concurrent lock/contention soak datasets after the million-operation repeatable soak remains green;
- a strict `db:query-plans:production-review` run against representative production data;
- production-duration query-plan evidence collected over longer wall-clock windows through the query-plan evidence series path at production cardinality.

## Current Completion Assessment

Current status: partially complete. The PostgreSQL directory layout is
structurally clear, and the persistence quality gate plus configured PostgreSQL
million-operation soak checks are green as of 2026-06-20. The remaining PostgreSQL work is database-readiness and production
hardening work, not a current repository-wide architecture or
business-capability failure.

What is complete:

- Most domain-specific PostgreSQL writes have dedicated helper ownership.
- Ontology definition projection writes are now in the ontology helper.
- Event and transaction append writes are now in the append helper.
- Generic record and key-value writes are now in the core-store helper.
- Projection checkpoint, lease, and batch flows are now in the projection helper.
- Same-file thin `*WithClient` domain delegators have been removed from the main service.
- Repeated contiguous bulk dispatch branches have been moved out of the main service into a dedicated dispatch helper.
- Single-operation write branches have been moved out of the main service into a dedicated dispatch helper.
- Domain persistence construction has been moved out of the main service into a dedicated wiring helper.
- Domain persistence wiring is covered by `tests/platform_persistence_postgres_domains.test.ts`.
- A dry-run-capable PostgreSQL write-batch benchmark tool exists, includes a benchmark-only current-schema throughput path, supports control-plane 100k/1m generation plus mixed object/file workloads, supports concurrent worker fan-out for contention smoke, reports write-impact estimates for transaction-size review, and is covered by architecture checks.
- The benchmark tool now exposes importable helpers for option parsing, repository-root resolution, profile-aware operation generation, and operation-kind counting; `tests/platform_persistence_postgres_benchmark.test.ts` covers those no-database paths.
- A repeatable benchmark soak runner exists for mixed object/file concurrent writes. It is dry-run by default, runs the current-schema benchmark only with `--yes`, follows with strict lock diagnostics, performs scoped cleanup plus a repeat cleanup/vacuum hygiene pass, verifies zero residual rows, can enforce minimum operation and worker counts, and is covered by offline tests plus architecture checks.
- A unified storage scale gate exists for scheduled proof. It is dry-run by default, composes the strict readiness/status checks with the high-cardinality query-plan probe plus rollback-scoped production-review proof, archive/export probe, and 100k mixed object/file soak only under explicit `--yes`, rejects missing child JSON/status evidence, and has current configured-database evidence showing all 12 child gates green plus post-gate storage and capacity status checks with zero critical tables, zero capacity attention tables/indexes, zero unused large indexes, and zero project-resource file compaction candidates.
- A no-database read-filter coverage gate now protects the query-plan inventory before live `EXPLAIN` checks run.
- A production-duration scale evidence wrapper now exists. It is dry-run by default and, under explicit `--yes`, composes pre/post lightweight snapshots, high-cardinality query-plan evidence series with rollback-scoped production-review proof, and benchmark soak series into one trendable report under `artifacts/db-scale-evidence`.
- A read-only retention diagnostic exists for high-growth history families. It makes stale retention windows and partition pressure visible without mutating data.
- A bounded retention archive/export workflow exists for high-growth history families. It is dry-run by default, exports JSONL plus `manifest.json` only with explicit `--yes`, keeps core ledgers opt-in, and now has a rollback-scoped high-cardinality probe that verifies representative exported probe rows before any pruning workflow is trusted.
- A bounded retention enforcement command exists for high-growth history families. It is not a partitioning system; it gives operators a dry-run-first, explicit `--yes` pruning path with core-ledger opt-in.
- A read-only partition review plan exists for high-growth retention families. It is not a base-schema change by itself; it identifies parent tables that must be rebuilt as range-partitioned parents and emits child partition DDL only when the parent is already partitioned.
- A scheduled maintenance runner now exists for PostgreSQL storage operations. It aggregates storage status, capacity/stale-statistics/index-usage status, materialization queue health, projection checkpoint/lease health, lock/long-transaction pressure, hot query-plan health, bounded retention enforcement, and child-partition maintenance into one dry-run-first command suitable for cron or platform scheduling, while preserving the explicit `--yes`, core-ledger opt-in, and parent-rebuild review guardrails.
- A read-only conflict-key diagnostic exists for narrow idempotency/ref tables. It proves duplicate-submit correctness and timestamp-cursor index readiness without forcing global uniqueness constraints onto partitioned history ledgers.
- Read-only query-plan gates now cover 70 status checks, and high-cardinality query-plan probes cover 51 watched read paths, including project-resource file transaction history, transaction-resolved and branch-resolved manifest views, project-resource file manifest blob-ref lookup, materialization job queue/lease/project/target reads, Data Connection source mirror current-state/checkpoint/run-history reads, mirror schema snapshot history, mirrored dataset current rows, and mirrored dataset row-event history. The high-cardinality probe inserts rollback-scoped rows across 33 watched fixture tables and verifies zero residual rows after rollback when the live schema matches the current baseline.
- The high-cardinality query-plan probe can now include a rollback-scoped production-review pass. That pass evaluates production-review coverage from the known fixture insert counts before rollback, so it can prove the production-review logic against representative hot reads without leaving rows behind or relying on `pg_stat_user_tables` to count uncommitted fixture data.
- Projection compaction now has first-class queue entries for Object Index, Workflow Lineage, Resource Summary, and Global Search. Object Index compaction prunes stale snapshot families without inline route deletes; Workflow Lineage compaction clears current overlay rows only through a proved snapshot cutoff; Resource Summary compaction prunes stale admin-summary snapshots after rebuilds publish a latest snapshot; Global Search rebuild writes snapshot documents in bounded recordset batches, and Global Search compaction prunes stale search-document rows and snapshot metadata after rebuilds publish a latest searchable snapshot.
- The destructive baseline now physically partitions the core event and transaction ledgers by `created_at`, project-resource file transactions by `committed_at`, project-resource file manifests by `transaction_committed_at`, Data Connection operations by `finished_at`, Data Connection sync runs by `started_at`, Data Connection sync snapshots by `finished_at`, Data Connection source mirror runs by `started_at`, Data Connection mirrored dataset row events by `committed_at`, Agent runs by `generated_at`, Agent harness runs by `generated_at`, Agent terminal job history by `terminal_at`, Agent terminal dynamic-node evidence by `terminal_at`, Logic runs by `started_at`, Logic eval runs by `started_at`, and Workflow Lineage tombstone history by `tombstoned_at`. Transaction and history idempotency is preserved by narrow ref tables instead of global uniqueness constraints on partitioned history ledgers; Agent current-state tables, Data Connection source mirror state, Data Connection mirrored dataset current rows, and Workflow Lineage runtime current-state reads stay on active projection tables while retention history routes to partitioned ledgers.
- Data Connection mirror schema review is now part of the base schema. Changed mirror fingerprints are persisted in `platform_data_connection_mirror_schema_reviews` with project/resource, mirror, status, and fingerprint indexes plus FORCE RLS, and the Data Connection service/API can filter, list, approve, or reject those durable review rows. Mirror schema snapshots are persisted separately in `platform_data_connection_mirror_schema_snapshots` as immutable evidence, with source/change and target/fingerprint indexes plus list API coverage.
- Data Connection source mirror current-state, checkpoint, and run-history reads have explicit operational filter contracts for source identity, source instance, mirror/run/checkpoint id, status, mode, target dataset, target object type, and schema digest. PostgreSQL implements those reads with dedicated source/status/mode, checkpoint next-run/expired-lease, and target/schema indexes, and route/service/memory persistence tests cover the same filter shape.
- A read-only lock-pressure diagnostic exists for high-growth persistence tables. It is not a concurrency soak test yet; it makes waiting locks, advisory locks, long transactions, idle-in-transaction sessions, and database timeout settings visible without mutating data or terminating sessions.
- The high-volume paths touched so far preserve set-based writes and bounded chunking.
- Architecture checks currently pass.

What is not complete:

- PostgreSQL core implementation files now live under `core/persistence/postgres`, domain helpers live under `core/persistence/postgres/domains`, and PostgreSQL tests live under `core/persistence/postgres/tests`; finer-grained domain subfolders are still optional follow-up work.
- Multi-hour concurrent write-contention datasets and longer wall-clock production-duration query-plan evidence gathered through `db:scale:evidence` are still pending.

The next persistence slice should likely be a clean-schema real PostgreSQL load benchmark or a smaller domain-subfolder review inside `postgres/`, not another SQL-body split.
