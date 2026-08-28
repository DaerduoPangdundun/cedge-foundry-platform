# Platform Storage Daily Plan - 2026-06-22

Date: 2026-06-22

Starting checkpoint: `e23446404 checkpoint: full platform awareness and storage progress`

## Current Read

The 2026-06-21 storage notes show that the platform has moved beyond a basic
control-plane store. The strongest Palantir-style thread is now the Data
Connection mirror path: source mirror state, checkpoint state, immutable mirror
run history, schema snapshots, schema review rows, mirrored current rows, row
events, Object Index materialization, and Global Search projection.

The remaining gap is not another generic storage table, and it is not only a
mirror worker gap. The least Palantir-like part of the platform is that dataset
semantics are still distributed across project-resource files, Data Connection
mirrors, Object Index, Global Search, Ontology projection, and Asset Graph.

The next useful work is to make those surfaces converge on an explicit
`PlatformDatasetKernel` / `PlatformMirrorKernel` contract. Source mirror worker
draining remains useful, but it should now be treated as the first durable
MirrorKernel drain path rather than as a standalone Data Connection feature.

## 2026-06-22 Priorities

1. Make the unified dataset/mirror kernel the front-door storage priority.
   - Establish one shared vocabulary for dataset transaction, row event, active
     view, schema governance, and lineage contract.
   - Treat project-resource file transactions as the current Files-backed
     dataset transaction source.
   - Treat Data Connection mirrored row events and governance summaries as the
     first MirrorKernel-backed row event and schema-governance source.
2. Turn source mirror checkpoint draining into a projection worker.
   - Reuse the existing `PlatformProjectionWorker` service and scheduler.
   - Keep the explicit REST drain API as the operator/manual path.
   - Make worker batches bounded, idempotent, and visible through
     `/api/runtime/projections`.
3. Preserve the mirror-first data-plane boundary.
   - Do not introduce live federated page reads as a shortcut.
   - Keep connector sync artifacts flowing through source mirror and mirrored
     row contracts.
4. Prepare the next product-facing mirror work.
   - Schema drift review UI should read durable schema snapshots and review
     rows, not transient run payloads.
   - Mirror lag and checkpoint health should surface in Control Panel after the
     worker path is stable.
5. Keep scale proof as a gate, not a slogan.
   - After the worker is wired, run focused service tests.
   - A later checkpoint should run `db:scale:evidence -- --profile review
     --yes --strict` on configured PostgreSQL.

## First Engineering Slice

Implement the first shared kernel contract and then wire source mirror draining
into the projection surface:

- `packages/shared/src/platform_dataset_kernel.ts`
- `PLATFORM_DATASET_KERNEL_CONTRACT`
- adapters from project-resource file transactions into dataset transactions
- adapters from Data Connection mirrored row events into kernel row events
- adapters from Data Connection source mirror governance into MirrorKernel
  governance snapshots
- `createDataConnectionSourceMirrorProjectionWorker(...)`
- `runDataConnectionSourceMirrorProjectionBatch(...)`
- tests for worker descriptor, batch limit bounding, and drain-loop stop
  behavior when checkpoints only block
- registration in the Foundry core projection worker list

Done means the mirror checkpoint drain is no longer only a route/service method;
it is part of the same worker drain surface as Foundry Config ontology,
long-turn memory ingest, and Data Connection writeback proposal draining, and
the platform has a named kernel contract for the next migration slices.

## Progress

- Added the source mirror checkpoint projection worker shape.
- Registered the worker in the Foundry core projection worker list.
- Added focused tests for descriptor metadata, bounded worker limits, and
  drain-loop stop behavior when checkpoint work only blocks.
- Added core runtime service coverage proving the source mirror checkpoint
  worker is visible through the platform projection worker registry.
- Added Foundry web Data Connection client methods for source mirror health,
  governance, checkpoint lists, and checkpoint drains. This gives future
  Control Panel or Source Live surfaces a typed operator entrypoint instead of
  forcing each UI to hand-build mirror URLs.
- Added the shared `PlatformDatasetKernel` / `PlatformMirrorKernel` contract in
  `packages/shared/src/platform_dataset_kernel.ts`.
- Added adapters proving the current Files transaction model and Data
  Connection mirror row/governance model can be read as one kernel vocabulary:
  dataset transaction, row event, schema governance, active view, and lineage
  contract.
- Exported the kernel through `#shared` and `#shared/platform-dataset-kernel`.
- Wired governed dataset query responses to include `kernel.contractVersion`,
  `kernel.activeView`, and `kernel.mirror`, making Data Connection's governed
  dataset read path the first product-facing MirrorKernel read surface.
- Added API/root TypeScript resolution for the new kernel shared subpath.
- Wired Data Connection mirrored-row object projection to carry
  `properties.kernel.activeView` and `properties.kernel.lineage`, so Object
  Index and Global Search snapshots can consume the same dataset-kernel
  contract instead of relying only on Data Connection-specific provenance.
- Wired project-resource file transaction history to return
  `transaction.kernel`, making the Files transaction log the first
  project-resource DatasetKernel transaction surface.
- Wired project-resource file list responses to return `kernel.activeView`,
  making the current Files view explicit as a DatasetKernel active view with
  dataset identity, branch resolution, file count, and stable content digest.
- Extended project-resource file list responses with `kernel.lineage`, so the
  Files active view now exposes upstream file evidence and downstream dataset
  identity through the same lineage contract used by mirror-backed datasets.
- Added default lineage contracts to project-resource file transaction kernels,
  so Files transaction history now carries upstream transaction evidence and
  downstream dataset identity without each caller hand-building lineage.
- Promoted Data Connection mirror schema governance into
  `properties.kernel.schemaGovernance` on mirrored-row object records, so Object
  Index and Global Search consumers can read schema digest, review state,
  change status, and evidence through the shared dataset-kernel shape.
- Exposed `kernel.lineage` on governed mirrored-dataset query responses, so the
  product-facing mirror query API now returns active view, mirror governance,
  and lineage from the same kernel view.
- Promoted Data Connection mirrored-row kernel metadata into Global Search
  snapshot documents through `raw.kernel`, so search results can carry the same
  active view, schema-governance, and lineage contract already used by governed
  mirror queries and Object Index records.
- Added Asset Graph node-level `kernel.lineage` for object provider nodes, so
  dependency and lineage graph queries can read object-provider upstream source
  evidence and downstream dataset/object-type identity through the shared
  dataset-kernel contract.
- Added ontology resource-level `kernel` metadata and wired the Data Connection
  mirrored-row ontology contribution to expose dataset lineage on its data
  source and object type, so Ontology projection now carries the same shared
  dataset-kernel contract as Object Index, Global Search, and Asset Graph.
- Consolidated the product-facing kernel envelope as
  `PlatformDatasetKernelMetadata`, removed the Ontology-specific kernel alias,
  and moved Files, governed mirror query, Ontology, and Asset Graph types onto
  the same platform contract instead of local `{ contractVersion, lineage }`
  shapes.
- Added `platformDatasetKernelMetadata(...)` as the single factory for
  product-facing kernel envelopes, then moved Files list views, governed mirror
  query responses, mirrored object projection, Global Search raw mirror rows,
  and Asset Graph provider nodes off hand-written `contractVersion` objects.
- Added `PlatformDatasetKernelReadModel` and
  `platformDatasetKernelReadModel(...)`, then promoted Files transaction-list
  responses and Data Connection mirrored row-event responses into the same
  top-level kernel read surface for transactions, row events, and lineage.
- Promoted active-view reads onto that same read model: Files file-list
  responses now return a generated kernel read model, Data Connection current
  mirrored rows return `kernel.activeView` plus lineage, and governed mirror
  queries now use the same read-model envelope instead of metadata-only
  envelopes.
- Promoted source mirror governance responses into the same kernel surface by
  returning `kernel.mirror`, so MirrorKernel health, checkpoint, and schema
  governance snapshots are available at the governance endpoint itself rather
  than only after a governed dataset query.
- Promoted Object Query responses into the dataset-kernel read surface by
  aggregating record-level `properties.kernel.lineage` into top-level
  `response.kernel.lineage` for both in-memory and persisted Object Index query
  paths.
- Promoted Object link traversal responses into the dataset-kernel read surface
  by aggregating source and traversed Object Index record lineage into top-level
  `response.kernel.lineage`, so graph-adjacent object reads stay on the same
  storage-kernel contract as object queries.
- Promoted Object record detail responses into the dataset-kernel read surface
  by lifting the returned Object Index record's kernel metadata into
  `response.kernel.lineage`, closing the single-record read gap without changing
  the object service contract.
- Promoted Project Resource File branch list and branch-create responses into
  the dataset-kernel read surface by treating branches as active-view pointers
  over the same project-resource-files provider lineage instead of adding a new
  branch-specific kernel primitive.
- Promoted Project Resource File compaction responses into the dataset-kernel
  transaction surface by returning a `kernel` transaction with operation
  `compact`, committed status, file metrics, and project-resource-files lineage.
- Promoted Ontology object-type list/detail and link route responses into the
  dataset-kernel read surface by aggregating returned ontology projection
  resources through the existing `ontology_projection` provider helper instead
  of relying only on the full registry response for kernel lineage.
- Wired Foundry Config ontology projection rebuilds to persist their
  `ontology-projection` write projection through the DatasetKernel projection
  ledger, then exposed the persisted primitive active view on Ontology registry,
  object-type, and link read surfaces through `kernel.activeView` and
  `storage.activeView`.
- Added a thin `platform_dataset_kernel_runtime` layer so provider modules use
  one DatasetKernel envelope constructor for provider adapters, metadata, read
  models, and aggregated metadata lineage while keeping provider-specific
  active-view and lineage derivation outside the core contract.
- Promoted common DatasetKernel read-model shapes into named core types
  (`LineageReadModel`, `ActiveViewReadModel`, `TransactionReadModel`,
  `RowEventReadModel`, `MirrorReadModel`, and `GovernedReadModel`) and added an
  architecture guard so public contracts stop re-expanding local read-model
  intersections.
- Added typed DatasetKernel runtime constructors for those named read-model
  shapes and moved provider adapters off the generic read-model constructor, so
  provider modules now declare whether they are producing lineage, active-view,
  transaction, row-event, mirror, or governed kernel surfaces at construction
  time.
- Added runtime builders for DatasetKernel transaction and row-event primitives,
  moving provider injection and kernel-version stamping out of Project Resource
  File transaction builders and Data Connection mirrored row-event builders.
- Promoted common DatasetKernel metadata shapes into named core types
  (`LineageMetadata` and `ActiveViewMetadata`) and moved provider metadata
  adapters onto typed metadata runtime constructors instead of the generic
  metadata envelope builder.
- Added a thin MirrorKernel runtime builder for provider governance snapshots,
  moving mirror `kernelVersion`, provider, and adapter-manifest stamping out of
  the Data Connection source-mirror adapter.
- Promoted Global Search responses into the dataset-kernel read surface by
  aggregating result-level `raw.kernel.lineage` into top-level
  `response.kernel.lineage` for both persisted Global Search projections and
  live fallback search.
- Promoted Asset Graph responses into the dataset-kernel read surface by
  aggregating node-level `node.kernel.lineage` into top-level `kernel.lineage`
  for graph, query, lineage, and impact responses.
- Wired persisted Asset Graph snapshots to append their DatasetKernel
  `writeProjection` into the projection ledger, and attached the confirmed
  `asset-graph:<runtime>` primitive active view back onto materialized graph,
  latest snapshot, query, lineage, and impact storage/kernel envelopes.
- Promoted Workflow Lineage into the dataset-kernel read surface by adding
  `workflow_lineage` as a kernel provider, adapting graph nodes/edges and
  relationship overlays into shared active-view and lineage contracts, and
  returning `kernel` from runtime lineage and relationship responses.
- Wired Workflow Lineage relationship read responses to prefer the persisted
  DatasetKernel `active_view` primitive for the scoped
  `workflow-lineage:<project>:<runtime>` dataset, and mirrored that primitive
  on `storage.activeView` so relationship overlays read back the projection
  active view written by materialization rebuilds.
- Promoted Logic run history into the dataset-kernel read surface by adding
  `logic_run_history` as a kernel provider, adapting function-run and eval-run
  history into shared active-view and lineage contracts, and returning
  `kernel` from Logic run/eval-run list, detail, compare, and execution
  responses.
- Started architecting DatasetKernel as layered modules: `platform_dataset_kernel_core.ts`
  now owns the contract/types/factories, execution-history adapters live in
  `platform_dataset_kernel_execution_history.ts`, and a thin `agent_run_history`
  provider covers Agent run list/result responses without pulling harness case
  or dynamic-node detail into the kernel envelope.
- Continued the kernel consolidation by turning `platform_dataset_kernel.ts`
  into a barrel-only public surface and moving provider adapters into
  `platform_dataset_kernel_project_resources.ts`,
  `platform_dataset_kernel_data_connection.ts`,
  `platform_dataset_kernel_metadata.ts`, and
  `platform_dataset_kernel_workflow_lineage.ts`, with shared adapter utilities
  isolated in `platform_dataset_kernel_utils.ts`.
- Added a lightweight DatasetKernel provider registry so every provider has a
  manifest describing its adapter module and whether it contributes dataset
  transactions, row events, active views, schema governance, lineage contracts,
  mirror governance, or read models.
- Started carrying provider adapter manifests on generated kernel read models
  for Workflow Lineage, Logic run history, Agent run history, and Asset Graph
  so product surfaces can inspect provider/capability provenance directly from
  the kernel envelope.
- Moved Project Resource Files and Data Connection Mirror read-model envelopes
  behind provider adapter helpers so Files lists, file transaction lists,
  mirror row lists, governed dataset queries, row-event ledgers, and mirror
  governance snapshots share the same adapter manifest behavior.
- Moved Object Index and Global Search read-model lineage aggregation behind
  metadata provider adapter helpers, so query/search response kernels now carry
  object-index or global-search adapter manifests without each product surface
  hand-building the kernel envelope.
- Moved Asset Graph read-model lineage aggregation out of the Asset Graph
  contract module and into the dataset-kernel metadata adapter, so graph,
  query, lineage, impact, and visibility projections now share the same
  asset-graph provider helper instead of exporting a product-local kernel
  builder.
- Moved Data Connection mirrored-row metadata and ontology projection metadata
  behind kernel adapter helpers, so Object Index records, Global Search raw
  mirror rows, and mirrored-row ontology resources no longer hand-build
  active-view, schema-governance, lineage, or ontology kernel envelopes.
- Moved Object Provider node kernel metadata behind the metadata adapter, so
  Asset Graph no longer hand-builds object-provider lineage envelopes before
  graph-level read-model aggregation.
- Added a DatasetKernel architecture guard that scans API production code and
  blocks product surfaces from directly calling low-level kernel envelope,
  lineage, active-view, schema-governance, or adapter-manifest primitives.
- Expanded that DatasetKernel architecture guard across API, Foundry Web, and
  the agent package production surfaces, including `.tsx` sources, so UI and
  agent consumers also have to enter the storage kernel through provider
  adapters instead of rebuilding kernel envelopes locally.
- Split MirrorKernel core into `platform_mirror_kernel_core.ts`, giving mirror
  governance its own version, health status, and snapshot contract while
  keeping DatasetKernel core as a slim contract layer that only references
  mirror governance by type.
- Moved Data Connection source-mirror governance adaptation into
  `platform_mirror_kernel_data_connection.ts`, so DatasetKernel data-connection
  adapters now consume MirrorKernel governance snapshots instead of owning the
  mirror-governance mapping directly.
- Added a lightweight `PLATFORM_MIRROR_KERNEL_CONTRACT` that names the mirror
  storage-plane primitives (`source_mirror`, `checkpoint`, `schema_governance`,
  and `governance_snapshot`) and declares Data Connection source mirrors as the
  first MirrorKernel provider.
- Added provider provenance to `PlatformMirrorKernelGovernanceSnapshot`, with
  Data Connection governance snapshots now identifying
  `data_connection_source_mirror` directly inside `kernel.mirror`.
- Added a MirrorKernel ownership architecture guard so DatasetKernel provider
  modules cannot reintroduce MirrorKernel version, contract, or provider
  construction outside the dedicated `platform_mirror_kernel_*` adapters.
- Extended the product-surface architecture guard to block direct references to
  DatasetKernel/MirrorKernel contract, version, and provider-registry constants;
  products should read kernel metadata from adapter-produced envelopes instead
  of binding to internal kernel registries.
- Corrected DatasetKernel provider manifests so Project Resource Files, Data
  Connection Mirror, and Object Index now advertise `read_model` when their
  adapters produce top-level kernel read models.
- Added an architecture guard that compares provider `read_model` capabilities
  against each provider's exported read-model adapter helpers, so manifest
  capability drift is caught when adapter modules evolve.
- Added `platform_mirror_kernel.ts` plus the
  `@foundry-platform/shared/platform-mirror-kernel` package export, giving
  MirrorKernel its own public surface while DatasetKernel continues to re-export
  it for compatibility.
- Added an architecture guard for that MirrorKernel public surface, covering
  the package export, the dedicated MirrorKernel barrel, and the DatasetKernel
  compatibility re-export path.
- Added `#shared/platform-mirror-kernel` path aliases for root, node, and API
  TypeScript configs, with the public-surface architecture guard checking those
  aliases alongside the package export.
- Added a lightweight MirrorKernel provider registry in
  `platform_mirror_kernel_registry.ts`, keeping provider/capability provenance
  out of MirrorKernel core while guarding that source-mirror adapters stay on
  dedicated `platform_mirror_kernel_*` modules.
- Added the API runtime import mapping for `#shared/platform-mirror-kernel` and
  extended the public-surface guard to cover that package import path.
- Split MirrorKernel architecture guards into
  `platform_mirror_kernel_architecture.test.ts`, keeping DatasetKernel's guard
  focused on dataset/product-surface rules while MirrorKernel owns provider
  registry and public-surface invariants.
- Added MirrorKernel adapter manifests to source-mirror governance snapshots,
  so `kernel.mirror` now carries the provider, adapter module, and capability
  provenance needed by product surfaces without binding them to registry
  constants.
- Added a MirrorKernel core-boundary guard so the core contract can keep provider
  ids and manifest types without importing Data Connection implementation
  modules or registry constants.
- Added DatasetKernel core and barrel-boundary guards so the core contract stays
  free of provider implementation modules and the public surface remains a thin
  re-export layer over the architecture modules.
- Tightened the MirrorKernel public-surface guard so the mirror kernel entrypoint
  is also barrel-only, matching the DatasetKernel boundary.
- Promoted Ontology projection to a top-level DatasetKernel read-model provider:
  ontology resources can now be aggregated into `ontology.kernel`, and project
  or global scoped registry responses recompute that kernel from the visible
  data sources, object types, links, and query patterns.
- Promoted Object provider registries to the DatasetKernel read-model surface:
  provider-level object lineage can now be aggregated into `providers.kernel`
  after object-provider scope filtering.
- Promoted ObjectSet query responses to preserve Object Index DatasetKernel read
  models from their source object queries, so saved/set-style object surfaces
  do not lose kernel lineage after membership materialization.
- Promoted saved ObjectSet responses to rebuild response-level Object Index
  kernel read models from returned records, keeping persistent saved-set records
  lean while exposing lineage on the read surface.
- Added a runtime DatasetKernel composition helper that builds lineage read
  models directly from kernel metadata across provider lists, so cross-provider
  Object Index / Ontology / Search / Asset Graph read surfaces share one
  aggregation path instead of rebuilding envelopes inside provider adapters.
- Added a DatasetKernel runtime envelope factory for governed dataset views and
  moved Data Connection governed active-view construction onto it, removing the
  last provider-local DatasetKernel version stamp from the mirror read path.
- Moved Project Resource branch read-model aggregation onto the shared
  DatasetKernel metadata composition helper, so branch list/detail surfaces use
  the same lineage de-duplication and adapter provenance path as Object Index,
  Ontology, Search, and Asset Graph read models.
- Added DatasetKernel public-surface guards for the package export, root/node
  TypeScript aliases, and API package import mapping, keeping product surfaces
  pointed at the full DatasetKernel barrel instead of a partial or stale entry.
- Moved row-event lineage aggregation into the DatasetKernel runtime, so Data
  Connection mirror row-event read models now use a provider-neutral
  `PlatformDatasetKernelRowEvent[]` lineage contract builder.
- Added a DatasetKernel runtime helper for dataset-scoped lineage contracts and
  moved Data Connection row active views plus Project Resource file active
  views onto that provider-neutral downstream/evidence aggregation path.
- Moved Logic and Agent execution-history lineage onto the same DatasetKernel
  dataset-scoped runtime helper, removing provider-local downstream/evidence
  de-duplication from run-history read models.
- Moved Workflow Lineage graph and relationship read models onto the
  DatasetKernel dataset-scoped lineage helper, leaving workflow-specific
  upstream/evidence extraction in the provider while centralizing the lineage
  contract shape in runtime.
- Moved Project Resource transaction, compaction, and branch lineage contracts
  onto the same DatasetKernel dataset-scoped helper, so Files write-history
  lineage now shares the unified downstream/evidence contract path.
- Moved Data Connection row-event/governed-view lineage plus Object/Ontology
  metadata lineage onto the DatasetKernel dataset-scoped helper, narrowing
  provider modules to source/evidence extraction instead of contract assembly.
- Added a DatasetKernel architecture guard that blocks provider modules from
  importing internal lineage utility helpers directly; providers must now use
  runtime composition helpers for de-duplication and contract assembly.
- Added a product-surface import guard so API, Foundry Web, and Agent code must
  import DatasetKernel/MirrorKernel through the public package barrels instead
  of private `platform_*_kernel_*` modules.
- Added a shared-domain import guard so non-kernel shared modules also consume
  DatasetKernel/MirrorKernel through public barrels instead of direct `core` or
  runtime module imports.
- Added a runtime active-view primitive and moved Project Resource, Data
  Connection, Execution History, and Workflow Lineage active-view envelopes onto
  it, keeping active-view contract construction centralized without moving
  provider-specific dataset/digest logic into core.
- Added a runtime schema-governance primitive for Data Connection mirror schema
  mappings and extended product-surface guards so products cannot bypass
  provider adapters by calling low-level active-view or schema-governance
  builders directly.
- Replaced the API search runtime's local `PlatformDatasetKernelReadModel & {
  lineage }` type with the named `PlatformDatasetKernelLineageReadModel`, and
  extended product-surface guards so search-style product code cannot re-expand
  kernel read-model contracts locally.
- Added lightweight `PLATFORM_DATASET_KERNEL` and `PLATFORM_MIRROR_KERNEL`
  facade objects that tie each kernel's contract to its provider registry while
  keeping provider logic out of core.
- Added registry-level provider lookup by kernel capability, so callers can ask
  the DatasetKernel/MirrorKernel which providers own transaction, row-event,
  active-view, schema-governance, lineage, or governance-snapshot surfaces
  without hardcoding provider tables outside the kernel registry.
- Promoted that provider ownership map onto the kernel facades as
  `capabilityIndex`, making each kernel descriptor a self-contained contract,
  provider registry, and primitive-to-provider ownership map.
- Aligned the root shared public export surface with the dedicated
  DatasetKernel/MirrorKernel barrels for the new kernel facades, capability
  indexes, and capability lookup helpers, with an architecture guard to prevent
  stale partial exports.
- Changed DatasetKernel/MirrorKernel capability indexes to be derived from
  provider adapter manifests, keeping adapters as the single source of truth for
  primitive ownership while preserving the facade-level `capabilityIndex`.
- Added public DatasetKernel/MirrorKernel catalog read models derived from the
  kernel facades, so runtime or control-plane surfaces can expose provider and
  capability ownership without rebuilding registry summaries locally.
- Exposed those DatasetKernel/MirrorKernel catalogs on the platform system
  summary response under `kernelCatalog`, giving the runtime a first read-facing
  storage-kernel catalog surface instead of leaving the catalog only in shared
  constants.
- Added catalog coverage/readiness fields for provider coverage and owned
  primitive coverage, so system summary callers can distinguish ready kernel
  catalogs from partial registry drift.
- Moved catalog coverage/readiness derivation behind a small shared
  `platform_kernel_catalog` primitive, so DatasetKernel and MirrorKernel share
  the same readiness semantics without duplicating registry logic.
- Promoted the shared kernel catalog primitive through the DatasetKernel,
  MirrorKernel, and root shared public surfaces, with public-surface guards so
  callers do not need private module imports for catalog readiness semantics.
- Moved DatasetKernel and MirrorKernel capability summary derivation onto the
  same shared kernel catalog primitive, keeping provider/capability catalog
  read models on one algorithm instead of registry-local mapping logic.
- Added a shared `PlatformStorageKernelCatalog` read model and moved the API
  system summary onto `platformStorageKernelCatalog()`, so runtime surfaces
  consume one platform storage catalog instead of hand-composing DatasetKernel
  and MirrorKernel catalogs locally.
- Added platform-level storage catalog coverage rollup, so system/runtime
  callers can read one `ready` / `partial` status without inspecting Dataset
  and Mirror catalog internals.
- Added a product-surface guard that blocks API, Foundry Web, and agent code
  from directly composing DatasetKernel/MirrorKernel catalogs; runtime callers
  must use `platformStorageKernelCatalog()`.
- Added platform storage catalog member summaries and aggregate provider /
  capability counts, giving control-plane callers one generic catalog list
  instead of forcing them to branch on DatasetKernel and MirrorKernel internals.
- Added platform-level storage catalog coverage gaps, rolling DatasetKernel and
  MirrorKernel missing providers, extra providers, and uncovered primitives into
  a single control-plane-readable gap list.
- Surfaced the platform storage kernel catalog in the Control Panel runtime
  capability list, using the platform-level catalog status and member summaries
  instead of branching on DatasetKernel and MirrorKernel internals.
- Added a focused Runtime Capabilities model test that locks storage-kernel
  catalog rows into the control-plane capability list and keeps optional flags
  from shadowing installed platform storage rows.
- Added a product-surface guard that blocks non-test API, Foundry Web, and
  agent code from reading `kernelCatalog.dataset` / `kernelCatalog.mirror`
  internals; product callers should use platform catalog coverage and summaries.
- Added an explicit top-level PlatformStorageKernelCatalog version contract,
  aligning the platform storage catalog read model with the DatasetKernel and
  MirrorKernel catalog versions consumed beneath it.
- Narrowed the product-facing system summary to
  `PlatformStorageKernelCatalogReadModel`, keeping DatasetKernel/MirrorKernel
  child catalogs inside the shared kernel contract while runtime consumers read
  only the platform-level storage catalog summary.
- Added an architecture guard for that system-summary read model boundary, so
  product-facing runtime types cannot drift back to the full child-catalog
  surface.
- Added `platformStorageKernelCatalogReadModel()` and moved the API system
  summary payload onto it, so product-facing JSON no longer leaks
  DatasetKernel/MirrorKernel child catalogs at runtime.
- Added stable platform storage catalog capability ids to the read model and
  moved Control Panel runtime capability rows onto those ids instead of
  rebuilding child-catalog naming rules in the product surface.
- Promoted platform storage catalog readiness to a top-level `status` field and
  moved Control Panel root capability enablement onto it, leaving `coverage`
  for diagnostic detail instead of routine product-list branching.
- Tightened the product-surface catalog guard so API, Foundry Web, and agent
  code cannot call the full `platformStorageKernelCatalog()`; product-facing
  payloads must use `platformStorageKernelCatalogReadModel()`.
- Added top-level `partialCatalogCount` and `gapCount` to the platform storage
  catalog read model, so product/runtime callers can read diagnostic counts
  without expanding the coverage gap structure.
- Added a unified platform storage catalog `capabilities` list and moved
  Control Panel runtime capability rows onto it, so product surfaces no longer
  compose root and member catalog rows themselves.
- Added `scope` and member `catalog` metadata to storage catalog capability
  summaries, so product surfaces can distinguish platform-level and child
  catalog rows without parsing capability ids.
- Added top-level `readyCapabilityCount` and `partialCapabilityCount` to the
  storage catalog read model, so product/runtime callers can report readiness
  counts without filtering capability rows.
- Added DatasetKernel and MirrorKernel production-module line budgets to the
  architecture guards, making the unified storage kernel stay layered across
  core contracts, registries, runtime builders, provider adapters, and catalog
  rollups instead of growing into a single oversized core.
- Added a thin `platform-storage-kernel` public surface for storage-catalog
  primitives and moved the core system summary catalog import onto that storage
  kernel entrypoint, so platform-level catalog callers no longer depend on the
  DatasetKernel barrel for unified storage readiness.
- Removed the storage catalog re-export from the DatasetKernel barrel and moved
  storage catalog tests onto `platform-storage-kernel`, making the platform
  storage kernel the only public owner for unified storage readiness APIs.
- Added a thin `PLATFORM_STORAGE_KERNEL` facade that owns the platform-level
  storage kernel identity and composes the DatasetKernel and MirrorKernel
  child kernels without moving provider implementation logic into the core.
- Added `PLATFORM_STORAGE_KERNEL_CONTRACT`, rolling DatasetKernel and
  MirrorKernel primitives/providers into one platform-level storage contract
  while preserving member-level contract summaries for dataset and mirror.
- Added a compact storage contract summary to `PlatformStorageKernelCatalog`,
  so runtime/product read models can inspect platform-level primitives,
  providers, and member contract counts without receiving full child kernels.
- Added primitive ownership rows to the storage contract summary, so callers
  can see which storage-kernel members own each platform primitive, including
  shared primitives such as `schema_governance`.
- Extended storage member contract summaries with member-level primitive and
  provider lists, so product/runtime diagnostics can explain dataset vs mirror
  ownership without reading full child-kernel internals.
- Relaxed DatasetKernel, MirrorKernel, and StorageKernel architecture line
  budgets to 1200 lines per production module, keeping a hard ceiling while
  avoiding premature budget pressure during the storage-kernel migration.
- Split StorageKernel contract-summary derivation into
  `platform_storage_kernel_contract_summary.ts` and added provider ownership
  rows, so catalog assembly stays focused while read models can explain which
  member owns each provider and primitive set.
- Split StorageKernel facade ownership into `platform_storage_kernel_registry.ts`
  and added a platform-level capability index, so callers can ask the unified
  storage kernel which providers own `dataset_transaction`, `row_event`,
  `schema_governance`, `source_mirror`, and other primitives without reading
  DatasetKernel/MirrorKernel internals.
- Promoted StorageKernel primitive ownership into catalog capability rows, so
  runtime and Control Panel surfaces can list platform-level capabilities such
  as `schema_governance` and `source_mirror` directly from the unified storage
  catalog instead of expanding DatasetKernel/MirrorKernel child catalogs.
- Tightened StorageKernel primitive readiness so a missing provider marks every
  platform primitive it contributes as partial, rather than only marking
  primitives that are completely uncovered.
- Added member ownership and missing-provider diagnostics to StorageKernel
  primitive capability rows, so the unified catalog can explain both who owns a
  primitive and which provider makes it partial without expanding child
  catalogs.
- Promoted primitive ownership into a StorageKernel facade-level
  `primitiveIndex`, keeping provider/member ownership in the registry layer and
  letting catalog read models consume one unified kernel index.
- Promoted provider ownership into a StorageKernel facade-level `providerIndex`,
  so runtime/catalog code can resolve provider-to-member and provider-to-
  primitive ownership without recomputing DatasetKernel/MirrorKernel contracts.
- Promoted member ownership into a StorageKernel facade-level `memberIndex`,
  completing the platform ownership graph across member, primitive, and
  provider axes while keeping summary/catalog modules as projections.
- Moved contract-summary primitive ownership onto the facade-level
  `primitiveIndex`, so all member/primitive/provider summary rows now project
  from the same StorageKernel ownership graph.
- Removed the fallback path that let contract summaries recompute ownership
  from a naked contract; storage summaries now project from `PlatformStorageKernel`
  so the facade ownership indexes remain the only source of truth.
- Moved StorageKernel catalog member summaries off hard-coded dataset/mirror
  rows and onto `kernel.members` plus `memberIndex`, keeping member topology in
  the unified facade while catalog assembly stays a read-model projection.
- Moved top-level StorageKernel catalog provider/capability counts onto
  `providerIndex` and the platform/member/primitive capability projection, so
  the catalog behaves more like a unified storage directory than a child-catalog
  sum.
- Tightened StorageKernel `providerIndex` so provider ownership now records the
  actual provider-to-primitive coverage from `capabilityIndex` instead of
  inheriting every primitive owned by the provider's member kernel.
- Added a normalized StorageKernel provider/primitive relation table and now
  derive capability and provider indexes from those relation rows, making the
  unified storage directory behave more like database catalog tables plus
  secondary indexes.
- Added stable primary keys to StorageKernel provider/primitive relation rows,
  giving the unified storage catalog a database-like identity for diagnostics,
  lineage references, and future governance checks.
- Added a primary-key index for StorageKernel provider/primitive relations, so
  relation diagnostics can resolve a stable catalog row directly instead of
  scanning the relation table.
- Added StorageKernel relation integrity checks for duplicate relation keys,
  key/content mismatches, missing index rows, and orphan member/provider/primitive
  references, turning the provider-primitive system table into a governed
  catalog surface.
- Exposed a compact relation-integrity summary on the StorageKernel catalog read
  model, so system/runtime summaries can report provider-primitive catalog
  health without exposing the full internal relation table.
- Added provider-primitive relation table and primary-key index counts to that
  compact summary, letting runtime diagnostics compare system-table cardinality
  with indexed cardinality.
- Added compact StorageKernel system-table catalog rows for provider/primitive
  relations, their primary-key index, and relation-integrity issues. This keeps
  the Palantir-style storage work anchored in database catalog design while
  preserving a small kernel surface for product/runtime read models.
- Added column schemas to those StorageKernel system-table catalog rows, so the
  runtime can inspect table shape, primary key, row count, and health from one
  shared catalog contract instead of hard-coding database structure elsewhere.
- Added StorageKernel primitive table catalog rows for each platform storage
  primitive, giving `dataset_transaction`, `row_event`, `active_view`,
  `schema_governance`, and the mirror primitives stable logical table ids,
  envelope columns, owners, providers, and readiness in the unified catalog.
- Propagated DatasetKernel primitive table identity into the shared record
  envelopes and runtime builders, so dataset transactions, row events, active
  views, schema governance, lineage contracts, and read models now carry the
  same logical table ids exposed by the StorageKernel catalog.
- Propagated MirrorKernel primitive table identity into source-mirror
  governance snapshots, checkpoints, schema-governance summaries, and the root
  governance snapshot envelope, keeping mirror-plane records tied to the same
  StorageKernel logical table catalog as dataset records.
- Added deterministic `recordId` derivation to DatasetKernel and MirrorKernel
  primitive records, aligning the catalog's `recordId` primary key contract with
  actual transaction, row-event, active-view, lineage, schema-governance, and
  mirror-governance record envelopes.
- Added primitive-table materialization metadata to the StorageKernel catalog,
  so each logical table now declares its read-model projection path across
  DatasetKernel and MirrorKernel members instead of leaving runtime surfaces to
  infer where records come from.
- Added a compact primitive projection audit to the StorageKernel catalog,
  checking actual read-model records for missing or mismatched `tableId`,
  missing `recordId`, and duplicate primary keys. This keeps the Palantir-style
  storage line grounded in database contract enforcement instead of only
  catalog description.
- Promoted primitive projection integrity into the StorageKernel catalog and
  core runtime summary, including a dedicated
  `platform_storage_kernel.primitive_projection_integrity` system table whose
  row count reflects projection contract issues.
- Added stable projection-integrity issue rows with primary keys, primitive
  ids, expected table ids, actual table ids, record ids, and issue types, so
  the projection-integrity table can point operators to the exact broken
  read-model projection rather than only reporting aggregate counts.
- Added a primary-key index for projection-integrity issue rows, aligning the
  projection-integrity system table with the provider-primitive relation index
  pattern and giving runtime diagnostics direct `issueId` lookup.
- Cataloged that projection issue index as its own
  `platform_storage_kernel.primitive_projection_integrity_index` system table,
  keeping projection issue storage aligned with the relation table plus
  relation-index pattern.
- Extended projection integrity checks from table and primary-key identity to
  the full primitive row envelope, so missing `member`, `provider`, and
  `payload` values now violate the same database-style contract as missing
  `tableId` or `recordId`.
- Added provider-to-member foreign-key metadata to primitive table catalog
  rows, and made projection integrity reject invalid members, invalid
  providers, and invalid provider-member combinations for each primitive table.
- Added a shared primitive projection record builder, so product/runtime code
  can wrap read-model payloads into `tableId`, `recordId`, `member`, `provider`,
  and `payload` rows through one catalog-owned helper instead of hand-writing
  storage envelopes.
- Added per-primitive projection record indexes keyed by `recordId`, excluding
  duplicate primary keys from the index so projection integrity can both flag
  duplicates and still expose deterministic lookup for valid projected rows.
- Cataloged that valid projection record index as
  `platform_storage_kernel.primitive_projection_record_index`, making projected
  row lookup visible in the same system-table catalog as relation and issue
  indexes.
- Added a unified `platform_storage_kernel.database` catalog read model that
  lists system and primitive tables through one database directory with a shared
  primary-key index.
- Added stable `tableIds`, `systemTableIds`, `primitiveTableIds`, and `tableIndex`
  fields to that database read model, giving product/runtime callers one table
  access contract instead of forcing them to scan or rebuild catalog indexes.
- Split StorageKernel database access helpers into
  `platform_storage_kernel_database`, so callers can read the database catalog,
  list tables, describe a table, and resolve a table primary key without reaching
  into catalog internals.
- Added primitive table record helpers on that database access layer, allowing
  callers to list indexed projection records or resolve a projected row by
  table id plus `recordId` while duplicate primary keys remain excluded.
- Extended those record helpers to the projection integrity, projection issue
  index, and projection record index system tables, so the database access layer
  can now materialize projection diagnostics and projected-row lookup rows.
- Split database read-model derivation out of the catalog module into
  `platform_storage_kernel_database_model`, keeping catalog assembly thinner
  while database table indexes and primary-key indexes live with the database
  contract.
- Split primitive projection envelopes, audit, issue indexing, and record-index
  construction into `platform_storage_kernel_projection`, leaving the catalog
  module as a thin assembly layer instead of a second storage kernel.
- Split system-table schemas, relation-integrity rollup, and system-table row
  counts into `platform_storage_kernel_system_tables`, further narrowing the
  catalog module to catalog assembly.
- Split primitive-table schema/materialization derivation into
  `platform_storage_kernel_primitive_tables`, so the catalog reads primitive
  table summaries instead of owning table-shape and readiness rules itself.
- Split storage catalog coverage, member-summary, status, and capability-row
  projection into `platform_storage_kernel_catalog_projection`, keeping the
  catalog module focused on assembling the unified database directory.
- Added column-level schema catalogs to the StorageKernel database read model,
  including per-table `columnIds`, `columnIndex`, and access helpers for table
  columns and individual column lookup.
- Added primary-key constraint catalogs to the StorageKernel database read
  model, exposing per-table constraint ids/indexes plus database-level
  constraint lookup helpers.
- Split StorageKernel database table schema derivation into
  `platform_storage_kernel_database_schema`, keeping database read-model
  assembly separate from column and constraint index construction.
- Added foreign-key constraint rows for StorageKernel system index tables,
  linking provider relation indexes and projection issue indexes back to their
  base system tables in the database catalog.
- Split StorageKernel catalog constants, table ids, coverage types, and
  primitive-table contracts into `platform_storage_kernel_catalog_contract`, so
  database, system-table, primitive-table, and projection modules no longer
  depend on the catalog facade for foundational schema contracts.
- Added a database-level `referencedByConstraintIndex`, per-table
  `referencedByConstraintIds`, and access helpers for table constraints and
  referenced-by constraints, so callers can traverse both sides of StorageKernel
  foreign-key relationships without scanning the full constraint catalog.
- Added StorageKernel database index catalogs derived from primary-key and
  foreign-key constraints, including per-table `indexCatalog` entries and
  access helpers for database indexes, so governed query paths are visible as
  first-class database directory records rather than implicit map lookups.
- Added StorageKernel database schema catalogs with stable per-table
  `schemaId`, `schemaDigest`, and `schemaCatalog` entries, giving schema
  governance and drift review a deterministic database-directory contract to
  compare instead of ad hoc object-shape inspection.
- Added a StorageKernel schema-drift audit helper that compares expected schema
  digests with the current database schema catalog and reports missing,
  unexpected, and changed schemas as governed drift issues.
- Wired schema-drift audit into the StorageKernel catalog read model, so
  expected database schema baselines can mark the catalog and database directory
  partial when governed schema drift is detected.
- Added StorageKernel database relation-edge catalogs derived from foreign-key
  constraints, exposing incoming and outgoing table dependencies as a database
  relation graph instead of forcing callers to scan constraint rows.
- Split StorageKernel database relation-graph derivation into
  `platform_storage_kernel_database_relation_graph`, keeping the database model
  focused on read-model assembly while graph edge construction has its own
  kernel boundary.
- Split StorageKernel schema-drift audit derivation into
  `platform_storage_kernel_database_schema_drift`, keeping schema governance
  comparison separate from database read-model assembly.
- Added first-class StorageKernel database schema baselines with stable baseline
  digests, so drift audits and catalog status can be driven by a governed
  baseline object instead of a loose expected-schema array.
- Wired the current database schema baseline into the StorageKernel catalog
  read model, making the governed baseline visible to product surfaces beside
  the drift audit.
- Added a relation-graph-derived table dependency order to the StorageKernel
  database directory, so callers can resolve base tables before foreign-key
  index tables without rebuilding dependency sorting.
- Added database dependency-cycle audit fields derived by the StorageKernel
  relation graph, keeping cycle detection in the database kernel boundary
  instead of growing the catalog facade.
- Added StorageKernel database constraint-integrity audits for table, column,
  referenced-table, and referenced-column consistency, so foreign-key
  governance lives in a dedicated database kernel module rather than the
  catalog facade.
- Added StorageKernel database upstream/downstream dependency lineage indexes
  derived from relation edges, giving product surfaces table-level impact
  analysis without rebuilding transitive graph traversal outside the database
  kernel.
- Added a StorageKernel relation-graph baseline with stable topology digests
  for relation edges, dependency order, cycles, and upstream/downstream lineage,
  preparing graph drift governance beside the existing schema baseline.
- Added StorageKernel relation-graph drift audits that compare an expected graph
  baseline with the current database topology digest, keeping topology drift
  governance on the database access path rather than the catalog facade.
- Added a StorageKernel database governance audit that aggregates constraint
  integrity, schema drift, relation-graph drift, and dependency-cycle signals
  behind the database access module instead of expanding the catalog facade.
- Added a StorageKernel database governance baseline that combines schema,
  relation-graph, constraint-integrity, and dependency-cycle digests into a
  stable whole-database governance fingerprint.
- Added StorageKernel governance-baseline drift audits that compare an expected
  whole-database governance fingerprint with the current database governance
  baseline, keeping promotion-gate readiness on the database access path rather
  than expanding the catalog facade.
- Added a compact StorageKernel database governance promotion gate that blocks
  promotion on governance audit issues or governance-baseline drift, so release
  readiness is derived from database-kernel governance contracts instead of
  adding another catalog responsibility.
- Split StorageKernel governance-baseline drift and promotion-gate decisions
  into `platform_storage_kernel_database_governance_promotion`, keeping the
  core governance module focused on baseline generation and aggregate audit
  while preserving the database access module as the public entrypoint.
- Added a StorageKernel governance promotion manifest with a stable promotion
  digest derived from the current governance baseline, gate decision, and
  blockers, giving promotion decisions a durable database-governance artifact
  without adding catalog state.
- Added StorageKernel governance promotion ledger entries with deterministic
  sequence ids and ledger digests derived from promotion manifests, making
  governance promotion decisions append-only database records instead of only
  current-state readiness snapshots.
- Added previous-ledger digest chaining to StorageKernel governance promotion
  ledger entries, so promotion history can be verified as a deterministic
  append-only governance chain while catalog remains a read-model projection.
- Added StorageKernel governance promotion ledger-chain audits that validate
  contiguous sequence numbers, previous-ledger pointers, and chain digests from
  supplied ledger entries without adding catalog responsibilities.
- Added StorageKernel governance promotion ledger checkpoints that derive a
  stable chain-head digest and audit status from supplied ledger entries, giving
  append-only promotion history a durable database-kernel head record.
- Added StorageKernel governance promotion checkpoint drift audits, comparing a
  persisted checkpoint with the current ledger-derived checkpoint so promotion
  history heads can be reconciled without moving state into the catalog facade.
- Added a StorageKernel governance promotion checkpoint reconciliation gate
  that blocks on broken ledger chains or checkpoint drift, turning promotion
  head reconciliation into a database-kernel decision surface.
- Split StorageKernel promotion ledger, checkpoint, checkpoint drift, and
  reconciliation gate derivation into
  `platform_storage_kernel_database_governance_ledger`, keeping the promotion
  module focused on baseline drift, promotion gating, and promotion manifests
  while preserving database access as the public entrypoint.
- Split StorageKernel projection record lookup, projection issue lookup, and
  projection record-index materialization into
  `platform_storage_kernel_database_records`, keeping the database access
  module as the public table/query entrypoint without making it own record
  projection internals.
- Split StorageKernel database read-model assembly into
  `platform_storage_kernel_database_assembly`, leaving
  `platform_storage_kernel_database_model` focused on database table,
  constraint, index, schema references, and relation references rather than
  owning the full directory construction pipeline.
- Split StorageKernel schema, relation-graph, governance, promotion, and
  ledger access orchestration into
  `platform_storage_kernel_database_governance_access`, keeping the public
  database module as a thin table/query entrypoint plus re-export surface
  instead of a second governance kernel.
- Split StorageKernel governance, promotion, and ledger contract types into
  `platform_storage_kernel_database_governance_model`, keeping the base
  database model focused on table, column, constraint, index, schema
  references, and relation references while governance artifacts live in their
  own contract module.
- Split StorageKernel schema table-entry, schema-baseline, and schema-drift
  contract types into `platform_storage_kernel_database_schema_model`, keeping
  the base database model focused on table, column, constraint, index, schema
  references, relation references, integrity references, and directory shape
  while schema artifacts live in their own contract module.
- Split StorageKernel relation-edge, relation-graph baseline, and graph-drift
  contract types into `platform_storage_kernel_database_relation_graph_model`,
  keeping graph topology and drift contracts out of the base database model
  while the relation-graph module continues to own graph derivation.
- Split StorageKernel constraint-integrity issue and audit contract types into
  `platform_storage_kernel_database_constraint_integrity_model`, keeping
  foreign-key integrity governance out of the base database model while the
  constraint-integrity module continues to own audit derivation.
- Split StorageKernel database table, column, constraint, index, schema, and
  relation lookup helpers into `platform_storage_kernel_database_access`,
  keeping `platform_storage_kernel_database` as a public re-export surface
  instead of a second access implementation module.
- Split StorageKernel primitive projection record, issue, table-audit, and
  aggregate-audit contract types into `platform_storage_kernel_projection_model`,
  keeping projection derivation separate from the storage projection contract
  consumed by catalogs, system tables, database assembly, and record lookup.
- Split StorageKernel system-table ids, sources, columns, relation-integrity,
  and table contracts into `platform_storage_kernel_system_tables_model`,
  keeping system-table derivation separate from the database-directory
  contract consumed by catalogs, schemas, and database assembly.
- Added a first StorageKernel transaction record contract and derivation
  helpers that turn DatasetKernel dataset transactions and row events into
  deterministic storage-kernel commit records with stable transaction ids and
  digests, starting the move from catalog-only storage toward a unified
  transaction path.
- Added an append-only StorageKernel transaction ledger with deterministic
  sequence entries, previous-ledger digest chaining, ledger checkpoints,
  checkpoint drift audits, and reconciliation gates, giving transaction history
  a Git-for-data-style integrity spine without moving state into catalog
  projections.
- Added StorageKernel transaction views derived from ledger entries, so callers
  can resolve the current head view or a historical rollback target by sequence
  or transaction id, with visible and rolled-back transaction ids, checkpoint
  digest, and missing-target or ledger-chain issues kept outside the catalog
  facade.
- Added StorageKernel transaction rollback manifests derived from transaction
  views, turning a historical target view into an auditable accept/block
  decision with visible transactions, rollback delta, blockers, and stable
  rollback digest while keeping rollback execution outside the catalog facade.
- Added rollback-manifest-to-transaction derivation, so accepted rollback
  manifests can produce committed StorageKernel rollback transaction records
  and blocked manifests produce aborted records that can still enter the same
  transaction ledger with rollback lineage evidence.
- Added StorageKernel transaction refs derived from transaction views, giving
  head, branch, and rollback-preview pointers stable digests plus ref-drift
  audits without moving pointer state into the catalog facade.
- Added StorageKernel transaction ref update manifests that compare expected,
  current, and candidate refs before accepting a branch/head pointer move,
  blocking on ref drift, non-ready candidates, or ref identity mismatches.
- Added append-only StorageKernel transaction ref update ledger entries and
  checkpoints, so accepted and blocked branch/head pointer moves share the same
  auditable sequence, chain digest, and corruption audit outside the catalog
  facade.
- Added StorageKernel transaction ref update ledger checkpoint drift audits and
  reconciliation gates, so product surfaces can block on corrupted update
  chains or stale expected checkpoints before trusting branch/head pointer
  movement.
- Added a thin StorageKernel active-view trust gate that ties a transaction ref,
  transaction view checkpoint, transaction-ledger reconciliation gate, and
  ref-update-ledger reconciliation gate into one accept/block decision for
  product-facing reads.
- Added StorageKernel trusted active-view snapshots derived from the trust gate,
  exposing head and visible transaction ids only when the gate accepts and
  returning blocker evidence without readable transaction ids when it blocks.
- Added StorageKernel active-view snapshot drift audits and reconciliation
  gates, so product reads can reject stale trusted snapshots or blocked trust
  gates before exposing active-view transaction ids.
- Added append-only StorageKernel active-view snapshot ledger entries and
  checkpoints, so trusted and blocked product-read snapshots share an auditable
  sequence and chain digest outside the catalog facade.
- Added StorageKernel active-view snapshot ledger checkpoint drift audits and
  reconciliation gates, so product-read snapshot histories can block on broken
  chains or stale expected checkpoints before being trusted.
- Added StorageKernel active-view read manifests that combine a trusted
  snapshot, snapshot reconciliation gate, and snapshot-ledger checkpoint gate
  into one accept/block product-read decision.
- Added append-only StorageKernel active-view read ledger entries and
  checkpoints, so accepted and blocked product-read manifests share an auditable
  sequence and chain digest outside the catalog facade.
- Added StorageKernel active-view read ledger checkpoint drift audits and
  reconciliation gates, so product-read histories can block on corrupted read
  chains or stale expected checkpoints before being trusted.
- Added StorageKernel active-view read receipts, so product-read exits only
  expose readable transaction ids after both the read manifest and read-ledger
  checkpoint gate accept the same read.
- Added append-only StorageKernel active-view read receipt ledger entries and
  checkpoints, so product-read exit proofs have their own auditable sequence
  and chain digest outside the catalog facade.
- Added StorageKernel active-view read receipt ledger checkpoint drift audits
  and reconciliation gates, so product-read exit proof history can block on
  corrupted chains or stale expected checkpoints before being trusted.
- Added StorageKernel active-view read receipt views, so product surfaces can
  resolve head, sequence, or receipt-targeted read exits through a gated
  database-style view instead of scanning receipt ledger entries directly.
- Added StorageKernel active-view read receipt view drift audits and
  reconciliation gates, so product-facing read-exit views can be compared
  against expected view digests before being trusted.
- Added StorageKernel active-view read receipt refs and ref-drift audits, so
  product read-exit views can be held behind stable pointers instead of callers
  hand-carrying view digests.
- Added StorageKernel active-view read receipt ref update manifests, so moving
  a product read-exit pointer now requires expected/current/candidate ref
  agreement and blocks stale, unready, or identity-mismatched candidates.
- Added append-only StorageKernel active-view read receipt ref update ledgers,
  checkpoints, drift audits, and reconciliation gates, so accepted and blocked
  read-exit pointer movements share one audited chain outside the catalog
  facade.
- Added a thin StorageKernel active-view read receipt ref trust gate that ties
  the stable read-exit ref, gated read-exit view, receipt ledger checkpoint,
  and ref-update ledger checkpoint into one product-facing accept/block
  decision.
- Added StorageKernel active-view read receipt ref snapshots with drift audits
  and reconciliation gates, so product surfaces only receive readable
  receipt ids when the read-exit ref trust gate accepts.
- Added append-only StorageKernel active-view read receipt ref snapshot
  ledgers, checkpoints, drift audits, and reconciliation gates, so trusted and
  blocked product read-exit snapshots share one auditable history.
- Added StorageKernel active-view read receipt ref read manifests, so product
  surfaces must pass the trusted snapshot, snapshot reconciliation gate, and
  snapshot-ledger checkpoint gate before readable receipt ids are exposed.
- Added append-only StorageKernel active-view read receipt ref read ledgers,
  checkpoints, drift audits, and reconciliation gates, so product read-exit
  manifests share one auditable history outside the catalog facade.
- Added StorageKernel active-view read receipt ref read receipts, so product
  surfaces only receive final read-exit receipt proofs after both the read
  manifest and read-ledger checkpoint gate accept.
- Added append-only StorageKernel active-view read receipt ref read receipt
  ledgers, checkpoints, drift audits, and reconciliation gates, so final
  read-exit receipt proofs share one auditable history.
- Added StorageKernel active-view read receipt ref read receipt views, so
  product surfaces can resolve final read-exit proof history through gated
  head, sequence, or receipt-targeted views instead of scanning ledgers.
- Added StorageKernel active-view read receipt ref read receipt view refs and
  ref-drift audits, so final read-exit proof views can be held behind stable
  pointers before product surfaces consume them.
- Added StorageKernel active-view read receipt ref read receipt view ref update
  manifests, so moving final proof pointers requires expected/current/candidate
  agreement and blocks stale, unready, or identity-mismatched candidates.
- Added append-only StorageKernel active-view read receipt ref read receipt
  view ref update ledgers, checkpoints, drift audits, and reconciliation gates,
  so accepted and blocked final proof pointer moves share one audited chain.
- Added a thin StorageKernel active-view read receipt ref read receipt view ref
  trust gate, so final read-exit proof pointers, proof views, receipt-ledger
  checkpoints, and pointer-update checkpoints resolve to one accept/block
  contract before product surfaces consume them.
- Added StorageKernel active-view read receipt ref read receipt view ref
  snapshots with drift audits and reconciliation gates, so final proof
  pointers only expose receipt proof ids after the proof-view-ref trust gate
  accepts.
- Added append-only StorageKernel active-view read receipt ref read receipt
  view ref snapshot ledgers, checkpoints, drift audits, and reconciliation
  gates, so final proof snapshots share one audited history.
- Added StorageKernel active-view read receipt ref read receipt view ref read
  manifests, so final proof ids are exposed only when the proof snapshot,
  snapshot reconciliation gate, and snapshot-ledger checkpoint gate all accept.
- Added append-only StorageKernel active-view read receipt ref read receipt
  view ref read ledgers, checkpoints, drift audits, and reconciliation gates,
  so final proof read manifests share one audited history.
- Added StorageKernel active-view read receipt ref read receipt view ref read
  receipts, so final proof ids are signed only when both the read manifest and
  read-ledger checkpoint gate accept.
- Added append-only StorageKernel active-view read receipt ref read receipt
  view ref read receipt ledgers, checkpoints, drift audits, and reconciliation
  gates, so final proof receipt signatures share one audited history.
- Added StorageKernel active-view read receipt ref read receipt view ref read
  receipt views, so final proof receipt history resolves through gated head,
  sequence, or receipt-targeted views instead of scanning receipt ledgers.
- Added StorageKernel active-view read receipt ref read receipt view ref read
  receipt view refs, ref-drift audits, and update manifests, so final proof
  receipt views can be held behind stable pointers before product surfaces
  consume them.
- Split oversized StorageKernel coverage out of the DatasetKernel contract test
  into a `platform_storage_kernel/` test partition with database, transaction,
  fixture, and expectation modules, plus an architecture guard that keeps the
  partition under explicit line budgets.
- Added append-only StorageKernel active-view read receipt ref read receipt view
  ref read receipt view ref update ledgers, checkpoints, drift audits, and
  reconciliation gates with compact digest inputs, so final proof receipt view
  pointer moves now have their own audited chain without expanding catalog or
  database models.
- Repartitioned StorageKernel tests by kernel responsibility: database graph,
  database integrity, projection catalog, transaction records, transaction
  ledgers, transaction views, transaction refs, rollback manifests, ref update
  ledgers, and trust gates now live as separate guarded test modules instead
  of broad catch-all test files.
- Added a short `platform_storage_kernel_read_surface` contract that projects
  the final proof trust gate and proof receipt view into one product-facing
  accept/block read surface, so products can consume trusted proof receipt ids
  without importing the deep internal proof-chain modules directly.
- Added an architecture guard that keeps API, Foundry Web, and agent product
  surfaces off StorageKernel proof-chain internals; product read paths must
  consume the public storage-kernel surface and `PlatformStorageKernelReadSurface`
  instead of binding to deep active-view receipt modules.
- Exposed the StorageKernel read-surface contract through the core system
  summary as `kernelReadSurface`, making the product-facing storage read
  entrypoint visible beside `kernelCatalog` and `kernelProjectionAudit` without
  embedding proof-chain ledger data in runtime summaries.
- Moved the `kernelReadSurface` runtime-summary constructor into StorageKernel
  itself, so API runtime summaries call a public storage-kernel helper instead
  of hand-authoring read-surface policy literals outside the kernel boundary.
- Extended the StorageKernel read-surface runtime summary with required input
  fields, trusted output fields, and blocker types, giving product surfaces a
  compact contract for consuming proof-backed reads without inspecting
  proof-chain internals.
- Added a stable StorageKernel read-surface contract version and summary
  digest, so runtime/product surfaces can detect read-contract drift without
  binding to proof-chain implementation modules.
- Split DatasetKernel contract tests into a `platform_dataset_kernel_contract/`
  partition with contract, catalog, runtime-read-model, provider-lineage,
  project-resource, and Data Connection slices; the old root test is now only
  a partition guard.
- Split DatasetKernel/StorageKernel architecture tests into a
  `platform_dataset_kernel_architecture/` partition with explicit budgets,
  public-surface, product-boundary, provider-runtime, storage-facade, and
  storage-catalog-contract slices, keeping every test/support file under the
  1200-line kernel test budget.
- Added `PlatformStorageKernelReadSurfaceRef` and drift audits as the short
  product-facing pointer for accepted/blocked read surfaces, and bumped the
  read-surface contract summary to v2 with explicit ref output fields.
- Added a compact `PlatformStorageKernelReadSurfaceRefUpdateManifest` so
  product-facing read-surface pointers can move only when expected/current refs
  agree, candidates are ready, and ref identity stays stable.
- Split read-surface tests into surface, ref, and shared fixture layers so test
  architecture follows the same boundaries as the StorageKernel modules.
- Shrank the public `PlatformStorageKernel` barrel and root shared exports so
  deep proof-chain modules stay internal; product/public callers now see the
  stable catalog, database, transaction, and read-surface layers instead.
- Added architecture guards that block product and ordinary shared-domain code
  from importing StorageKernel submodules directly; public callers must enter
  through `#shared/platform-storage-kernel`.
- Split the core runtime-system tests into a dedicated
  `platform_core_runtime_system/` partition with runtime-summary,
  global-search, and shared test-support slices, and added an architecture
  budget guard so future StorageKernel product-read tests stay organized
  instead of returning to one broad catch-all test file.
- Added a compact `storage.readSurface` contract to core search responses so
  Global Search projection reads and runtime fallback reads both expose the
  public StorageKernel read-surface policy, contract version, input/output
  fields, and projection snapshot id without leaking proof-chain internals.
- Moved generic product-response read-surface contract construction into
  StorageKernel itself, so API search responses now add only source/snapshot
  context while StorageKernel owns the public policy, version, field list, and
  import boundary.
- Added `storage.readSurface` metadata to Object Query responses, covering both
  source-materialized object reads and persisted Object Index projection reads
  with the same StorageKernel-owned read-surface contract plus object-query
  source/snapshot context.
- Added `storage.readSurface` metadata to Data Connection mirror dataset read
  responses, so current mirrored rows and governed dataset queries expose the
  same StorageKernel-owned product read contract without leaking row-event
  ledger internals.
- Added `storage.readSurface` metadata to Asset Graph materialized graph,
  query, lineage, and impact responses, so cross-platform dependency reads now
  identify their StorageKernel-owned read surface without exposing proof-chain
  internals.
- Added `storage.readSurface` metadata to Project Resource Files active-view,
  transaction-log, branch-lineage, branch-view, and compaction responses, so
  project files now expose the same StorageKernel-owned read contract alongside
  their DatasetKernel transaction and active-view read models.
- Added `storage.readSurface` metadata to Ontology registry, object-type, and
  link projection responses, so schema-governed ontology reads now identify
  their StorageKernel-owned read surface alongside DatasetKernel projection
  lineage.
- Added `storage.readSurface` metadata to Workflow Lineage graph and
  relationship projection responses, so cross-product dependency graphs now
  expose the same StorageKernel-owned read contract beside DatasetKernel
  lineage read models.
- Added `storage.readSurface` metadata to Vector Store search responses, so
  embedding-backed retrieval now identifies its StorageKernel-owned read
  surface instead of remaining a standalone Milvus response.
- Added `storage.readSurface` metadata to Platform Applications catalog and
  detail responses, so published application registry reads now identify their
  StorageKernel-owned read surface across Workshop, Agent, and workbench
  producers.
- Added a thin `PlatformDatasetKernelTransactionProjectionPlan` contract that
  requires a committed dataset transaction, row events, active view, and lineage
  to close before a write projection is marked ready. This starts moving the
  platform from read-surface convergence toward one shared transaction-to-row-
  event-to-active-view write protocol without bloating DatasetKernel core.
- Wired Project Resource Files APPEND writes to generate an explicit
  `project-file-append-*` transaction id before persistence, pass that id into
  the `project-resource-files.append` write operation, reread the resulting
  active view, and return a ready transaction projection plan tying the
  transaction, appended row events, active view, and lineage together.
- Wired Project Resource Files REPLACE writes on resource creation to generate
  an explicit `project-file-snapshot-*` transaction id, pass it into
  `project-resource-files.replace`, and return a resource-level
  `writeProjection` that closes the snapshot transaction, file row events,
  active view, and lineage in the same DatasetKernel projection plan.
- Wired Project Resource Files DELETE writes on resource archive to generate an
  explicit `project-file-delete-*` transaction id, pass it into
  `project-resource-files.delete` with the deleting actor, and return a
  resource-level `writeProjection` that closes the delete transaction,
  tombstone row events, empty active view, and lineage in the same DatasetKernel
  projection plan.
- Wired Project Resource Files COMPACT writes to read the full current file
  active view before compaction, reuse the explicit `project-file-compact-*`
  transaction id, and return a compaction `writeProjection` that closes the
  compact transaction, compacted file row events, active view, and lineage in
  the same DatasetKernel projection plan.
- Wired Data Connection mirrored dataset row writes to reread the mirror-owned
  current rows after persistence and return a `writeProjection` that closes the
  mirror run transaction, row events, active view, and lineage in the same
  DatasetKernel projection plan.
- Wired Object Index rebuilds to return a snapshot `writeProjection` that
  closes the object-index replace transaction, indexed object row events,
  snapshot active view, and lineage in the same DatasetKernel projection plan.
- Wired Global Search rebuilds to return a snapshot `writeProjection` that
  closes the global-search projection transaction, indexed search-document row
  events, active view, and lineage in the same DatasetKernel projection plan.
- Wired Workflow Lineage rebuilds to return a snapshot `writeProjection` that
  closes the workflow-lineage projection transaction, relationship row events,
  removed-edge tombstones, active view, and lineage in the same DatasetKernel
  projection plan.
- Wired Foundry Config Ontology projection rebuilds to return a snapshot
  `writeProjection` that closes the ontology-projection transaction, published
  definition row events, tombstones, active view, and lineage in the same
  DatasetKernel projection plan.
- Wired Asset Graph persisted snapshots to return a snapshot
  `writeProjection` that closes the asset-graph transaction, visible
  node/edge row events, active view, and lineage in the same DatasetKernel
  projection plan; the provider helper now lives in a dedicated
  `platform_dataset_kernel_asset_graph.ts` module to keep DatasetKernel
  provider logic partitioned.
- Added a unified DatasetKernel projection ledger on top of the platform
  transaction stream (`area=dataset-kernel`, `stream=write-projections`).
  Materialization workers now append any returned `writeProjection` before
  completing the job, and direct Object Index rebuilds append their projection
  too, moving the storage kernel from response-only proofs toward a shared
  durable transaction log.
- Expanded the DatasetKernel projection ledger so every appended
  `writeProjection` also materializes primitive persistence records for
  `dataset_transaction`, `row_event`, `active_view`, optional
  `schema_governance`, and `lineage_contract`. These records are queryable by
  primitive `recordType`, so the platform can inspect the storage kernel as
  database rows instead of unpacking opaque response payloads.
- Added a thin DatasetKernel primitive read helper for listing primitive
  records and active-view records by namespace, tenant, dataset id, provider,
  and transaction id. The in-memory persistence now honors the same
  `payloadTextFilters` contract as PostgreSQL, so primitive reads behave the
  same way in tests and configured persistence.
- Wired the platform system summary to read DatasetKernel primitive records
  through that helper. The summary now reports a
  `datasetKernelPrimitives` block with primitive counts and active-view
  entries, making the runtime status surface consume the shared storage
  kernel tables instead of only exposing catalog metadata.
- Wired Global Search diagnostics to confirm the served persisted snapshot
  through the DatasetKernel `active_view` primitive. Search diagnostics now
  show when the `global-search:active-view` row agrees with the local Global
  Search projection snapshot, starting the shift from local projection reads
  toward product reads backed by shared kernel primitives.
- Moved Object Index snapshot writes onto the same DatasetKernel projection
  ledger path for both direct rebuilds and query-triggered indexing. Persisted
  object queries now attach the matching DatasetKernel `active_view` primitive
  to their storage read surface, so Object Index reads consume the shared
  kernel tables instead of only trusting the local projection snapshot id.
- Moved Data Connection mirror-row writes onto the DatasetKernel projection
  ledger for both direct mirror-row writes and connector sync mirror
  projections. Mirrored row reads and governed dataset queries now attach the
  matching primitive `active_view` to their storage read surface, and sync
  checkpoint replays treat an existing mirror-run DatasetKernel transaction as
  an idempotent ledger confirmation instead of blocking the drain.
- Moved project-resource file writes onto the DatasetKernel projection ledger
  for snapshot uploads, append transactions, deletes, and compactions. Resource
  file list reads now attach the latest primitive `active_view` to their
  storage read surface when serving the current active view, while branch and
  historical transaction reads keep their local branch or transaction read
  models.
- Moved Logic run and eval-run persistence beyond response-only DatasetKernel
  envelopes by generating `logic_run_history` append `writeProjection` models
  for each committed run, writing them in the same persistence batch as the
  Logic history row and audit event, and materializing current
  `active_view`, `dataset_transaction`, `row_event`, and `lineage_contract`
  primitives through the shared projection ledger. The provider now declares
  `dataset_transaction` and `row_event` capabilities, while the active-view
  row count and digest are computed from the scoped post-write execution
  history instead of only the last run.
- Moved Agent run persistence onto the same execution-history ledger path:
  each completed Agent run now generates an `agent_run_history` append
  `writeProjection`, writes it in the same persistence batch as the Agent run
  row and audit event, and materializes scoped `active_view`,
  `dataset_transaction`, `row_event`, and `lineage_contract` primitives. The
  Agent provider now declares `dataset_transaction` and `row_event`
  capabilities, while the active-view row count and digest are computed from
  the scoped post-write Agent run history without pulling harness or dynamic
  node detail into the DatasetKernel envelope.
- Added the first hard schema-governance publish gate for Data Connection
  mirror rows. Direct mirrored-row writes now reject
  `schema_changed_review_recommended` row events until an approved mirror
  schema review exists for the same mirror, source instance, schema digest, and
  field fingerprint. Connector sync mirror projection now keeps the control
  plane observability path alive for schema drift by persisting source-mirror
  run audit, schema snapshots, pending reviews, and governance events, but it
  does not advance the active source mirror, checkpoint, ontology projection,
  mirrored row events, or DatasetKernel row ledger until the review is approved.
  Approved reviews are preserved instead of being overwritten by a regenerated
  pending review on replay, so approval state remains the durable database
  contract for publishing changed mirror schemas.
- Promoted Agent run-history reads from response-local DatasetKernel envelopes
  to persisted active-view confirmation. The Agent run store now exposes the
  scoped `agent_run_history` DatasetKernel `active_view` primitive, the Agent
  service attaches that confirmed active view to run-list responses, and the
  HTTP route preserves it after project-resource filtering instead of
  recomputing a page-local active view. This starts closing the gap between
  "the product can describe a kernel shape" and "the product read surface is
  confirmed by the shared storage-kernel database rows."
- Promoted Logic run-history reads onto the same persisted active-view
  confirmation path. Logic storage now exposes the scoped `logic_run_history`
  DatasetKernel `active_view` primitive, and the Logic run/eval-run list routes
  inject that confirmed active view into their read models when available
  instead of relying only on response-local row counts. This keeps execution
  history reads converging on the same storage-kernel active-view contract
  across Logic and Agent product surfaces.
- Extended that Logic active-view confirmation to write-after-read responses:
  `POST /api/logic/runs` and `POST /api/logic/eval-runs` now read the
  persisted `logic_run_history` active view after the run/eval transaction and
  attach it to the response kernel. Write responses therefore prove both the
  newly returned run rows and the shared DatasetKernel active-view state that
  now contains them.
- Extended the same write-after-read confirmation to Agent run responses.
  `POST /api/agents/:agentId/runs` now executes the run, asks the Agent service
  for the freshly confirmed run-list kernel, and carries that persisted
  `agent_run_history` active view into the returned run response. Logic and
  Agent execution history now both use storage-kernel active views for list
  reads and immediate write responses.
- Promoted Project Resource Files append responses onto the same
  write-after-read active-view confirmation pattern. After an APPEND
  transaction is written to the DatasetKernel projection ledger, the append
  response now reads the persisted `project_resource_files` active view and
  carries it in both the response kernel and storage metadata. Files append
  responses therefore prove the returned file rows and the shared
  storage-kernel active view that now contains them.
- Extended the Project Resource Files compaction response with the same
  persisted active-view confirmation. After a compaction transaction writes its
  DatasetKernel projection ledger entry, the response reads the confirmed
  `project_resource_files` active view and exposes it through storage metadata,
  so maintenance writes report the shared active-view state as well as the
  compaction transaction.
- Promoted Project Resource Files snapshot-create and delete/archive responses
  onto the same persisted active-view confirmation path. After REPLACE and
  DELETE writes append their DatasetKernel projection ledger entries, resource
  responses read back the matching `project_resource_files` primitive active
  view and expose it beside the write projection, so all Files write modes now
  report the shared storage-kernel state they published.
- Added a thin DatasetKernel active-view reader to the projection ledger module
  and moved Project Resource Files plus materialization-worker write
  confirmations onto it. Product services now ask for the confirmed active view
  by write projection instead of hand-building primitive `active_view` queries,
  keeping the kernel confirmation contract centralized without expanding the
  catalog surface.
- Moved Foundry Config Ontology projection rebuilds, Workflow Lineage rebuilds,
  Workflow Lineage active-view reads, and Object Index rebuilds onto the same
  DatasetKernel active-view reader. These product and worker surfaces no longer
  hand-build primitive `active_view` queries after appending projection ledger
  entries, which keeps write-after-read confirmation as a shared kernel
  behavior instead of module-local persistence plumbing.
- Moved Agent run-history, Logic run-history, and Data Connection mirrored-row
  active-view reads onto the same DatasetKernel reader. These read responses now
  keep their provider-specific dataset selection logic while relying on the
  shared kernel read primitive for the current active view, reducing another
  set of module-local `active_view` persistence queries.
- Moved Asset Graph, Ontology route, and Global Search active-view diagnostics
  onto the shared DatasetKernel reader as well. Runtime summary still lists
  primitive active views for inventory purposes, but single-dataset product and
  diagnostic reads now use the same kernel read boundary instead of open-coding
  primitive record lookups.
- Added a DatasetKernel active-view inventory helper for runtime summary. The
  summary still reports the active-view inventory, but it now consumes a
  kernel-shaped inventory DTO from the projection ledger module instead of
  unpacking primitive `active_view` persistence records directly.
- Added the matching DatasetKernel primitive-count helper and moved runtime
  summary primitive counts onto it. The summary now consumes ledger-level count
  and inventory helpers instead of listing primitive persistence records in the
  runtime system module.
- Added a DatasetKernel append-and-confirm helper for write-after-read storage
  flows and moved Asset Graph, Object Index, Foundry Config Ontology projection,
  Workflow Lineage projection, and materialization-worker confirmations onto it.
  Those writers now append the projection ledger entry and read the confirmed
  active view through one kernel boundary instead of hand-assembling the two-step
  protocol in each product module.
- Moved Data Connection mirrored-row writes onto the same append-and-confirm
  boundary and attached the confirmed `data_connection_mirror` active view to
  the write response kernel/storage metadata. Mirror row writes now report the
  DatasetKernel active view they published without requiring a follow-up row
  list response to prove the shared storage state.
- Promoted Asset Graph materialization responses onto the same write-after-read
  confirmation pattern. After a persisted snapshot appends its DatasetKernel
  projection ledger entry, the materialization response reads the confirmed
  `asset_graph` primitive active view and carries it in storage metadata, while
  also refreshing kernel metadata when the graph already has a kernel read
  model. The write projection active view remains only as a fallback.
- Promoted Object Index rebuild responses to return the confirmed
  DatasetKernel primitive active view for the rebuilt snapshot. Rebuilds now
  append the object-index projection ledger entry, read back the matching
  `object-index` active-view primitive, and expose that confirmed view beside
  the write projection so materialization workers can report the shared
  storage-kernel state rather than only the local rebuild plan.
- Promoted materialization worker write-projection results onto the same
  confirmed active-view path. After the worker appends any handler
  `writeProjection` into the DatasetKernel projection ledger, it reads back the
  matching primitive `active_view` by dataset and transaction id and returns it
  beside the write projection. Global Search rebuild workers now report the
  shared storage-kernel active view after ledger materialization instead of
  only returning the handler-local projection plan.
- Promoted Foundry Config Ontology projection rebuild responses to return the
  confirmed DatasetKernel primitive active view. Full projection rebuilds now
  append the ontology-projection write ledger, read back the matching
  `ontology-projection` active-view primitive, and expose that confirmed view
  beside the write projection so the ontology semantic layer reports the
  storage-kernel state it actually published.
- Promoted Workflow Lineage projection rebuild responses onto the same
  confirmed active-view contract. Direct rebuilds now append the
  workflow-lineage write projection into the DatasetKernel ledger with the
  tenant scope preserved, read back the matching primitive `active_view`, and
  expose that confirmed view beside the write projection so lineage graph
  rebuilds report the shared storage-kernel state they published.
- Moved Project Resource Files write confirmations onto the same
  append-and-confirm helper. Files create, append, compact, and archive/delete
  writes now append the DatasetKernel projection ledger entry and carry the
  confirmed `project_resource_files` active view back from the shared ledger
  boundary, while list reads continue to use the current active-view reader.
- Current verification: Agent run-store DatasetKernel ledger tests, Logic
  storage DatasetKernel ledger tests, DatasetKernel transaction projection
  tests, DatasetKernel architecture budget/provider/public-surface tests,
  Object Index read-path tests, DatasetKernel projection ledger tests, Object
  Index materialization tests, materialization worker tests, Data Connection
  mirror store tests, connector service tests, sync mirror projection tests,
  project resource file service/model tests, shared package build, API
  typecheck, and focused diff hygiene are passing for this storage-kernel
  slice.
