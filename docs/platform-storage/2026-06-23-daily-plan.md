# Platform Storage Daily Plan - 2026-06-23

Date: 2026-06-23

Starting checkpoint: `ca44fdaaa refactor: centralize project file append confirmations`

## Current Read

The 2026-06-22 push moved the platform materially closer to a Palantir-style
storage model. The shared `PlatformDatasetKernel` vocabulary now exists, the
kernel is split into small architecture-bounded modules, and major product
surfaces increasingly read and write through the same DatasetKernel projection
ledger, active-view reader, row-event, schema-governance, and lineage contracts.

The platform is now roughly past the "shared language" phase and into the
"shared enforcement boundary" phase. The useful work for 2026-06-23 is not to
grow the catalog or add more kernel bulk. It is to remove remaining product
modules that still know too much about primitive persistence, and make
DatasetKernel / MirrorKernel the default storage boundary for writes, reads,
inventory, and governance.

## 2026-06-23 Priorities

1. Finish append-and-confirm convergence for production write paths.
   - Keep product modules off direct projection-ledger append calls unless the
     direct append is itself the low-level DatasetKernel ledger implementation.
   - Preserve existing idempotency semantics where projection workers already
     tolerate duplicate transaction ids.
   - Prefer one shared append boundary that returns the confirmed active view.
2. Keep the kernel thin and architected.
   - Do not expand catalog modules as a dumping ground for product behavior.
   - Keep public DatasetKernel and MirrorKernel surfaces as barrels/facades.
   - Keep production and test files under the 1200-line architecture budget.
3. Move remaining current-view reads behind kernel readers.
   - Product services should ask for DatasetKernel active views, inventories,
     and primitive counts through shared helpers rather than listing primitive
     records directly.
   - Tests may inspect primitive records when proving the ledger itself, but
     product runtime code should not.
4. Strengthen database-style guarantees.
   - Treat dataset transactions, row events, active views, lineage contracts,
     and schema governance as one database design, not response decoration.
   - Make confirmation, idempotency, and scope handling explicit at the kernel
     boundary.
5. Keep proof close to the slice.
   - Run focused service tests for every migrated product path.
   - Run architecture tests after changing allowed storage boundaries.
   - Use typecheck and `git diff --check` before committing.

## First Engineering Slice

Continue the append-and-confirm cleanup from Project Resource Files into Data
Connection sync mirror projection:

- `apps/api/src/data_connection/sync/mirror_projection.ts`
- `packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
- preserve duplicate transaction idempotency
- route successful mirrored row-event publication through
  `appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView(...)`
- keep source mirror checkpoint draining on the shared DatasetKernel
  confirmation path

Done means source mirror checkpoint draining no longer directly appends the
DatasetKernel primitive ledger from the projection module, while still treating
duplicate projection transactions as already-materialized work.

## Progress

- Started the 2026-06-23 storage log from checkpoint
  `ca44fdaaa refactor: centralize project file append confirmations`.
- Moved Data Connection sync mirror projection ledger writes onto the same
  append-and-confirm helper while preserving duplicate transaction idempotency.
  Source mirror checkpoint draining now publishes mirrored row events through
  the shared DatasetKernel confirmation path instead of directly appending the
  primitive ledger from the projection module.
- Added an explicit DatasetKernel atomic batch-write helper for product stores
  that must commit business records, audit events, and kernel projection ledger
  primitives in one `writeBatch`. Agent run history and Logic run/eval history
  now use that named batch boundary instead of importing the generic ledger
  write-operation helper directly.
- Moved duplicate projection transaction idempotency into the DatasetKernel
  projection ledger boundary. Data Connection sync mirror projection now uses a
  named append-once-and-confirm helper instead of computing the ledger
  transaction id and parsing conflict error text in the product module.
- Moved projection-ledger timestamp selection into the DatasetKernel boundary.
  Append-and-confirm product surfaces now pass tenant/actor scope only, while
  the ledger derives `createdAt` from an explicit override, the DatasetKernel
  transaction `committedAt`, or the projection `generatedAt`.
- Finished removing redundant projection-ledger `createdAt` overrides from
  append-confirm and atomic batch product callers. Data Connection sync mirror,
  Foundry Config projection, Object Index, Asset Graph, Agent run history, and
  Logic run/eval history now rely on the DatasetKernel ledger's timestamp
  derivation instead of restating provider-specific commit times.
- Added a DatasetKernel dataset-ref active-view reader and moved product
  current-view reads onto it. Asset Graph, Workflow Lineage, Agent run history,
  Logic run history, Data Connection mirror rows, Object Index, Project Resource
  Files, Ontology routes, and runtime Global Search diagnostics now pass a
  dataset reference into the kernel boundary instead of hand-building
  `active_view` primitive queries with `datasetId`.
- Moved runtime DatasetKernel primitive inventory assembly into the projection
  ledger boundary. Runtime summary now asks for a kernel primitive runtime
  inventory instead of owning the primitive list and separately reading counts
  plus active-view inventory.
- Added a thin DatasetKernel projection writer boundary for product write
  paths. Product stores and workers now publish write projections through
  `publishPlatformDatasetKernelProjection(...)` / `publishPlatformDatasetKernelProjectionOnce(...)`,
  while the ledger append helpers stay behind the core persistence boundary.
  The writer is budgeted as a small facade so this does not grow the kernel.
- Moved Agent and Logic atomic batch write operations behind the same projection
  writer boundary. Product batch writes now request
  `platformDatasetKernelProjectionPublishWriteOperations(...)` instead of
  importing the ledger atomic-write helper directly.
- Added a matching thin DatasetKernel projection reader boundary for product
  active-view and runtime inventory reads. Product services and runtime summary
  now import `readPlatformDatasetKernelDatasetActiveView(...)` and primitive
  runtime inventory helpers from the reader facade, leaving primitive record
  listing and raw active-view lookup inside the projection ledger module.
- Narrowed the API persistence barrel so it exports the DatasetKernel projection
  reader and writer boundaries instead of re-exporting the raw projection
  ledger module. Low-level primitive record listing, raw active-view lookup,
  and ledger append helpers are no longer part of the broad persistence public
  surface.
- Added a DatasetKernel projection test-support boundary so product and worker
  tests inspect projection ledger evidence through one test helper instead of
  importing the raw projection ledger module directly. The raw ledger test
  remains the only test that reaches into the ledger module itself.
- Removed read-time DatasetKernel write projections from Asset Graph latest
  snapshot and visibility filtering responses. Asset Graph read surfaces now
  carry confirmed active-view/read-model metadata only; new DatasetKernel write
  projections remain reserved for materialization/persist paths that publish
  through the projection writer.
- Moved Data Connection mirror read-surface metadata ownership into MirrorKernel.
  The mirror dataset store now asks
  `platformMirrorKernelDataConnectionReadSurfaceMetadata(...)` for the
  StorageKernel read-surface contract instead of hard-coding surface ids,
  reader ids, and read-surface metadata in the product store.
- Split Global Search read-surface metadata out of the PlatformCore runtime
  monolith. The runtime system now calls a dedicated
  `global_search_storage.ts` helper for the StorageKernel read-surface contract,
  dropping the main runtime file back under the architecture budget with more
  room for future storage work.
- Moved Project Resource File read-surface metadata ownership into DatasetKernel.
  The API project model now calls
  `platformDatasetKernelProjectResourceFileStorageMetadata(...)` from the
  public DatasetKernel barrel, and the old API-side `platform_project_storage`
  helper has been removed.
- Moved Asset Graph read-surface metadata ownership into DatasetKernel. Asset
  Graph runtime, builder, query, lineage, and impact paths now call
  `platformDatasetKernelAssetGraphStorageMetadata(...)` from the public
  DatasetKernel barrel, and the old API-side asset graph storage helper has
  been removed.
- Moved Workflow Lineage read-surface metadata ownership into DatasetKernel.
  Lineage graph and relationship responses now call
  `platformDatasetKernelWorkflowLineageStorageMetadata(...)` from the public
  DatasetKernel barrel, and the old API-side workflow lineage storage helper
  has been removed.
- Moved Object Query read-surface metadata ownership into DatasetKernel. Object
  source queries and persisted Object Index projection reads now call
  `platformDatasetKernelObjectQueryStorageMetadata(...)` from the public
  DatasetKernel barrel instead of constructing the StorageKernel read-surface
  contract in the API object query helper.
- Moved Ontology read-surface metadata ownership into DatasetKernel. Registry,
  object-type, object-types, and links projection responses now call
  `platformDatasetKernelOntologyStorageMetadata(...)` from the public
  DatasetKernel barrel, and the old API-side ontology registry storage helper
  has been removed.
- Moved Global Search read-surface metadata ownership into DatasetKernel.
  Runtime fallback and persisted search-result responses now call
  `platformDatasetKernelGlobalSearchStorageMetadata(...)` from the public
  DatasetKernel barrel, and the temporary API-side Global Search storage helper
  has been removed.
- Moved Platform Application read-surface metadata ownership into
  DatasetKernel. Application catalog and detail responses now call
  `platformDatasetKernelApplicationStorageMetadata(...)` from the public
  DatasetKernel barrel, and the old API-side application storage helper has
  been removed.
- Moved Vector Store search read-surface metadata ownership into DatasetKernel.
  Vector search responses now call
  `platformDatasetKernelVectorStoreStorageMetadata(...)` from the public
  DatasetKernel barrel, and the old API-side vector store storage helper has
  been removed.
- Tightened DatasetKernel projection test architecture. Product and worker
  tests now seed and inspect projection evidence through explicit
  `...ProjectionTest...` facade names from
  `platform_dataset_kernel_projection_test_support.ts`, while the raw
  projection ledger helper names stay confined to the ledger implementation and
  its own low-level test.
- Moved Asset Graph confirmed active-view envelope merging into DatasetKernel.
  The API runtime now calls `platformDatasetKernelAssetGraphWithActiveView(...)`
  instead of hand-building matching `kernel.activeView` and
  `storage.activeView` payloads beside the product read path.
- Reused the same DatasetKernel Asset Graph active-view helper across query,
  lineage, impact, and visibility read surfaces. Those product modules now
  build their read-model response first and delegate active-view attachment to
  `platformDatasetKernelAssetGraphWithActiveView(...)`.
- Moved Data Connection mirror active-view envelope merging into MirrorKernel.
  Mirror row write, row read, and governed dataset query responses now call
  `platformMirrorKernelDataConnectionWithActiveView(...)` so
  `kernel.activeView` and `storage.activeView` stay attached by the mirror
  provider boundary instead of the API store.
- Moved Workflow Lineage relationship active-view envelope merging into
  DatasetKernel. Relationship list and query responses now call
  `platformDatasetKernelWorkflowLineageWithActiveView(...)` after constructing
  their read model, keeping `kernel.activeView` and `storage.activeView`
  attachment inside the workflow-lineage provider boundary.
- Moved Ontology projection active-view envelope merging into DatasetKernel.
  Registry, object-types, object-type, and links route models now call
  `platformDatasetKernelOntologyWithActiveView(...)`; the route layer no longer
  owns the fallback kernel read-model or storage active-view attachment.
- Moved persisted Object Index query active-view envelope merging into
  DatasetKernel. Indexed object queries now call
  `platformDatasetKernelObjectQueryWithActiveView(...)` so confirmed active
  views attach to both query kernel metadata and storage read-surface metadata
  through one provider helper.
- Moved Project Resource File confirmed active-view envelope merging into
  DatasetKernel. Resource file list and compaction responses now build their
  domain response first and call
  `platformDatasetKernelProjectResourceFileWithActiveView(...)` so confirmed
  active views attach through the project-resource provider boundary instead
  of API model spread logic.
- Moved Project Resource File write projection publication onto the
  DatasetKernel atomic batch helper. Resource create, archive/delete, append,
  and compaction paths now commit project/resource-file records, audit events,
  and DatasetKernel projection primitives in one `writeBatch`, then derive the
  publish receipt through the projection writer boundary instead of calling the
  standalone projection publisher after the business write.
- Moved Data Connection mirror row writes onto the DatasetKernel atomic batch
  helper. The mirror store now projects the post-write current-row view before
  committing, then writes mirrored row events and DatasetKernel projection
  primitives in one batch while preserving mirrored-row `firstSeenAt`
  semantics from the persistence layer.
- Moved Foundry Config ontology projection rebuilds onto the DatasetKernel
  atomic batch helper. Ontology projection replace operations, rebuild audit
  events, and DatasetKernel projection primitives now commit together, while
  the rebuild result reads the confirmed active view through the projection
  reader boundary.
- Moved Data Connection sync mirror projection draining onto the DatasetKernel
  atomic batch helper. Source mirror records, checkpoints, governed mirrored
  row events, ontology projection rows, and DatasetKernel projection primitives
  now commit in one batch after the sync worker precomputes the post-write
  current-row view with the same MirrorKernel row projection helper used by
  direct mirror row writes.
- Added DatasetKernel optional metric-domain blockers. Transaction
  `metrics.fileCount` and `metrics.byteCount`, plus active-view `fileCount`,
  remain optional, but any present value now has to be a non-negative integer
  before the projection plan can pass. This keeps provider statistics as
  database-style CHECK constraints at the kernel boundary instead of trusting
  TypeScript shapes.
- Added DatasetKernel source-run identity blockers. Dataset transactions and
  row events now need a source `runId` before a projection plan can pass,
  making the replay/checkpoint boundary explicit in the same source identity
  contract that already covers provider, source system, and source id. Project
  Resource Files, Object Index, Global Search, and Ontology projection write
  projections now carry the transaction snapshot id as that run identity.
- Added DatasetKernel primitive-identity blockers. Dataset transactions and row
  events now need the current kernel version plus the correct primitive table
  id and record id, while active views need their active-view primitive table id
  and record id. This makes the projection plan reject malformed primitive rows
  at the same boundary that already validates dataset ids, source ids, and
  transaction foreign keys.
- Extended primitive-identity blockers to schema governance and lineage
  contracts. Projection plans now reject schema-governance and lineage
  primitives without the correct primitive table id and record id, and the new
  schema-governance check lives in its own split contract test so the main
  transaction projection suite stays inside the 1200-line architecture budget.
- Tightened governed schema-governance primitive identity. Transaction and row
  event schema-governance attachments now also need the schema-governance
  primitive table id and record id when their digest participates in the
  projection plan, so provider-level governed primitives cannot bypass the same
  database-style identity checks as the top-level schema-governance row.
- Tightened governed lineage primitive identity. Transaction and row-event
  lineage attachments now also need the lineage-contract primitive table id and
  record id when present, so provider-level lineage metadata cannot bypass the
  same database-style identity checks as the top-level projection lineage
  contract.
- Added lineage reference identity blockers. Projection lineage upstream refs
  now need provider, source id, source system, and run id, while downstream refs
  need dataset ids. This makes lineage contracts directly indexable at the
  kernel boundary instead of relying only on later source-coverage checks.
- Added lineage reference uniqueness blockers. Projection lineage contracts now
  reject duplicate upstream source refs and duplicate downstream dataset refs,
  keeping lineage closer to a relation table with stable composite keys rather
  than an evidence bag that can silently carry repeated edges.
- Added evidence value blockers for top-level schema-governance and lineage
  contracts. Evidence arrays now reject blank entries and duplicate evidence
  values, making governance and lineage proof sets auditable instead of merely
  non-empty.
- Moved projection publish result active-view envelope merging into the
  DatasetKernel projection writer boundary. Workflow Lineage rebuilds,
  materialization results, Foundry Config ontology projection rebuilds, and
  Object Index rebuilds now call
  `platformDatasetKernelProjectionResultWithActiveView(...)` instead of
  spreading `projectionLedger.activeView` in product modules.
- Added Project Resource File schema-governance projection to DatasetKernel.
  Project file active views now carry a stable schema digest, read models carry
  `schemaGovernance`, and file write projections attach the same governance
  primitive to transactions, row events, active views, and projection plans.
  This moves project files closer to a database-style dataset contract instead
  of treating them as opaque blob metadata.
- Added Object Index schema-governance projection to DatasetKernel. Object
  index rebuilds now derive a schema digest from indexed object-type coverage
  and attach the same governance primitive to index transactions, row events,
  active views, and projection plans.
- Added Global Search schema-governance projection to DatasetKernel. Global
  search rebuilds now derive a schema digest from indexed document kind and
  resource-type coverage and attach the same governance primitive to search
  transactions, row events, active views, and projection plans.
- Added Asset Graph schema-governance projection to DatasetKernel. Asset graph
  snapshots now derive a schema digest from node and edge shape coverage and
  attach the same governance primitive to graph transactions, row events,
  active views, and projection plans.
- Added Execution History schema-governance projection to DatasetKernel. Logic
  function runs, Logic eval runs, and Agent runs now derive schema digests from
  their stable row-event column shapes and attach the same governance primitive
  to execution-history transactions, row events, active views, and projection
  plans.
- Added Workflow Lineage schema-governance projection to DatasetKernel.
  Relationship rebuilds now derive schema digests from relationship and
  removed-edge row shapes and attach the same governance primitive to workflow
  lineage transactions, row events, active views, and projection plans.
- Added Ontology Projection schema-governance projection to DatasetKernel.
  Foundry Config ontology rebuilds now derive schema digests from definition
  type and resource-type coverage and attach the same governance primitive to
  ontology transactions, row events, active views, and projection plans.
- Added a DatasetKernel write-projection schema-governance coverage guard.
  Provider architecture tests now discover every `platformDatasetKernelWriteProjection*`
  export, compare it against a matrix, and require each write projection to
  attach schema governance to both the dataset transaction and projection plan.
  Ontology Projection is now part of the provider module and line-budget
  architecture lists, so future provider drift is caught as a kernel rule.
- Added DatasetKernel transaction projection schema-governance loop blockers.
  Transaction projection plans now block governed writes when the plan
  governance digest is missing or when transaction, row-event, or active-view
  schema digests diverge from the projection plan. This moves schema governance
  from provider convention into a runtime database-style write invariant.
- Added DatasetKernel projection-ledger blocked-plan enforcement. Projection
  ledger write operations and append paths now reject blocked write projections
  before any transaction, row-event, active-view, schema-governance, or lineage
  primitive is materialized.
- Added DatasetKernel transaction projection lineage loop blockers. Projection
  plans now block writes whose lineage contract does not include the
  transaction dataset downstream, making lineage part of the write invariant
  rather than response decoration.
- Added a DatasetKernel write-projection lineage coverage guard. Contract tests
  now instantiate every current write projection and assert the projection is
  ready with lineage downstream closed over its active-view dataset, while
  provider architecture tests require new write projections to stay on the
  lineage contract path.
- Tightened DatasetKernel lineage completeness blockers. Transaction projection
  plans now block writes whose lineage has no upstream source or no evidence,
  so the lineage contract records both where the dataset came from and the
  proof chain behind the active view.
- Added DatasetKernel active-view commit cursor blockers. Transaction
  projection plans now require the active view's `transactionCommittedAt` to
  exist and match the dataset transaction's committed timestamp, so current
  views cannot point at the right transaction id with a stale commit cursor.
- Added DatasetKernel row-event commit cursor blockers. Transaction projection
  plans now block row events whose `committedAt` is later than the dataset
  transaction commit timestamp, keeping the event log inside the transaction
  time boundary.
- Added DatasetKernel active-view generation time blockers. Transaction
  projection plans now block active views generated before the dataset
  transaction committed, so a current view cannot predate the transaction it
  claims to materialize.
- Added DatasetKernel projection-plan generation time blockers. Transaction
  projection plans now block plans generated before their active view, keeping
  projection-plan time ordered after active-view materialization.
- Added DatasetKernel schema-governance evidence blockers. Governed
  transaction projection plans now require schema governance to carry evidence,
  so schema contracts need an auditable proof chain instead of only a digest.
- Added DatasetKernel schema-governance primitive evidence blockers. Governed
  transaction projection plans now require the dataset transaction and every
  governed row event with the plan schema digest to carry schema evidence,
  closing the audit proof chain across all governed primitives.
- Added DatasetKernel row-event lineage source blockers. Transaction projection
  plans with explicit lineage now require upstream lineage to cover every row
  event source identity, preventing an active view from claiming one upstream
  source while materializing row events from another source.
- Added DatasetKernel transaction commit-order blockers. Transaction projection
  plans now reject transactions whose `createdAt` is later than `committedAt`,
  keeping the dataset transaction log ordered before downstream row-event and
  active-view materialization.
- Added DatasetKernel transaction-source lineage blockers. Transaction
  projection plans now require lineage upstream to cover the dataset
  transaction source as well as row-event sources, and the default projection
  lineage merges transaction lineage with row-event lineage before publishing
  the read model.
- Split DatasetKernel transaction projection contract tests by responsibility.
  Core blocker behavior stays in `transaction_projection.test.ts`, while
  provider write-projection coverage moved to
  `transaction_projection_providers.test.ts`, bringing the blocker contract
  file back under the 1200-line architecture budget with room for future
  database-style invariants.
- Added DatasetKernel row-event transaction-window blockers. Row events now
  must commit no earlier than the dataset transaction `createdAt` and no later
  than the transaction `committedAt`, making event materialization live inside
  the transaction's lifecycle window.
- Added DatasetKernel duplicate row-event blockers. Transaction projection
  plans now reject duplicate row-event ids inside one dataset transaction, and
  the split provider projection contract file is now included in the
  architecture test line-budget registry.
- Added DatasetKernel duplicate row-id blockers. Transaction projection plans
  now reject multiple row events for the same row id inside one dataset
  transaction, keeping current-view materialization deterministic until the
  kernel explicitly supports ordered multi-event row mutation.
- Added DatasetKernel active-view row-count blockers. Transaction projection
  plans now require active views to carry a materialized `rowCount`, keeping
  current-view reads accountable even when append, delete, or compaction
  semantics make row-event counts different from active rows. Project Resource
  File active views now expose `rowCount` alongside `fileCount`.
- Added DatasetKernel active-view content-digest blockers. Transaction
  projection plans now require active views to carry a stable content digest, so
  current-view reads have both materialized row counts and a deterministic
  content fingerprint. Project Resource, Data Connection mirror, Object Index,
  and Global Search active-view builders now publish deterministic digests
  through their provider boundary.
- Added DatasetKernel row-event content-digest blockers. Transaction projection
  plans now reject row events without a content digest, making replayable row
  mutations carry the same deterministic identity as active views. Object
  Index, Global Search, Workflow Lineage, and Ontology Projection row-event
  builders now publish provider-owned content fingerprints, and contract tests
  use a shared Project Resource row-event helper so every valid test event
  carries a digest.
- Added DatasetKernel transaction row-count metric blockers. Transaction
  projection plans now reject dataset transactions that do not declare
  `metrics.rowCount`, making the transaction ledger account for row volume
  before row events and active views are materialized. This keeps the invariant
  thin: providers own how row volume maps to snapshot, append, delete, or
  tombstone semantics, while the kernel requires the ledger metric to exist.
- Added DatasetKernel transaction row-count mismatch blockers. Transaction
  projection plans now reject ledgers whose `metrics.rowCount` differs from the
  projected row-event count, keeping transaction row-volume claims aligned with
  the event log while active-view row counts remain free to represent current
  materialized rows. The transaction metrics blocker tests now live in
  `transaction_projection_metrics.test.ts` so the core projection contract file
  stays under the architecture line budget.
- Added DatasetKernel transaction lifecycle-start blockers. Transaction
  projection plans now reject dataset transactions without `createdAt`, so every
  ledger entry has both a lifecycle start and a commit timestamp before row
  events and active views can materialize. Providers that only expose snapshot
  commit time now publish that timestamp as the conservative transaction start,
  while Data Connection mirror writes derive `createdAt` from the earliest
  mirrored row event.
- Added DatasetKernel transaction source-system blockers. Transaction
  projection plans now reject dataset transactions whose source lacks
  `sourceSystem`, making source identity explicit at the ledger boundary rather
  than relying on provider ids alone. Project Resource file transactions and
  compactions now publish `project_resource_files` as their source system, and
  the source-identity blocker test lives in `transaction_projection_source.test.ts`
  to keep the core projection contract file under budget.
- Added DatasetKernel row-event source-system blockers. Transaction projection
  plans now reject row events whose source lacks `sourceSystem`, so row-level
  mutations carry the same explicit source identity required on the transaction
  ledger. Object Index row events now default missing source systems to
  `platform_object_index`, and the source contract test covers both transaction
  and row-event source identity.
- Added DatasetKernel row-event source-primary-key blockers. Transaction
  projection plans now reject row events without `sourcePrimaryKey`, so replayed
  row mutations identify both the source system and the source-side record key.
  Object Index and Global Search row-event builders now derive stable fallback
  primary keys from object/document identity, and Project Resource contract
  helpers default row-event primary keys from `rowId`.
- Added DatasetKernel transaction actor blockers. Transaction projection plans
  now reject dataset transactions without `actor`, making every ledger entry
  carry the submitting user or system identity. Product-backed transactions keep
  their existing operator when present, while system projections now publish
  explicit `system:*` actors per provider. The audit blocker lives in
  `transaction_projection_audit.test.ts` to keep source, metric, and core
  projection tests separated.

## Verification

- First 2026-06-23 slice passed:
  - `npx tsx --test apps/api/src/data_connection/sync/mirror_projection.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Atomic batch-write slice passed:
  - `npx tsx --test apps/api/src/platform/agents/platform_agent_run_store.test.ts apps/api/src/platform/logic/platform_logic_storage.test.ts apps/api/src/core/persistence/platform_dataset_kernel_projection_ledger.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel idempotent projection append slice passed:
  - `npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_projection_ledger.test.ts apps/api/src/data_connection/sync/mirror_projection.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel projection timestamp slice passed:
  - `npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_projection_ledger.test.ts apps/api/src/core/persistence/platform_materialization_worker.test.ts apps/api/src/data_connection/storage/mirror_dataset_store.test.ts apps/api/src/platform/projects/platform_projects.test.ts apps/api/src/workflow_lineage/workflow_lineage_service.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Product ledger timestamp override cleanup passed:
  - `npx tsx --test apps/api/src/data_connection/sync/mirror_projection.test.ts apps/api/src/platform/foundry-config/foundry_config_ontology_projection.test.ts apps/api/src/platform/objects/platform_object_index.test.ts apps/api/src/asset_graph/platform_asset_graph_service.test.ts apps/api/src/platform/agents/platform_agent_run_store.test.ts apps/api/src/platform/logic/platform_logic_storage.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel dataset active-view reader slice passed:
  - `npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_projection_ledger.test.ts apps/api/src/asset_graph/platform_asset_graph_service.test.ts apps/api/src/workflow_lineage/workflow_lineage_service.test.ts apps/api/src/platform/agents/platform_agent_run_store.test.ts apps/api/src/platform/logic/platform_logic_storage.test.ts apps/api/src/data_connection/storage/mirror_dataset_store.test.ts apps/api/src/platform/objects/platform_object_index.test.ts apps/api/src/platform/projects/platform_projects.test.ts apps/api/src/routes/ontology.test.ts apps/api/src/presets/core/platform_core_runtime_system/global_search.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel primitive runtime inventory slice passed:
  - `npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_projection_ledger.test.ts apps/api/src/presets/core/platform_core_runtime_system/runtime_summary.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel projection writer boundary slice passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsx --test apps/api/src/core/persistence/platform_materialization_worker.test.ts apps/api/src/platform/foundry-config/foundry_config_ontology_projection.test.ts apps/api/src/workflow_lineage/workflow_lineage_service.test.ts apps/api/src/platform/objects/platform_object_index.test.ts apps/api/src/asset_graph/platform_asset_graph_service.test.ts apps/api/src/platform/projects/platform_projects.test.ts apps/api/src/data_connection/sync/mirror_projection.test.ts apps/api/src/data_connection/storage/mirror_dataset_store.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel projection writer atomic batch slice passed:
  - `npx tsx --test apps/api/src/platform/agents/platform_agent_run_store.test.ts apps/api/src/platform/logic/platform_logic_storage.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel projection reader boundary slice passed:
  - `npx tsx --test apps/api/src/asset_graph/platform_asset_graph_service.test.ts apps/api/src/workflow_lineage/workflow_lineage_service.test.ts apps/api/src/presets/core/platform_core_runtime_system/runtime_summary.test.ts apps/api/src/presets/core/platform_core_runtime_system/global_search.test.ts apps/api/src/routes/ontology.test.ts apps/api/src/data_connection/storage/mirror_dataset_store.test.ts apps/api/src/platform/objects/platform_object_index.test.ts apps/api/src/platform/projects/platform_projects.test.ts apps/api/src/platform/agents/platform_agent_run_store.test.ts apps/api/src/platform/logic/platform_logic_storage.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel persistence public-surface narrowing slice passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/public_surfaces.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel projection test-support boundary slice passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/public_surfaces.test.ts apps/api/src/platform/agents/platform_agent_run_store.test.ts apps/api/src/platform/logic/platform_logic_storage.test.ts apps/api/src/asset_graph/platform_asset_graph_service.test.ts apps/api/src/workflow_lineage/workflow_lineage_service.test.ts apps/api/src/data_connection/storage/mirror_dataset_store.test.ts apps/api/src/platform/objects/platform_object_index.test.ts apps/api/src/platform/projects/platform_projects.test.ts apps/api/src/platform/foundry-config/foundry_config_ontology_projection.test.ts apps/api/src/routes/ontology.test.ts apps/api/src/presets/core/platform_core_runtime_system/global_search.test.ts apps/api/src/presets/core/platform_core_runtime_system/runtime_summary.test.ts apps/api/src/core/persistence/platform_materialization_worker.test.ts apps/api/src/data_connection/sync/mirror_projection.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Asset Graph read-surface writeProjection cleanup slice passed:
  - `npx tsx --test apps/api/src/asset_graph/platform_asset_graph_service.test.ts apps/api/src/platform/assets/platform_asset_graph_visibility.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- MirrorKernel Data Connection read-surface ownership slice passed:
  - `npx tsx --test packages/shared/src/platform_mirror_kernel_architecture.test.ts apps/api/src/data_connection/storage/mirror_dataset_store.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Global Search read-surface storage split passed:
  - `npx tsx --test apps/api/src/presets/core/platform_core_runtime_system/global_search.test.ts packages/shared/src/platform_dataset_kernel_architecture/product_boundaries.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Project Resource File DatasetKernel read-surface ownership slice passed:
  - `npx tsx --test apps/api/src/platform/projects/platform_project_model.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/product_boundaries.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Asset Graph DatasetKernel read-surface ownership slice passed:
  - `npx tsx --test apps/api/src/asset_graph/platform_asset_graph_service.test.ts apps/api/src/asset_graph/platform_asset_graph_kernel.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/product_boundaries.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Workflow Lineage DatasetKernel read-surface ownership slice passed:
  - `npx tsx --test apps/api/src/workflow_lineage/workflow_lineage_service.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/product_boundaries.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Object Query DatasetKernel read-surface ownership slice passed:
  - `npx tsx --test apps/api/src/platform/objects/platform_object_index.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/product_boundaries.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Ontology DatasetKernel read-surface ownership slice passed:
  - `npx tsx --test apps/api/src/ontology/registry/registry_route_model.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/product_boundaries.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Global Search DatasetKernel read-surface ownership slice passed:
  - `npx tsx --test apps/api/src/presets/core/platform_core_runtime_system/global_search.test.ts packages/shared/src/platform_dataset_kernel_architecture/product_boundaries.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Platform Application DatasetKernel read-surface ownership slice passed:
  - `npx tsx --test apps/api/src/platform/projects/platform_project_context_filtering.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Vector Store DatasetKernel read-surface ownership slice passed:
  - `npx tsx --test apps/api/src/platform/vector-store/platform_vector_store.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel projection test-support facade slice passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/public_surfaces.test.ts apps/api/src/core/persistence/platform_materialization_worker.test.ts apps/api/src/platform/agents/platform_agent_run_store.test.ts apps/api/src/platform/logic/platform_logic_storage.test.ts`
  - `npx tsx --test apps/api/src/asset_graph/platform_asset_graph_service.test.ts apps/api/src/workflow_lineage/workflow_lineage_service.test.ts apps/api/src/presets/core/platform_core_runtime_system/global_search.test.ts apps/api/src/routes/ontology.test.ts`
  - `npx tsx --test apps/api/src/data_connection/sync/mirror_projection.test.ts apps/api/src/data_connection/storage/mirror_dataset_store.test.ts apps/api/src/platform/objects/platform_object_index.test.ts apps/api/src/platform/projects/platform_projects.test.ts`
  - `npx tsx --test apps/api/src/platform/foundry-config/foundry_config_ontology_projection.test.ts apps/api/src/presets/core/platform_core_runtime_system/runtime_summary.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Asset Graph active-view envelope DatasetKernel ownership slice passed:
  - `npx tsx --test apps/api/src/asset_graph/platform_asset_graph_service.test.ts apps/api/src/asset_graph/platform_asset_graph_kernel.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Asset Graph derived read-surface active-view helper slice passed:
  - `npx tsx --test apps/api/src/asset_graph/platform_asset_graph_kernel.test.ts apps/api/src/asset_graph/platform_asset_graph_service.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Data Connection MirrorKernel active-view envelope slice passed:
  - `npx tsx --test apps/api/src/data_connection/storage/mirror_dataset_store.test.ts packages/shared/src/platform_mirror_kernel_architecture.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Workflow Lineage DatasetKernel active-view envelope slice passed:
  - `npx tsx --test apps/api/src/workflow_lineage/workflow_lineage_service.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Ontology DatasetKernel active-view envelope slice passed:
  - `npx tsx --test apps/api/src/ontology/registry/registry_route_model.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Object Index DatasetKernel active-view envelope slice passed:
  - `npx tsx --test apps/api/src/platform/objects/platform_object_index.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Project Resource File DatasetKernel active-view envelope slice passed:
  - `npx tsx --test apps/api/src/platform/projects/platform_project_model.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsx --test apps/api/src/platform/projects/platform_projects.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel projection publish result active-view envelope slice passed:
  - `npx tsx --test apps/api/src/workflow_lineage/workflow_lineage_service.test.ts apps/api/src/workflow_lineage/workflow_lineage_materialization.test.ts apps/api/src/platform/foundry-config/foundry_config_ontology_projection.test.ts apps/api/src/platform/objects/platform_object_index.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Project Resource File DatasetKernel schema-governance slice passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/project_resources.test.ts apps/api/src/platform/projects/platform_project_model.test.ts apps/api/src/platform/projects/platform_projects.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Object Index DatasetKernel schema-governance slice passed:
  - `npx tsx --test apps/api/src/platform/objects/platform_object_index.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Global Search DatasetKernel schema-governance slice passed:
  - `npx tsx --test apps/api/src/presets/core/platform_core_runtime_search_materialization.test.ts apps/api/src/presets/core/platform_core_runtime_system/global_search.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Asset Graph DatasetKernel schema-governance slice passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts apps/api/src/asset_graph/platform_asset_graph_service.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Execution History DatasetKernel schema-governance slice passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts apps/api/src/platform/agents/platform_agent_run_store.test.ts apps/api/src/platform/logic/platform_logic_storage.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Workflow Lineage DatasetKernel schema-governance slice passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts apps/api/src/workflow_lineage/workflow_lineage_service.test.ts apps/api/src/workflow_lineage/workflow_lineage_materialization.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- Ontology Projection DatasetKernel schema-governance slice passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts apps/api/src/platform/foundry-config/foundry_config_ontology_projection.test.ts apps/api/src/routes/ontology.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel write-projection schema-governance coverage guard passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel schema-governance loop blocker slice passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel projection-ledger blocked-plan enforcement slice passed:
  - `npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_projection_ledger.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel lineage loop blocker slice passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
  - `git diff --check`
- DatasetKernel write-projection lineage coverage guard focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel lineage completeness blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel active-view commit cursor blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel row-event commit cursor blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel active-view generation time blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel projection-plan generation time blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel schema-governance evidence blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel schema-governance primitive evidence blocker focused checks
  passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel row-event lineage source blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel transaction commit-order blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel transaction-source lineage blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel transaction projection contract test split focused checks
  passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel row-event transaction-window blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel duplicate row-event blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel duplicate row-id blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel active-view row-count blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts`
    where `connector.previewRecords` is possibly undefined.
- DatasetKernel active-view content-digest blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/project_resources.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
- DatasetKernel row-event content-digest blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/project_resources.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
- DatasetKernel transaction row-count metric blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/project_resources.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json` is currently blocked
    by unrelated uncommitted MATLAB connector work in
    `apps/api/src/data_connection/connectors/registry_materialization_service.test.ts`
    where `registry.sourceTypes` is possibly undefined.
- DatasetKernel transaction row-count mismatch blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_metrics.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/project_resources.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
- DatasetKernel transaction lifecycle-start blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_metrics.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/project_resources.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
- DatasetKernel transaction source-system blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_metrics.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_source.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/project_resources.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
- DatasetKernel row-event source-system blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_metrics.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_source.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/project_resources.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
- DatasetKernel row-event source-primary-key blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_metrics.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_source.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/project_resources.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
- DatasetKernel transaction actor blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_audit.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_metrics.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_source.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/project_resources.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - `git diff --check`
  - `npx tsc --noEmit --pretty false -p tsconfig.json`
- Added DatasetKernel duplicate source-primary-key blockers. Transaction
  projection plans now reject multiple row events in one transaction that point
  at the same provider/sourceSystem/sourceId/sourcePrimaryKey identity, keeping
  source-record to platform-row materialization deterministic while allowing
  the same primary key string in different sources.
- DatasetKernel duplicate source-primary-key blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_audit.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_metrics.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_source.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/project_resources.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts`
  - line budget check: transaction plan 350 lines, source contract test 210
    lines, largest split transaction contract test 1101 lines
- Added DatasetKernel active-view identity blockers. Transaction projection
  plans now reject materialized active views without a stable `viewId`, keeping
  current-view records addressable by the same database-style contract as
  dataset transactions and row events.
- DatasetKernel active-view identity blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_active_view.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - line budget check: transaction plan 351 lines, active-view contract test
    68 lines, architecture helper 1045 lines
- Tightened DatasetKernel lineage source identity matching. Lineage upstream
  sources must now carry the same `sourceSystem` as the transaction or row
  event source they claim to cover, so audit lineage cannot satisfy a storage
  write with a provider/sourceId-only placeholder.
- DatasetKernel lineage source-system blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_lineage.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - line budget check: transaction plan 353 lines, lineage contract test 101
    lines, largest split transaction contract test 1102 lines
- Added DatasetKernel primary identity blockers. Transaction projection plans
  now reject missing transaction ids, dataset ids, transaction source ids, row
  event ids, row ids, row-event source ids, and active-view dataset ids before
  those primitives can enter the projection ledger.
- DatasetKernel primary identity blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_identity.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - line budget check: transaction plan 372 lines, identity contract test 125
    lines, largest split transaction contract test 1102 lines
- Added DatasetKernel temporal cursor blockers. Transaction projection plans now
  reject missing transaction commit times, row-event commit times, active-view
  generation times, and projection-plan generation times, and only run temporal
  ordering checks when both compared cursors are present.
- DatasetKernel temporal cursor blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_temporal.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - line budget check: transaction plan 382 lines, temporal contract test 108
    lines, largest split transaction contract test 1102 lines
- Added DatasetKernel transaction foreign-key blockers. Active views and row
  events now need explicit transaction ids before mismatch checks run, so a
  missing transaction foreign key is reported separately from a wrong one.
- DatasetKernel transaction foreign-key blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_foreign_keys.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_identity.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - line budget check: transaction plan 404 lines, foreign-key contract test
    81 lines, largest split transaction contract test 1102 lines
- Tightened DatasetKernel active-view commit-cursor comparison semantics. The
  active-view commit cursor now reports mismatch only when the parent dataset
  transaction has a committed-at cursor, so a missing parent commit cursor stays
  a transaction-temporal error instead of being double-reported as a cursor
  mismatch.
- DatasetKernel active-view commit-cursor comparison guard focused checks
  passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_temporal.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - line budget check: transaction plan 405 lines, temporal contract test 105
    lines, largest split transaction contract test 1102 lines
- Added DatasetKernel operation-domain blockers. Transaction projection plans
  now reject missing or invalid dataset transaction operations and row-event
  operations, turning transaction/row mutation kind into a runtime database
  contract rather than a TypeScript-only convention.
- DatasetKernel operation-domain blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_operations.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - line budget check: transaction plan 424 lines, operations contract test
    105 lines, largest split transaction contract test 1102 lines
- Added DatasetKernel transaction-status domain blockers. Projection plans now
  distinguish missing transaction status, invalid status values, and valid
  non-committed states, keeping committed-write eligibility separate from the
  status column's allowed domain.
- DatasetKernel transaction-status domain blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_status.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - line budget check: transaction plan 434 lines, status contract test 93
    lines, largest split transaction contract test 1102 lines
- Added DatasetKernel non-negative integer row-count blockers. Transaction
  `metrics.rowCount` and active-view `rowCount` now need to be non-negative
  integers before transaction row-count matching or active-view materialization
  checks can pass.
- DatasetKernel row-count domain blocker focused checks passed:
  - `npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_metrics.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime.test.ts`
  - line budget check: transaction plan 444 lines, metrics contract test 212
    lines, largest split transaction contract test 1102 lines
- Extended DatasetKernel evidence value blockers to governed schema-governance
  and lineage attachments on transactions and row events. The projection plan
  now rejects blank or duplicate evidence not only on the top-level proof sets,
  but also on the governed primitives that product providers attach to each
  committed transaction and row event.
- Extended DatasetKernel lineage reference blockers to governed transaction
  and row-event lineage attachments. Nested lineage now needs stable upstream
  source keys, downstream dataset keys, unique refs, and a closed source-to-
  dataset loop instead of only proving primitive identity and non-empty
  evidence.
- Added DatasetKernel schema-governance column blockers. Top-level governance
  contracts now require non-empty schema version, field fingerprint, review
  state, and an allowed schema change status, so schema governance behaves more
  like a keyed database relation than an optional metadata note.
- Tightened DatasetKernel string identity checks from truthy checks to
  non-blank checks. Transaction, row-event, active-view, source, cursor, digest,
  governance, and lineage key fields now reject whitespace-only values instead
  of treating them as valid database identifiers.
- Added DatasetKernel temporal cursor format blockers. Transaction, row-event,
  active-view, and projection-plan time cursors now need to be parseable time
  values before ordering checks run, preventing malformed timestamps from being
  compared as plain strings.
- Added DatasetKernel row-event payload shape blockers. Row events now require
  payloads to be record-shaped objects and diagnostics to be arrays of non-blank
  strings, making event payload storage a runtime contract instead of a
  TypeScript-only assumption.
- Added DatasetKernel row-event optional cursor blockers. `ingestedAt` and
  `deletedAt` now need valid temporal values when present, and delete row events
  require a tombstone cursor before they can enter the projection contract.
- Added DatasetKernel source optional-key blockers. `sourceInstanceId` and
  `mirrorId` now need non-blank values when present across transaction sources,
  row-event sources, and lineage upstream refs, keeping source identity closer
  to a stable composite database key.
- Hardened DatasetKernel evidence proof-set runtime shape checks. Schema
  governance and lineage evidence now need array-shaped proof sets with
  non-blank string entries, so malformed evidence is reported as contract
  blockers instead of relying on TypeScript-only array assumptions.
- Added DatasetKernel lineage ref collection shape blockers. Lineage upstream
  and downstream refs now need array-shaped collections before identity,
  duplicate, and closure checks run, preventing malformed lineage refs from
  crashing projection-plan construction.
- Added DatasetKernel dataset optional-key blockers. Transaction datasets,
  active-view datasets, row-event datasets, and lineage downstream dataset refs
  now reject blank `projectId`, `resourceId`, `resourceType`, and `objectTypeId`
  when those composite-key segments are present, keeping dataset refs closer to
  database keys instead of loose metadata bags.
- Added DatasetKernel source-provider identity blockers. Transaction and
  row-event source refs now report missing provider keys separately from
  provider mismatches, so source identity behaves like an explicit composite
  key with a distinct foreign-key check against the projection provider.
- Added DatasetKernel projection-provider domain blockers. The provider domain
  now comes from one core provider list used by the contract and runtime
  blocker, so projection plans reject blank or unknown providers before source
  provider foreign-key checks run.
- Added DatasetKernel active-view optional column blockers. Active views now
  reject blank `branchName` and `schemaDigest` values when present, keeping
  current-view scope keys and governance digest columns database-clean instead
  of accepting whitespace metadata.
- Added DatasetKernel row-event relation shape blockers. Projection plans now
  reject non-array `rowEvents` relations before duplicate, row-count, and
  lineage checks run, normalizing the blocked plan to a safe empty row-event
  collection instead of letting malformed relation input crash the kernel.
- Added DatasetKernel row-event optional search-text blockers. Row events now
  reject blank `searchText` when the optional column is present, so searchable
  row text is either omitted or stored as a usable indexed value.
- Added DatasetKernel row-event relation-entry shape blockers. Row-event
  relations now reject malformed entries by index and keep valid row-event
  records available for the rest of the projection contract, preventing a bad
  relation element from crashing source, dataset, duplicate, or lineage checks.
- Added DatasetKernel schema-governance relation shape blockers. Projection
  plans now reject malformed top-level schema-governance objects with a single
  relation-shape blocker before schema digest, evidence, and governed primitive
  checks run.
- Added DatasetKernel lineage relation shape blockers. Explicit top-level
  lineage contracts now reject malformed relation objects with a single
  blocker before primitive identity, evidence, upstream, downstream, duplicate,
  and closure checks run.
- Added DatasetKernel governed schema-governance attachment shape blockers.
  Transaction and row-event schema-governance attachments now reject malformed
  relation objects before digest mismatch, evidence, and primitive identity
  checks run.
- Added DatasetKernel governed lineage attachment shape blockers. Transaction
  and row-event lineage attachments now reject malformed relation objects before
  primitive identity, evidence, upstream, downstream, duplicate, and closure
  checks run.
- Added DatasetKernel active-view relation shape blockers. Projection plans now
  reject malformed active-view relations before dataset, transaction cursor,
  schema-governance, and projection-time checks read active-view columns.
- Added DatasetKernel transaction relation shape blockers. Projection plans now
  reject malformed transaction relations before transaction identity, metrics,
  source, active-view, row-event, schema-governance, and lineage checks read
  transaction columns.
- Split DatasetKernel transaction relation guards into an internal
  `platform_dataset_kernel_transaction_relations` module and added it to the
  architecture budget/internal-import rules, keeping the transaction projection
  plan focused on orchestration instead of owning every relation-shape helper.
- Moved DatasetKernel schema-governance and lineage relation attachment helpers
  into the internal transaction-relations module. The projection plan now calls
  relation-shape primitives from one internal boundary instead of owning
  scattered attachment casts.
- Moved DatasetKernel row-events relation normalization into the internal
  transaction-relations module. The projection plan now consumes one
  row-events relation result for normalized rows, collection shape, entry
  blockers, and relation validity.
- Added a DatasetKernel transaction-projection relation context. Projection
  plans now consume one internal relation-boundary object for transaction,
  active-view, and row-events readiness instead of carrying separate relation
  flags through the orchestration layer.
- Moved DatasetKernel row-event uniqueness blockers into the internal
  transaction-relations module. Duplicate event id, row id, and source primary
  key checks now live beside row-event relation normalization as relation-index
  constraints instead of projection-plan orchestration code.
- Moved DatasetKernel source and dataset optional composite-key blockers into
  the internal transaction-relations module. Transaction, active-view,
  row-event, schema-governance, and lineage callers now share one relation-key
  boundary for blank optional key segments.
- Moved DatasetKernel row-event payload and diagnostics shape blockers into the
  internal transaction-relations module, keeping row-event record-shape
  constraints beside relation normalization and uniqueness checks.
- Split DatasetKernel provider, transaction-operation, transaction-status, and
  row-event-operation domain blockers into a small internal transaction-domains
  module, keeping projection planning focused on orchestration while treating
  allowed enum values as database domain constraints.
- Split DatasetKernel non-blank string, temporal cursor, optional column, and
  non-negative integer blockers into a small internal transaction-values
  module, keeping low-level column constraints out of the projection-plan
  orchestration layer.
- Split DatasetKernel evidence proof-set presence, blank-value, and duplicate
  index blockers into a small internal transaction-proofs module, letting
  schema governance and lineage share one database proof constraint boundary.
- Split DatasetKernel lineage reference collection, identity, duplicate, and
  dataset/source coverage checks into a small internal transaction-lineage-refs
  module, making lineage behave more like a database reference-integrity layer
  instead of projection-plan helper code.
- Split DatasetKernel schema-governance column, evidence attachment, digest
  mismatch, and primitive identity checks into a small internal
  transaction-schema-governance module, keeping governance-table constraints
  out of the projection-plan orchestration layer.
- Split DatasetKernel primitive table identity, kernel-version, transaction
  identity, and row-event transaction foreign-key blockers into a small
  internal transaction-identity module, making primitive identity constraints a
  database boundary instead of projection-plan helper code.
- Split DatasetKernel active-view table identity, transaction cursor, row-count,
  optional scope, and content-digest blockers into a small internal
  transaction-active-view module, making current-view integrity a first-class
  storage-kernel boundary.
- Split DatasetKernel row-event table identity, source/dataset keys, payload,
  diagnostics, and committed-window blockers into a small internal
  transaction-row-events module, making row-level event integrity a first-class
  transaction-kernel boundary.
- Split DatasetKernel transaction row-count, file-count, byte-count, and
  row-event count-match blockers into a small internal transaction-metrics
  module, making write metrics a database transaction constraint boundary.
- Split DatasetKernel transaction created/committed cursor checks and
  projection-plan generated-at ordering into a small internal
  transaction-temporal module, making write visibility timing a database
  transaction constraint boundary.
- Split DatasetKernel lineage contract validation and projection-lineage
  synthesis into a small internal transaction-lineage module. The projection
  plan now delegates lineage primitive identity, governed lineage attachments,
  source coverage, downstream closure, and transaction/row-event lineage merge
  rules to one database-style lineage boundary; `transaction_plan` is down to
  roughly 300 lines while the new lineage module stays under the 1200-line
  architecture budget.
- Moved DatasetKernel schema-governance projection blockers fully into the
  internal transaction-schema-governance module. The projection plan now treats
  schema governance like lineage: a delegated database constraint subsystem for
  schema-table identity, stable schema columns, evidence proof sets, governed
  transaction/row-event attachments, digest closure, and active-view digest
  alignment. `transaction_plan` is now roughly 200 lines while the governance
  module remains small and under budget.
- Split DatasetKernel transaction actor/source checks into a tiny internal
  transaction-source module. The projection plan now delegates transaction
  actor presence, source provider/system/id/run identity, provider mismatch,
  and source optional composite-key validation to one source-integrity
  boundary; `transaction_plan` is down to roughly 180 lines and the new source
  module is intentionally small.
- Moved DatasetKernel row-event set integrity into the internal
  transaction-row-events module. The projection plan now delegates row-event
  collection shape, malformed entry blockers, missing row-event checks,
  duplicate event/row/source-primary-key checks, and per-row validation to the
  row-event subsystem; `transaction_plan` is down to roughly 170 lines while
  row-events remains comfortably under the architecture budget.
- Moved DatasetKernel active-view relation and dataset/cursor integrity into
  the internal transaction-active-view module. The projection plan now
  delegates malformed active-view relations, dataset closure, transaction id
  alignment, commit cursor alignment, materialized row counts, digests, and
  generated-at checks to the active-view subsystem; `transaction_plan` is down
  to roughly 160 lines.
- Split active-view-specific transaction projection tests out of the main
  transaction projection contract suite. Active-view commit cursor, row-count,
  content-digest, and generated-before-transaction checks now live in
  `transaction_projection_active_view.test.ts`; the main projection suite is
  back under a tighter 1000-line architecture budget, and the active-view suite
  has its own smaller budget so test responsibilities do not drift back into a
  monolith.
- Split temporal transaction projection tests out of the main projection
  contract suite. Transaction created/committed ordering, missing created-at,
  projection-plan generated-before-active-view, and row-event committed-window
  checks now live in `transaction_projection_temporal.test.ts`; the main
  projection suite is down to roughly 700 lines under a tighter 800-line
  budget, while the temporal suite has its own 500-line budget.
- Split row-event integrity projection tests out of the main projection
  contract suite. Row-event content digest, duplicate event id, and duplicate
  row id checks now live in `transaction_projection_row_events.test.ts`; the
  main projection suite is down to roughly 570 lines under a tighter 600-line
  budget, while the row-events suite has its own 500-line budget.
- Split schema-governance closure projection tests out of the main projection
  contract suite. Schema digest closure, plan evidence, and governed primitive
  evidence checks now live in `transaction_projection_schema_governance.test.ts`;
  the main projection suite is down to roughly 350 lines under a tighter
  400-line budget, while the schema-governance suite is now explicitly tracked
  with its own 900-line budget.
- Split lineage closure projection tests out of the main projection contract
  suite. Downstream closure, upstream evidence, transaction-source coverage,
  and row-event source coverage now live with the lineage source-identity
  suite; the main projection suite is down to roughly 130 lines under a tighter
  200-line budget, while lineage coverage is capped at 800 lines so the
  database constraint boundary stays explicit instead of drifting back into the
  root projection test.
- Added a thin MirrorKernel-to-DatasetKernel dataset transaction projection
  bridge for Data Connection mirrors. Mirror writes now have an explicit
  `platform_mirror_kernel_dataset_transaction_projection` envelope that names
  the `data_connection_source_mirror -> data_connection_mirror` handoff while
  delegating the actual transaction, row-event, active-view, schema-governance,
  and lineage contract to DatasetKernel instead of duplicating write logic in
  MirrorKernel.
- Moved the Data Connection mirror store and sync projection publish paths onto
  that MirrorKernel bridge. Runtime writes now construct a MirrorKernel
  dataset-transaction envelope first, expose it on mirror row write responses,
  and publish `mirrorProjection.projection` into the DatasetKernel projection
  ledger; architecture tests now block direct store/sync calls back to the
  provider-specific DatasetKernel helper.
- Added a DatasetKernel projection publish receipt for the ledger commit
  boundary. Projection publishes now return a stable
  `platform_dataset_kernel_projection_publish_receipt` with provider, dataset,
  transaction id, ledger transaction id, row-event count, status, and active-view
  cursor; Data Connection mirror write responses expose that receipt so product
  code can prove the write passed through the unified DatasetKernel transaction
  ledger instead of only inferring success from an active view.
- Extended the publish receipt pattern to Project Resource Files. File-backed
  project resource create, archive, append, and compaction flows now return the
  DatasetKernel publish receipt alongside their write projection and active
  view, making Files the second product surface that can prove its storage
  mutation committed through the unified DatasetKernel projection ledger.
- Extended the publish receipt pattern to Object Index rebuilds. Object Index
  materialization now returns the DatasetKernel publish receipt next to the
  rebuild write projection and active view, making object-query indexing the
  third product surface with an explicit unified-ledger commit proof.
- Exposed DatasetKernel publish receipts from the materialization worker publish
  boundary. Global Search rebuild jobs now return the same receipt that the
  worker writes to the projection ledger, so materialized product surfaces can
  prove their unified DatasetKernel commit without duplicating ledger code in
  each handler.
- Made the materialization worker projection publish boundary idempotent and
  extended publish receipts to Workflow Lineage rebuilds. Service-driven
  Workflow Lineage projections now return the DatasetKernel receipt directly,
  while worker retries receive an `already_published` receipt instead of
  attempting a duplicate ledger append.
- Extended DatasetKernel publish receipts to Asset Graph materialization.
  Persisted graph snapshots now return the same ledger receipt as their
  write projection and active view, and repeated materialization of the same
  snapshot receives an `already_published` receipt instead of appending a
  duplicate DatasetKernel transaction.
- Extended DatasetKernel publish receipts to Foundry Config Ontology projection
  rebuilds. Ontology definition rebuilds now return the projection ledger
  receipt alongside the write projection and active view, keeping ontology
  materialization on the same commit-proof contract as Asset Graph, Workflow
  Lineage, Object Index, Files, and mirror writes.
- Added a DatasetKernel projection publish inventory to the runtime primitive
  summary. The system summary can now report provider counts plus per-provider
  dataset, transaction, ledger transaction, row-event count, projection status,
  and active-view confirmation for recently published DatasetKernel projections,
  turning individual commit receipts into a platform-level storage control
  surface.
- Added health counters to the DatasetKernel projection publish inventory. The
  runtime summary now distinguishes ready, attention, blocked, and missing
  active-view projection publishes so the platform control plane can reason
  about DatasetKernel commit-proof health without reinterpreting raw ledger
  entries.
- Exposed the DatasetKernel primitive and publish-health inventory as a
  platform-admin persistence endpoint at `/api/runtime/persistence/dataset-kernel`.
  Operators can now inspect DatasetKernel primitive counts, active views, and
  projection publish health directly from the persistence control plane instead
  of discovering it only through the broader system summary.
- Scoped the DatasetKernel persistence inventory endpoint by the authenticated
  platform-admin tenant, so control-plane reads inspect the same organization
  and space boundary that DatasetKernel projection writes use.
- Scoped DatasetKernel reads in the core runtime system summary and Global
  Search active-view diagnostics by an explicit runtime/request tenant. System
  summaries now report the tenant used for primitive inventory, and search
  diagnostics confirm served snapshots against the same organization/space
  boundary as the Global Search projection query.
- Scoped Data Connection MirrorKernel-to-DatasetKernel mirrored row writes,
  current-row projection reads, publish receipts, and active-view confirmations
  by the caller tenant. The mirror dataset store now keeps the row write,
  current view used for projection summaries, DatasetKernel publish, and
  read-surface active view on the same organization/space boundary.
- Scoped Ontology route active-view reads to the DatasetKernel projection
  namespace and the authenticated/project tenant. Ontology read routes now
  attach persisted `ontology-projection` active-view evidence from the same
  organization/space boundary used by route access resolution.
- Scoped Asset Graph DatasetKernel publish and persisted active-view reads by
  the request tenant. Materialized graph publishes, latest-snapshot responses,
  and latest-persisted graph queries now attach `asset_graph` active-view
  evidence from the same organization/space boundary as the service request.
- Scoped Object Index persisted projections and DatasetKernel active-view reads
  by the runtime tenant. Object index snapshots, indexed rows, link traversals,
  saved ObjectSet previews, projection publish receipts, and query active-view
  evidence now share one tenant boundary instead of relying on namespace alone.
- Scoped Data Connection sync mirror projections by tenant. Source mirror
  projection writes now carry the same organization/space boundary through
  schema-governance review checks, source-mirror state writes, mirrored current
  row reads, DatasetKernel publish receipts, and active-view evidence.
- Scoped Foundry Config ontology projection rebuild publish evidence by the
  runtime tenant. Rebuilds now pass the Foundry Config service context tenant
  into DatasetKernel publish receipts and active views, and architecture tests
  now block the remaining namespace-only projection publish pattern.
- Scoped execution-history DatasetKernel writes and reads by tenant. Agent run
  history plus Logic run/eval history now carry the same organization/space
  boundary through dedicated persistence upserts, active-view summary reads,
  DatasetKernel projection publish operations, and confirmed active-view reads;
  focused tests now prove same-dataset run history stays isolated across
  tenants, and architecture tests block regression to namespace-only execution
  history publishes.
- Added tenant isolation evidence for materialization-worker DatasetKernel
  publishes. Queued Global Search rebuild jobs now have focused coverage that
  proves the same `global-search` dataset can be materialized by the worker in
  two organization/space scopes without sharing projection ledger entries or
  active views, and architecture tests now lock worker publish calls to the
  tenant-scoped DatasetKernel projection boundary.
- Tightened Global Search materialization source-scan evidence. Rebuild tests
  now prove Data Connection mirrored-row pages are read with the same worker
  organization/space scope that later writes the Global Search snapshot and
  DatasetKernel projection, and architecture tests guard the mirrored-row scan
  against dropping tenant scope while constructing projection documents.
- Added Project Resource File DatasetKernel tenant-isolation evidence. Files
  tests now prove the same `project-resource:{projectId}:{resourceId}` dataset
  id can exist in two organization/space scopes without sharing projection
  ledger entries, active views, or file listings, and architecture tests guard
  the Files publish/read helpers against dropping `projectTenant(...)`.
- Added Data Connection MirrorDatasetStore tenant-isolation evidence. Mirror
  store tests now prove the same mirrored target dataset can be written and
  read in two organization/space scopes without sharing current rows, row
  events, projection ledger entries, or DatasetKernel active views, and
  architecture tests guard the mirror store publish/read helpers against
  dropping tenant scope.
- Added Asset Graph DatasetKernel tenant-isolation evidence. Materialization
  tests now prove the same `asset-graph:{runtimeId}` dataset can publish and
  read active views in two organization/space scopes without sharing projection
  ledger records, and architecture tests guard Asset Graph publish/read helpers
  against dropping the request project-scope tenant.
- Added Workflow Lineage DatasetKernel tenant-isolation evidence. Projection
  rebuild tests now prove the same `workflow-lineage:{projectId}:{runtimeId}`
  dataset can publish and serve relationship active views in two
  organization/space scopes without sharing projection ledger records, and
  architecture tests guard Workflow Lineage publish/read helpers against
  dropping scope tenant fields.
- Added Ontology Projection DatasetKernel tenant-isolation evidence. Foundry
  Config rebuild tests now prove the same `ontology-projection` dataset can
  publish active views in two organization/space scopes without sharing
  projection ledger records, and architecture tests guard the ontology
  projection publish path against dropping `foundryConfigContextTenant(...)`.
- Added Global Search DatasetKernel read-side tenant-isolation evidence.
  Runtime search diagnostics now prove the same `global-search` snapshot can
  have distinct active views in two organization/space scopes, and the
  diagnostics reader confirms only the caller tenant's active view while
  architecture tests guard the resolved-tenant active-view lookup.
- Added DatasetKernel runtime inventory tenant-isolation evidence. System
  summary tests now prove primitive counts, active views, and projection
  publish inventory stay scoped to the runtime tenant even when another tenant
  has the same `global-search` dataset transaction, and architecture tests
  guard the resolved-tenant primitive inventory lookup.
- Added DatasetKernel runtime inventory route tenant-isolation evidence. The
  persistence admin endpoint now has focused coverage proving
  `/api/runtime/persistence/dataset-kernel` returns only the authenticated
  platform-admin tenant's primitive counts, active view, and publish inventory
  even when a second tenant has the same `global-search` dataset, while
  architecture tests guard the route against dropping `platformTenantScope(user)`.
- Tightened the DatasetKernel projection publish writer into a commit-time
  constraint gate. The writer now rebuilds the transaction projection plan
  before handing writes to the ledger, so a manually-mutated projection cannot
  mark itself `ready` while its transaction, row events, active view, schema
  governance, or lineage no longer close; focused writer tests prove the
  malformed projection is rejected before any ledger entry is written.
- Moved Object Index rebuild persistence onto an atomic DatasetKernel publish
  batch. `object-index.replace`, the indexed event, and the DatasetKernel
  projection primitives now go through one write batch, then the response reads
  back the confirmed active view and publish receipt from the writer facade;
  tests assert the object index replacement and DatasetKernel transaction are
  emitted in the same storage commit boundary.
- Moved Workflow Lineage projection rebuilds onto the same atomic DatasetKernel
  publish boundary. Relationship snapshot upserts, rebuild events, and
  DatasetKernel projection primitives now share one write batch, and the
  rebuild response derives its publish receipt from the writer facade after
  reading back the confirmed active view.
- Moved execution-history active-view reads behind the governed DatasetKernel
  reader. Agent run history and Logic run history now expose active views only
  after the DatasetKernel transaction, projection ledger, schema governance,
  and lineage contract all confirm as `ready`.
- Moved materialization-worker duplicate-publish checks behind the governed
  DatasetKernel reader. Worker retries now treat an existing active view as
  already published only when the same governed transaction proof chain is
  intact, keeping projection confirmation closer to a database constraint.
- Moved DatasetKernel runtime/admin inventory publish health behind a governed
  proof-chain reader. Runtime summary and
  `/api/runtime/persistence/dataset-kernel` now count a publish as ready only
  when the active view, dataset transaction, projection ledger, schema
  governance, and lineage contract all close; a ledger-only payload is reported
  as attention instead of being trusted as a valid current view.
- Tightened governed active-view reads to resolve schema governance and lineage
  from their actual DatasetKernel primitive records. A projection ledger entry
  can no longer make a publish look ready by carrying schema or lineage inside
  its payload when the corresponding `schema_governance` or `lineage_contract`
  primitive row is missing.
- Tightened governed active-view reads to verify row-event primitive closure.
  DatasetKernel publish health now reports attention when a ledger transaction
  claims row events but the matching `row_event` primitives are missing or do
  not match the ledger row-event count, making current-view readiness depend
  on transaction, active view, governance, lineage, and row-event tables all
  closing together.
- Tightened governed active-view reads to validate the projection-ledger payload
  against the primitive facts it points at. A ledger entry with a mismatched
  provider, dataset, transaction id, or active-view cursor now reports
  `projection_ledger_mismatch` instead of being trusted just because the ledger
  transaction id exists.
- Tightened governed active-view reads to validate schema digest and active-view
  row-count closure. Current-view readiness now fails when the active view,
  dataset transaction, or row-event schema digest does not match the actual
  `schema_governance` primitive, or when active-view row count and transaction
  row-count metrics disagree.
- Tightened governed active-view reads to validate lineage closure against the
  current dataset transaction. Readiness now fails with
  `lineage_contract_mismatch` when the `lineage_contract` primitive does not
  include the active-view dataset downstream and the transaction source
  upstream.
- Exposed the governed active-view read status on DatasetKernel publish
  inventory items as `governedStatus`. Runtime and admin control planes can now
  inspect the exact database-contract state of each publish without inferring it
  from attention reason strings.
- Tightened governed active-view reads to validate row-event payload relation
  closure. Readiness now fails with `row_event_relation_mismatch` when a
  `row_event` primitive can be indexed by dataset and transaction but its
  payload source or dataset facts do not close to the dataset transaction.
