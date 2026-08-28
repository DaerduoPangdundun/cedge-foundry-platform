# 20260710 Architecture Update Log

Date: 2026-07-10
Workspace: `D:\foundry_platform`

## Summary

This update continues the persistence cleanup direction from 2026-07-03: bounded list calls are page primitives, not proof of global completeness.

## Changes Recorded

### Memory proposal paging

- Memory proposal persistence now exposes a cursor-paged `listProposalsPage` contract.
- PostgreSQL memory persistence reads proposal pages from `platform_memory_proposals` with tenant-scoped keyset pagination ordered by `created_at desc, proposal_id desc`.
- Memory test persistence mirrors the same cursor semantics.
- `listMemoryProposals(limit)` now drains proposal pages until the requested limit is satisfied.
- `getMemorySnapshot` now counts proposal statuses from all proposal pages instead of the old fixed 500-proposal window.

### Memory skill paging

- Memory skill persistence already exposed `listSkillsPage`; the public API now exposes that paging contract instead of only returning a whole-list `{ skills }` response.
- Shared memory contracts now include `PlatformMemorySkillCursor`, and `PlatformMemorySkillsResponse` publishes `page.limit` plus `page.nextCursor`.
- `/api/memory/skills` now accepts `limit` and `cursorName` query parameters and calls `memory.listSkillsPage`.
- The platform runtime service and SDK now expose the same Memory skill cursor contract.
- Memory search now scores proposals from drained proposal pages instead of the old fixed 200-proposal window.

### Long Turn Memory ingest job paging

- Memory persistence now exposes cursor-paged `listLongTurnIngestJobsPage` and `listLongTurnIngestJobQueuePointersPage` contracts ordered by `updated_at desc, job_id desc`.
- PostgreSQL memory persistence reads long-turn ingest job pages from `platform_memory_ingest_jobs` and queue pointer pages from `platform_memory_ingest_job_queue` with keyset cursor predicates.
- Memory test persistence mirrors the same cursor semantics.
- Long-turn ingest job listing and metrics now drain all scoped job pages before slicing returned job samples or computing status totals.
- Long-turn ingest job idempotency lookup now scans all scoped job pages, so an older idempotency key cannot be hidden behind the latest 100 jobs.
- Long-turn ingest lease recovery and worker drain now scan cursor-paged job/queue pointer inventories before selecting expired leases or queued work; `limit` only caps the jobs claimed in the current drain.
- Memory tests now cover prior failure modes where metrics missed a stale running job beyond the first 500 jobs, idempotency missed an older job beyond the first 100 jobs, and queue drain missed an older queued job hidden behind newer completed pointers.

### Simulation store list bounds

- Simulation scenario and run list limits now cross the `SimulationStore` boundary instead of stopping at the service layer.
- `PostgresSimulationStore.listScenarios` and `PostgresSimulationStore.listRuns` now apply SQL `limit` clauses with the existing tenant and project filters.
- `MemorySimulationStore` mirrors the same bounded, `updatedAt desc` ordering so the store contract remains consistent across memory and PostgreSQL providers.
- Platform simulation service tests now assert route/service limits are pushed into the store, not only sliced after a full store read.

### Governed write outbox reads

- Governed write outbox retry now uses an exact `getWriteExecutionOutbox(namespace, outboxId, filters)` persistence read instead of scanning the latest 200 visible outbox rows.
- Governed write outbox drain now uses `listWriteExecutionOutboxForDrain(namespace, limit, query)` so eligible status and `nextRetryAt` predicates are pushed into persistence.
- PostgreSQL governed write persistence now queries `platform_governed_write_execution_outbox` by exact `outbox_id` for retry and by `status in ('waiting_executor', 'ready_for_retry')` plus `next_retry_at` for drain.
- Memory test persistence mirrors the same exact and drain-specific outbox reads.
- Service tests now cover the previous failure modes: a ready outbox hidden behind newer blocked rows still drains, and a failed outbox outside the visible page can still be retried by id.

### Project resource tombstones

- Built-in project resource deletion tombstones now use exact `getResource(namespace, projectId, resourceId)` reads for each built-in resource instead of scanning a fixed 500-row deleted-resource page.
- Project resource list and search paths now share the exact tombstone helper, so a long-lived built-in resource deletion cannot be lost behind newer deleted resources.
- Project service tests now cover the prior failure mode with 501 newer deleted-resource tombstones after deleting a built-in resource.

### Data Connection sync artifact lookup

- Data Connection source schema, source preview, and sync preview artifact fallbacks now push `sourceId` or `syncId` into sync snapshot persistence instead of scanning the latest 50 global snapshots.
- Sync snapshot audit persistence now accepts `snapshotId`, `sourceId`, and `syncId` lookup filters.
- PostgreSQL sync snapshot reads now query `platform_data_connection_sync_snapshots` with snapshot/source/sync predicates instead of using the generic project-only payload reader.
- Memory test persistence mirrors the same sync snapshot filter behavior.
- Connector service tests now cover the prior failure mode where a valid Windchill artifact snapshot was hidden behind 60 newer snapshots from other sources.

### Data Connection sync snapshot inventory

- Data Connection audit persistence now exposes cursor-paged `listSyncRunsPage` and `listSyncSnapshotsPage` contracts ordered by `started_at desc, run_id desc` and `finished_at desc, snapshot_id desc`.
- PostgreSQL and memory test persistence both implement the new sync run and sync snapshot page contracts.
- The Data Connection audit facade now drains sync run and sync snapshot pages instead of stopping at a fixed bounded audit page.
- `DataConnectionSyncRunStore` now reads snapshots from the persisted snapshot page only; the dual-source sync-run materialization fallback and fixed-window `listSnapshots` contract were removed.
- `DataConnectionSyncSnapshotsResponse` now requires a shared `page` contract with the stable `{ finishedAt, snapshotId }` next cursor, and `/api/data-connection/snapshots` parses the complete cursor pair.
- `listDataConnectionSyncSnapshots(limit)` uses `listSnapshotsPage` for returned samples and cursor-drained `listAllSnapshots` for `total`.
- Source schema/preview artifact lookups use filtered snapshot pages directly instead of a registry-dependent compatibility read.
- Tests cover equal-finish-time cross-page behavior, all-page totals, HTTP cursor propagation and partial-cursor rejection, filtered artifact reads, and the prior 620-snapshot total failure mode.

### Data Connection sync run product paging

- `DataConnectionSyncRunsResponse` now requires a shared `page` contract with `limit` and the stable `{ startedAt, runId }` next cursor.
- `/api/data-connection/runs` accepts the complete `cursorStartedAt` and `cursorRunId` pair and rejects partial cursors with HTTP 400.
- The sync run service reads `DataConnectionSyncRunStore.listRunsPage` directly and preserves the persistence order `startedAt desc, runId desc`; it no longer over-fetches `limit * 2` records and rebuilds a page in memory.
- The fixed-window `DataConnectionSyncRunStore.listRuns` and `DataConnectionAuditPersistence.listSyncRuns` contracts and their memory/PostgreSQL implementations were removed instead of retained as compatibility paths.
- Sync run paging requires dedicated Data Connection audit persistence. Missing persistence fails explicitly with 503 rather than silently discarding the requested cursor.
- Tests cover a second page across an equal-timestamp tie, full HTTP cursor propagation, partial-cursor rejection, and static rejection of fixed-window compatibility paths.

### Data Connection sync schedule summaries

- Data Connection sync schedule list responses now compute `summary.total`, status counts, due counts, and `nextRunAt` from all scoped schedules instead of the caller display window.
- The `limit` input now only caps the returned `schedules` samples; it no longer truncates scheduler health summary state.
- Sync schedule tests now cover the prior failure mode where 620 paused schedules in the first display window hid a later active due schedule from the summary.

### Data Connection sync schedule product paging

- `DataConnectionSyncSchedulesResponse` now requires a shared `page` contract with `limit` and the stable ascending `{ nextRunAt, scheduleId }` next cursor.
- `/api/data-connection/sync-schedules` accepts the complete `cursorNextRunAt` and `cursorScheduleId` pair and rejects partial cursors with HTTP 400.
- Product samples now come from `DataConnectionSyncScheduleStore.listPage`, while summary and drain state continue to come from cursor-drained `listAll`; exact upsert lookup continues through `get`.
- The fixed-window `DataConnectionSyncScheduleStore.list` and `DataConnectionAuditPersistence.listSyncSchedules` contracts and their memory/PostgreSQL implementations were removed instead of retained as compatibility paths.
- Schedule page, inventory, and exact reads now require dedicated Data Connection audit persistence. Missing persistence fails explicitly with 503 rather than scanning an incomplete 500-record window.
- Tests cover a product next cursor, all-page summary correctness, HTTP cursor propagation and partial-cursor rejection, PostgreSQL keyset reads, and static rejection of fixed-window compatibility paths.

### Data Connection operation history paging

- `DataConnectionOperationsResponse` now requires a shared `page` contract with `limit` and the stable descending `{ finishedAt, operationId }` next cursor.
- `/api/data-connection/operations` accepts the complete `cursorFinishedAt` and `cursorOperationId` pair and rejects partial cursors with HTTP 400.
- The operation service, memory persistence, and PostgreSQL persistence now share the same `finishedAt desc, operationId desc` ordering; the previous service-side `createdAt` reorder was removed.
- The fixed-window `DataConnectionOperationStore.list` and `DataConnectionAuditPersistence.listOperations` contracts and the `operationLimit * 2` over-fetch path were removed instead of retained as compatibility paths.
- PostgreSQL operation paging uses tenant/project predicates, a keyset predicate, `limit + 1`, and publishes `nextCursor` only when another page exists.
- Tests cover equal-finish-time cross-page behavior, HTTP cursor propagation and partial-cursor rejection, PostgreSQL keyset SQL, audit facade paging, and static rejection of fixed-window paths.

### Data Connection source mirror run paging

- `DataConnectionSourceMirrorRunsResponse` now requires a shared `page` contract with the stable descending `{ startedAt, runId }` next cursor.
- `/api/data-connection/source-mirror-runs` accepts `cursorMirrorRunStartedAt` and `cursorMirrorRunId` together and rejects partial cursors with HTTP 400.
- Product samples come from `DataConnectionSourceMirrorStore.listRunsPage`, while status, row, byte, and latest-finish summaries come from cursor-drained `listAllRuns`.
- The fixed-window store and persistence `listSourceMirrorRuns` methods were removed; memory and PostgreSQL now implement the same keyset page contract.
- PostgreSQL pushes the existing operational mirror filters plus the run cursor into SQL and uses `limit + 1` to decide whether to publish `nextCursor`.
- Tests cover equal-start-time second-page behavior, full-inventory summary totals, HTTP cursor propagation, filtered PostgreSQL keyset SQL, and static rejection of fixed-window paths.

### Data Connection writeback proposal queue

- Data Connection writeback proposal list responses now compute queue summary state from all scoped cursor-paged proposals instead of the returned proposal samples.
- Writeback proposal drain now selects runnable approved/retryable proposals from all scoped cursor-paged proposals instead of a fixed `limit * 2` display window.
- Connector service tests now cover the prior failure mode where newer rejected proposals hid an older approved proposal from the outbox drain.

### Dataset Kernel repair inventory

- Dataset Kernel repair inventory now drains all repair dispatch receipts, review lifecycle records, and review external-reference records with cursor pagination before computing storage-kernel status, review docket, lifecycle inventory, external ownership, and backlog.
- The `repairReceiptLimit`/`limit` input now only caps the receipt samples returned in the response; it no longer truncates the state used for repair routing.
- Repair inventory tests now cover the prior failure mode where 25 repair records were reduced to the first 5 display records before status and backlog were calculated.

### Dataset Kernel publish inventory

- Dataset Kernel publish inventory now drains all projection ledger transaction pages before computing publish status, attention counts, read-plan action counts, and repair intents.
- The `publishLimit`/ledger `limit` input now only caps returned `items` samples; it no longer truncates repair planning or governed publish health.
- Governed publish inventory tests now cover the prior failure mode where bad ledger entries beyond the first 5 display items were omitted from repair intents.

### Architecture checks

- Persistence checks now reject fixed-page Memory proposal listing paths.
- Persistence checks now reject Memory snapshot proposal counts that use `listMemoryProposals(appRoot, 500, ...)`.
- Persistence checks now reject Memory search paths that score proposals from `listMemoryProposals(appRoot, 200, ...)`.
- Persistence checks now reject fixed-page Long Turn Memory ingest inventory and fixed-window long-turn worker drain paths.
- PostgreSQL Memory persistence tests now cover long-turn ingest job and queue pointer keyset cursor predicates.
- Persistence checks now reject Simulation scenario/run list paths that fetch every store record before slicing at the service layer.
- Persistence checks now reject governed write outbox retry/drain paths that use fixed latest-row visible-list windows.
- Persistence checks now require governed write PostgreSQL persistence to keep exact outbox and drain-eligible SQL reads.
- Persistence checks now reject built-in project resource tombstone resolution that scans a fixed 500 deleted-resource page.
- PostgreSQL domain tests now include SQL-level evidence for Memory proposal keyset cursor predicates.
- Data Connection audit facade now drains `listMirrorSchemaReviewsPage` for mirror schema review lists instead of using the legacy bounded `listMirrorSchemaReviews` call.
- Data Connection audit facade now drains `listSourceMirrorsPage` for source mirror lists instead of using the legacy bounded `listSourceMirrors` call.
- Data Connection audit facade now drains `listSourceMirrorCheckpointsPage` for source mirror checkpoint lists instead of using the legacy bounded `listSourceMirrorCheckpoints` call.
- Data Connection audit facade now drains `listMirrorSchemaSnapshotsPage` for mirror schema snapshot lists instead of using the legacy bounded `listMirrorSchemaSnapshots` call.
- Data Connection source mirror checkpoint and mirror schema snapshot API responses now publish shared `page.nextCursor` contracts instead of exposing only a `limit`-bounded first page.
- Data Connection service and route layers now accept checkpoint and schema snapshot cursor query pairs and call store page methods instead of bounded list wrappers.
- Data Connection source mirror API responses now publish shared `page.nextCursor` contracts, and the product service calls `listMirrorsPage` instead of the bounded mirror list wrapper.
- Data Connection mirrored dataset row responses now publish shared `page.nextCursor` contracts, and the ordinary rows route uses `listRowsPage` instead of the bounded row list wrapper.
- Memory proposal API responses now publish shared `page.nextCursor` contracts, and the route calls `listProposalsPage` instead of returning an anonymous bounded proposal list.
- The SDK Memory proposal client now accepts proposal cursors and forwards them as route query cursor pairs.
- Memory skill API responses now publish shared `page.nextCursor` contracts, and the route calls `listSkillsPage` instead of returning an anonymous whole-list skill response.
- The SDK Memory skill client now accepts a skill cursor and forwards it as `cursorName`.
- Project Logic draft reuse now reads the existing draft id from the exact project resource metadata instead of scanning a fixed Logic draft page by `resourceId`.
- Persistence checks now reject fixed-page mirror schema review audit lists in `audit_store.ts`.
- Persistence checks now reject fixed-page source mirror audit lists in `audit_store.ts`.
- Persistence checks now reject fixed-page source mirror checkpoint audit lists in `audit_store.ts`.
- Persistence checks now reject fixed-page mirror schema snapshot audit lists in `audit_store.ts`.
- Persistence checks now reject source mirror checkpoint and schema snapshot routes, services, store wrappers, and shared responses that omit the cursor-paged contract.
- Persistence checks now reject source mirror routes, services, store wrappers, and shared responses that omit the cursor-paged product API contract.
- Persistence checks now reject mirrored dataset row routes, services, and shared responses that omit the cursor-paged contract or call the bounded row list wrapper.
- Runtime and shared-contract checks now require Memory proposal route/shared DTO cursor contracts.
- Runtime and shared-contract checks now require Memory skill route/shared DTO cursor contracts.
- Persistence checks now reject Project Logic draft reuse paths that call `logic.listDrafts(500, { resourceId })` instead of using exact project resource metadata.
- Persistence checks now require Simulation scenario/run list limits to be pushed into the `SimulationStore` contract.
- Persistence checks now reject Data Connection sync artifact fallbacks that call `syncRunStore.listSnapshots(scopedRegistry, 50, filters)` without a source or sync lookup key.
- Persistence checks now require PostgreSQL Data Connection sync snapshot artifact lookups to keep `snapshot_id`, `source_id`, and `sync_id` SQL predicates.
- Persistence checks now reject fixed-page Data Connection sync run and sync snapshot audit lists in `audit_store.ts`.
- Persistence checks now require sync snapshot product paging and a single persisted snapshot source, and reject run-materialization or fixed-window compatibility reads.
- Persistence checks now require the Data Connection sync run product API to keep its shared cursor response, route cursor pair, page-only store contract, and stable service ordering.
- Persistence checks now reject reintroduction of fixed-window sync run store/persistence methods and cursor-discarding fallback paths.
- PostgreSQL Data Connection audit tests now cover sync run and sync snapshot keyset cursor predicates.
- Data Connection core checks now reject sync schedule list summaries that are computed from display-limited schedule pages instead of all scoped schedules.
- Persistence checks now reject Data Connection writeback proposal list/drain paths that compute queue state or runnable work from returned proposal samples instead of all scoped cursor-paged proposals.
- Persistence checks now require Data Connection sync schedule product responses, routes, services, stores, and persistence to keep the page/full-inventory/exact-read split.
- Persistence checks now reject reintroduction of fixed-window sync schedule list methods and 500-record lookup or inventory fallbacks.
- Persistence checks now require Data Connection operation history to keep its shared page response, route cursor pair, page-only store contract, and PostgreSQL keyset SQL.
- Persistence checks now reject reintroduction of fixed-window operation methods, `limit * 2` over-fetching, and service-side ordering drift.
- Persistence checks now require source mirror run page/full-inventory separation, route/shared cursors, and PostgreSQL keyset SQL, and reject fixed-window run methods.
- Persistence checks now reject Dataset Kernel repair inventory paths that compute repair state from the caller display limit instead of draining repair record pages.
- Persistence checks now reject Dataset Kernel publish inventory paths that compute publish health or repair intents from a caller display limit instead of draining projection ledger transaction pages.

## Verification Run

The following checks were run during this update:

```powershell
npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_projection_reader.test.ts apps/api/src/core/persistence/platform_dataset_kernel_publish_inventory_projection.test.ts
npx tsx --test apps/api/src/data_connection/connectors/service.test.ts
npx tsx --test apps/api/src/data_connection/writeback/writeback_proposal_store.test.ts
npx tsx --test apps/api/src/data_connection/sync/schedules.test.ts
npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_repair_inventory.test.ts
npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_repair_dispatcher.test.ts apps/api/src/routes/persistence_dataset_kernel_repair_review.test.ts apps/api/src/routes/persistence_dataset_kernel_repair_review_transitions.test.ts
npx tsx --test apps/api/src/memory/memory.test.ts apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_domains.test.ts
npx tsx --test apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_memory.test.ts
npx tsx --test apps/api/src/data_connection/storage/audit_store.test.ts
npx tsx --test apps/api/src/routes/data_connection.test.ts apps/api/src/data_connection/storage/source_mirror_store.test.ts apps/api/src/data_connection/storage/audit_store.test.ts
npx tsx --test apps/api/src/routes/data_connection.test.ts apps/api/src/data_connection/storage/mirror_dataset_store.test.ts
npx tsx --test apps/api/src/routes/data_connection.test.ts apps/api/src/data_connection/storage/source_mirror_store.test.ts
npx tsx --test apps/api/src/memory/memory.test.ts apps/api/src/routes/memory.test.ts
npx tsx --test apps/api/src/platform/simulation/simulation_store.test.ts apps/api/src/platform/simulation/platform_simulation.test.ts
npx tsx --test apps/api/src/platform/simulation/postgres_simulation_store.integration.test.ts
npx tsx --test apps/api/src/actions/write_proposal_service.test.ts apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_write_proposals.test.ts
npx tsx --test apps/api/src/platform/projects/platform_projects.test.ts
npx tsx --test apps/api/src/routes/projects.test.ts
node --test tools/architecture_checks/persistence_checks.test.mjs
npx tsx --test apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_data_connection_audit.test.ts
npm run architecture:check:test
npm run architecture:check
npm --prefix packages/shared run build
npm --prefix packages/sdk run typecheck
npm --prefix apps/api run typecheck
```

Observed result: the listed checks passed at the time this log was written.

Full `npm run architecture:check` now passes after the project resource delete route was brought back onto the shared request DTO boundary, the Memory skill API was moved onto the shared page contract, and Simulation scenario/run list limits were pushed into the store layer.

The PostgreSQL simulation store integration command was also invoked. In this local run it skipped by design because `FOUNDRY_SIMULATION_POSTGRES_TEST=1` and a database URL were not set.

Additional sync snapshot inventory checks run in this pass:

```powershell
npx tsx --test apps/api/src/data_connection/storage/audit_store.test.ts
npx tsx --test apps/api/src/data_connection/connectors/service.test.ts
npx tsx --test apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_data_connection_audit.test.ts
node --test tools/architecture_checks/persistence_checks.test.mjs
```

Observed result for the additional sync snapshot inventory checks: all passed.

Additional sync run product paging checks run on 2026-07-10:

```powershell
npx tsx --test apps/api/src/data_connection/sync/runs.test.ts apps/api/src/data_connection/routes/route_controller.test.ts apps/api/src/routes/data_connection.test.ts
npx tsx --test apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_data_connection_audit.test.ts
node --test --test-isolation=none tools/architecture_checks/persistence_checks.test.mjs
npm --prefix packages/shared run build
npm run typecheck
npm run foundry:typecheck
npm --prefix packages/sdk run typecheck
npm run architecture:check
```

Observed result for the 2026-07-10 sync run paging checks: all passed. The ordinary Node test isolation mode hit a local Windows `spawn EPERM`; the same 123 architecture assertions passed with `--test-isolation=none`.

Additional sync schedule product paging checks run on 2026-07-10:

```powershell
npx tsx --test apps/api/src/data_connection/sync/schedules.test.ts apps/api/src/data_connection/routes/route_controller.test.ts apps/api/src/routes/data_connection.test.ts apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_data_connection_audit.test.ts
node --test --test-isolation=none tools/architecture_checks/persistence_checks.test.mjs
npm --prefix packages/shared run build
npm run typecheck
npm run architecture:check
```

Observed result for the 2026-07-10 sync schedule paging checks: 37 behavior/SQL tests and 124 persistence architecture assertions passed; the full architecture check passed across 3228 TypeScript source files.

Additional operation history paging checks run on 2026-07-10:

```powershell
npx tsx --test apps/api/src/data_connection/operations/operations.test.ts apps/api/src/data_connection/storage/audit_store.test.ts apps/api/src/data_connection/routes/registry_route_model.test.ts apps/api/src/data_connection/routes/route_controller.test.ts apps/api/src/routes/data_connection.test.ts apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_data_connection_audit.test.ts apps/api/src/data_connection/connectors/service.test.ts
node --test --test-isolation=none tools/architecture_checks/persistence_checks.test.mjs
npm --prefix packages/shared run build
npm run typecheck
npm run architecture:check
```

Observed result for the 2026-07-10 operation history paging checks: 71 behavior/SQL tests and 125 persistence architecture assertions passed; the full architecture check passed across 3229 TypeScript source files.

Additional sync snapshot product paging checks run on 2026-07-10:

```powershell
npx tsx --test apps/api/src/data_connection/sync/runs.test.ts apps/api/src/data_connection/connectors/service.test.ts apps/api/src/data_connection/storage/audit_store.test.ts apps/api/src/data_connection/routes/registry_route_model.test.ts apps/api/src/routes/data_connection.test.ts apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_data_connection_audit.test.ts apps/api/src/plugins/windchill_connector.test.ts apps/api/src/presets/core/platform_core_runtime_objects.test.ts
node --test --test-isolation=none tools/architecture_checks/persistence_checks.test.mjs
npm --prefix packages/shared run build
npm run typecheck
npm run architecture:check
```

Observed result for the 2026-07-10 sync snapshot paging checks: 74 behavior/SQL tests and 126 persistence architecture assertions passed; the full architecture check passed across 3229 TypeScript source files.

Additional source mirror run paging checks run on 2026-07-10:

```powershell
npx tsx --test apps/api/src/data_connection/storage/source_mirror_store.test.ts apps/api/src/data_connection/connectors/service.test.ts apps/api/src/routes/data_connection.test.ts apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_data_connection_audit.test.ts apps/api/src/data_connection/storage/audit_store.test.ts
node --test --test-isolation=none tools/architecture_checks/persistence_checks.test.mjs
npm --prefix packages/shared run build
npm run typecheck
npm run architecture:check
```

Observed result for the 2026-07-10 source mirror run paging checks: 73 behavior/SQL tests and 127 persistence architecture assertions passed; the full architecture check passed across 3229 TypeScript source files.

Final combined-worktree quality gate run on 2026-07-10:

```powershell
npm run check
```

Observed result: passed. This included API and Foundry typechecks, the Foundry responsive contract, architecture checks across 3229 TypeScript source files, i18n validation across 12156 base keys and `zh-CN`/`ja-JP`/`de-DE`, and strict business capability validation.

Additional Long Turn Memory ingest checks run in this pass:

```powershell
npx tsx --test apps/api/src/memory/memory.test.ts
npx tsx --test apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_memory.test.ts
node --test tools/architecture_checks/persistence_checks.test.mjs
npm run architecture:check:test
npm run architecture:check
```

Observed result for the additional Long Turn Memory ingest checks: all passed.

Additional source mirror checkpoint contract checks run on 2026-07-10:

```powershell
npx tsx --test apps/api/src/data_connection/storage/source_mirror_store.test.ts apps/api/src/data_connection/sync/source_mirror_worker.test.ts apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_data_connection_audit.test.ts apps/api/src/platform/sql-studio/platform_sql_studio.test.ts
node --test --test-isolation=none tools/architecture_checks/persistence_checks.test.mjs
npm run typecheck
npm run architecture:check
```

Observed result for the 2026-07-10 source mirror checkpoint checks: 56 behavior/SQL tests and 128 persistence architecture assertions passed, and the API typecheck passed. The full architecture scan reached one unrelated error in the concurrently modified `apps/api/src/http/platform_core_route_contributions.ts`: service-backed route wiring was reading `runtime.services` directly instead of using runtime capabilities.

This cut removes the fixed-window source mirror checkpoint compatibility method from the store and persistence contracts. Replay completion now uses the dedicated exact checkpoint read, SQL Studio consumes the cursor-paged checkpoint contract, and missing checkpoint persistence fails explicitly instead of returning a synthetic empty page.

Subsequent runtime capability modernization on 2026-07-10 removed the remaining direct `runtime.services.rateLimits` route dependency. The shared limiter is now declared as the metadata-only `core.rate-limits` capability and resolved through `runtimeCapabilityService` before it is injected into the public Agent Lite route.

```powershell
npx tsx --test apps/api/src/core/runtime/runtime_capabilities.test.ts apps/api/src/platform/agents/platform_agent_lite_public_access.test.ts apps/api/src/routes/agent_lite_public.test.ts
npm run typecheck
npm run architecture:check
```

Observed result: 17 capability and public-route tests passed, the API typecheck passed, and the full architecture boundary check passed across 3229 TypeScript source files.

Additional mirror schema review paging checks run on 2026-07-10:

```powershell
npm --prefix packages/shared run build
npx tsx --test apps/api/src/data_connection/storage/mirror_schema_review_store.test.ts apps/api/src/data_connection/sync/mirror_projection.test.ts apps/api/src/data_connection/connectors/service.test.ts apps/api/src/data_connection/storage/source_mirror_store.test.ts apps/api/src/routes/data_connection.test.ts apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_data_connection_audit.test.ts
npx vitest run apps/foundry-web/src/features/data-connection/shared/dataConnectionClient.test.ts apps/foundry-web/src/features/data-connection/panels/SourceLivePage.test.tsx
node --test --test-isolation=none tools/architecture_checks/persistence_checks.test.mjs
npm run typecheck
npm run architecture:check
npm run check
```

Observed result: 82 backend behavior/SQL tests, 27 frontend tests, and 129 persistence architecture assertions passed; the shared build and the complete quality gate also passed. The final gate covered API and Foundry typechecks, the responsive contract, architecture checks across 3229 TypeScript source files, i18n validation across 12156 base keys and `zh-CN`/`ja-JP`/`de-DE`, and strict business capability validation.

The mirror schema review product contract now publishes the shared `requestedAt + reviewId` cursor, the route rejects partial cursor pairs, and the service separates the returned page from the full scoped summary inventory. The store and persistence layers no longer expose fixed-window review lists, while mirrored dataset governance performs its approved-review existence check through the dedicated page query.

## Follow-up Watch List

- Long Turn Memory ingest job list, metrics, idempotency, lease recovery, and worker drain no longer use fixed job or queue-pointer windows; continue scanning adjacent Memory job/worker paths for bounded compatibility wrappers that still imply queue completeness.
- Data Connection audit facade no longer uses the legacy bounded list calls for record types that already have dedicated page APIs: sync runs, sync snapshots, sync schedules, source mirrors, source mirror checkpoints, mirror schema snapshots, and mirror schema reviews.
- Data Connection operation history, sync run, sync snapshot, sync schedule, source mirror, source mirror run, source mirror checkpoint, mirror schema snapshot, and mirrored dataset row product APIs now have cursor-paged response contracts; continue scanning adjacent Data Connection read paths for bounded compatibility wrappers that now have projection or cursor-paged replacements.
- Continue scanning registry, resolver, current-state, active-view, search, and simulation read-model paths for bounded compatibility wrappers that still imply global completeness.
